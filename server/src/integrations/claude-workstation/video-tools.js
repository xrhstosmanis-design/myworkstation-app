import {fail} from './errors.js';
import {only, call, n2} from './cash-tools.js';
import {clipFrames} from './video-frames.js';
import {greeceDateInput, greeceDateTimeInput, greeceDateTimeToIso} from '../../../../shared/greece-time.mjs';

// Βίντεο του Audit μέσα από το Claude (αίτημα ιδιοκτήτη 30/12/2026). Ίδιες διαδρομές, δικαιώματα
// (Ιδιοκτήτης, Super Admin, εξουσιοδοτημένος Manager) και καταγραφή προβολής με την οθόνη.
const ID = /^[A-Za-z0-9_-]{1,180}$/, SOURCE_ID = /^[A-Za-z0-9_:.-]{1,200}$/, UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/, HMS = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const EVENT_SOURCES = ['StoreTransaction', 'PosSaleActionAudit', 'StoreOperatorAudit', 'ONLINE_ORDERS', 'CameraZoneEvent'];
const SOURCES = [...EVENT_SOURCES, 'VideoTimeRequest'];
const MAX_EVENTS = 60, MAX_VIDEO = 20 * 1024 * 1024, BEFORE = 30, AFTER = 60;
const bad = () => fail('MWS_INVALID_ARGUMENTS', 422);
const text = (v, pattern) => {if (v === undefined || v === null || v === '') return undefined; if (typeof v !== 'string' || !pattern.test(v)) bad(); return v;};
const whole = (v, min, max) => {if (v === undefined || v === null) return undefined; if (!Number.isInteger(v) || v < min || v > max) bad(); return v;};
const when = v => greeceDateTimeInput(v, true).replace('T', ' ');
const failure = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Το βίντεο επιτρέπεται μόνο σε Ιδιοκτήτη, Super Admin ή εξουσιοδοτημένο υπεύθυνο.'
  : r.status >= 500 ? 'Το MyWorkStation δεν απάντησε προσωρινά. Δοκίμασε ξανά.' : r.message || 'Δεν βρέθηκε.', ...(r.message ? {nativeMessage: r.message} : {})});
const CLIP_ERRORS = [[/NOT_FOUND|NO_RECENT|NO_RECORDING/, 'Το καταγραφικό δεν έχει εγγραφή για αυτή την ώρα.'], [/OFFLINE|TIMEOUT|CONNECT/, 'Το καταγραφικό δεν απάντησε εγκαίρως.']];
const clipError = code => CLIP_ERRORS.find(([r]) => r.test(String(code || '')))?.[1] || 'Το απόσπασμα δεν κατέβηκε από το καταγραφικό.';

function timeWindow(a) {
  const date = text(a.date, DATE), time = text(a.time, HMS), timeTo = text(a.timeTo, HMS);
  if (!date || !time) bad();
  const at = value => {try {return Date.parse(greeceDateTimeToIso(`${date}T${value}`));} catch {return bad();}};
  const start = at(time);
  // Χωρίς «έως»: λίγο πριν και λίγο μετά, όπως στα συμβάντα.
  const [from, to] = timeTo ? [start, at(timeTo)] : [start - BEFORE * 1000, start + AFTER * 1000];
  if (to - from < 5_000 || to - from > 180_000) bad();
  return {from: new Date(from).toISOString(), to: new Date(to).toISOString()};
}

export const videoTools = [
  {name: 'mws_video_events', title: 'Συμβάντα με βίντεο', readOnly: true,
    description: 'Συμβάντα και κινήσεις ταμείου μιας ημέρας από το Audit (πωλήσεις, ακυρώσεις, επιστροφές, αλλαγές τιμής, άνοιγμα συρταριού, πληρωμές, κλεισίματα, κίνηση σε ζώνη κάμερας), με φίλτρα ώρας, χειριστή, λέξης ή ποσού, και οι κάμερες του καταστήματος. Κάθε συμβάν έχει sourceType και sourceId για το mws_video_clip. Έως 60 ανά κλήση, από το νεότερο· στένεψε την ώρα αν υπάρχουν περισσότερα.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'date'], properties: {
      storeId: {type: 'string'}, date: {type: 'string', pattern: DATE.source, description: 'YYYY-MM-DD, ώρα Ελλάδας'},
      timeFrom: {type: 'string', pattern: HM.source, description: 'ΩΩ:ΛΛ'}, timeTo: {type: 'string', pattern: HM.source, description: 'ΩΩ:ΛΛ, ίδια ημέρα'},
      q: {type: 'string', maxLength: 120, description: 'Λέξη: προϊόν, χειριστής, περιγραφή'}, eventType: {type: 'string', maxLength: 80, description: 'Είδος συμβάντος, π.χ. ακύρωση ή CART_CANCEL'},
      amountMin: {type: 'number'}, amountMax: {type: 'number'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'date', 'timeFrom', 'timeTo', 'q', 'eventType', 'amountMin', 'amountMax']);
      const storeId = text(args.storeId, ID), date = text(args.date, DATE), timeFrom = text(args.timeFrom, HM), timeTo = text(args.timeTo, HM);
      if (!storeId || !date || (timeFrom && timeTo && timeFrom > timeTo)) bad();
      for (const k of ['amountMin', 'amountMax']) if (args[k] !== undefined && !Number.isFinite(args[k])) bad();
      const r = await call(grant, ctx, storeId, {method: 'GET', path: '/api/reports/audit-events', maxBytes: 24 * 1024 * 1024, timeout: 60_000,
        query: {storeId, from: date, to: date, timeFrom, timeTo, q: text(args.q, /^.{1,120}$/s), eventType: text(args.eventType, /^.{1,80}$/s), amountMin: args.amountMin, amountMax: args.amountMax}});
      if (!r.ok) return failure(r);
      if (r.data?.videoAccessAllowed !== true) return failure({status: 403});
      const items = (r.data.items || []).filter(i => i.storeId === storeId && EVENT_SOURCES.includes(i.sourceType));
      return {ok: true, storeId, date, timeZone: 'Europe/Athens', count: items.length, shown: Math.min(items.length, MAX_EVENTS),
        cameras: (r.data.videoCameras || []).map(c => ({cameraKey: c.cameraKey, name: c.displayName})),
        events: items.slice(0, MAX_EVENTS).map(i => ({sourceType: i.sourceType, sourceId: i.id, at: when(i.createdAt), type: i.eventType,
          description: String(i.description || '').slice(0, 300), amount: n2(i.amount), operator: i.actorName || null, terminal: i.terminalPos || null}))};
    }},
  {name: 'mws_video_clip', title: 'Απόσπασμα κάμερας', readOnly: true,
    description: 'Φέρνει απόσπασμα από το καταγραφικό του καταστήματος και δείχνει καρέ του. Τρεις τρόποι: (α) συμβάν: sourceType + sourceId από το mws_video_events (30" πριν έως 60" μετά· χωρίς cameraKey = η κάμερα του ταμείου)· (β) ώρα: cameraKey + date + time, προαιρετικά timeTo (έως 3 λεπτά· χωρίς timeTo = 30" πριν έως 60" μετά)· (γ) commandId, όταν η προηγούμενη κλήση απάντησε pending. Η λήψη θέλει περίπου 1 λεπτό. Για πιο κοντινή ματιά ξανακάλεσε με fromSecond/toSecond. video=true δίνει και το αρχείο mp4. Κάθε προβολή καταγράφεται. Χωρίς ήχο. Περιέγραψε μόνο ό,τι φαίνεται· τα καρέ είναι δείγματα και δεν αποδεικνύουν ότι κάτι δεν έγινε. Μην αναγνωρίζεις πρόσωπα.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {
      storeId: {type: 'string'}, sourceType: {type: 'string', enum: SOURCES}, sourceId: {type: 'string'},
      cameraKey: {type: 'string', maxLength: 80, description: 'Από τις cameras του mws_video_events'},
      date: {type: 'string', pattern: DATE.source}, time: {type: 'string', pattern: HMS.source, description: 'ΩΩ:ΛΛ ή ΩΩ:ΛΛ:ΔΔ, ώρα Ελλάδας'}, timeTo: {type: 'string', pattern: HMS.source},
      commandId: {type: 'string', description: 'Συνέχεια λήψης που ήταν pending'},
      frames: {type: 'integer', minimum: 1, maximum: 12, description: 'Πόσα καρέ (προεπιλογή 8)'},
      fromSecond: {type: 'integer', minimum: 0, maximum: 600, description: 'Καρέ από αυτό το δευτερόλεπτο του αποσπάσματος'}, toSecond: {type: 'integer', minimum: 1, maximum: 600},
      video: {type: 'boolean', description: 'true = και το αρχείο βίντεο (έως 20 MB)'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'sourceType', 'sourceId', 'cameraKey', 'date', 'time', 'timeTo', 'commandId', 'frames', 'fromSecond', 'toSecond', 'video']);
      const storeId = text(args.storeId, ID), cameraKey = text(args.cameraKey, /^[^\s].{0,79}$/), commandId = text(args.commandId, UUID);
      const count = whole(args.frames, 1, 12) ?? 8, fromSecond = whole(args.fromSecond, 0, 600), toSecond = whole(args.toSecond, 1, 600);
      if (!storeId || (args.video !== undefined && typeof args.video !== 'boolean') || (fromSecond !== undefined && toSecond !== undefined && fromSecond >= toSecond)) bad();
      let target = {sourceType: text(args.sourceType, /^\w+$/), sourceId: text(args.sourceId, SOURCE_ID), cameraKey};
      const byEvent = Boolean(target.sourceType || target.sourceId), byTime = Boolean(args.date || args.time || args.timeTo);
      if ([byEvent, byTime, Boolean(commandId)].filter(Boolean).length !== 1 || (byEvent && (!target.sourceId || !SOURCES.includes(target.sourceType))) || (byTime && !cameraKey)) bad();
      if (ctx.videoEnabled && !(await ctx.videoEnabled(grant, storeId))) return {ok: false, code: 'MWS_VIDEO_NOT_ACTIVE', reason: 'Το module «Συμβάντα βίντεο / Κάμερες» δεν είναι ενεργό σε αυτό το κατάστημα.'};
      const api = request => call(grant, ctx, storeId, request);
      const context = () => api({method: 'GET', path: `/api/reports/audit-events/${target.sourceType}/${encodeURIComponent(target.sourceId)}/video-context`, query: {cameraKey: target.cameraKey}});

      let command = commandId || null, info = null;
      if (byTime) {
        const made = await api({method: 'POST', path: '/api/reports/video-time-requests', body: {storeId, cameraKey, ...timeWindow(args)}});
        if (!made.ok) return failure(made);
        target = {sourceType: made.data.sourceType, sourceId: made.data.sourceId, cameraKey};
      }
      if (!command) {
        info = await context();
        if (!info.ok) return failure(info);
        if (info.data?.event && info.data.event.storeId !== storeId) return failure({status: 404});
        if (!info.data?.available) return {ok: false, reason: info.data?.reason || 'Δεν υπάρχει βίντεο για αυτό το συμβάν.'};
        if (!info.data.mediaUrl && !info.data.commandId) return {ok: false, reason: info.data.clipReason || 'Ο υπολογιστής του καταστήματος που συνδέει τις κάμερες είναι εκτός σύνδεσης.'};
        command = info.data.mediaUrl ? null : info.data.commandId;
        target.cameraKey = info.data.event?.cameraKey || target.cameraKey;
      }
      // Περιμένουμε την ίδια λήψη. Νέο video-context θα την ακύρωνε και θα ξεκινούσε άλλη.
      const deadline = Date.now() + (ctx.videoWaitMs ?? 45_000), pause = ctx.videoPollMs ?? 3_000;
      while (command) {
        const state = await api({method: 'GET', path: `/api/reports/video-commands/${command}`});
        if (!state.ok) return failure(state);
        if (state.data?.storeId !== storeId) return failure({status: 404});
        if (state.data.sourceType) target = {sourceType: state.data.sourceType, sourceId: state.data.sourceId, cameraKey: state.data.cameraKey || target.cameraKey};
        if (state.data.mediaUrl) break;
        const expired = state.data.status !== 'COMPLETED' && state.data.createdAt && Date.now() - Date.parse(state.data.createdAt) > 330_000;
        if (['FAILED', 'EXPIRED', 'CANCELLED'].includes(state.data.status) || expired) return {ok: false, reason: clipError(state.data.errorCode), ...(state.data.errorCode ? {errorCode: state.data.errorCode} : {})};
        if (Date.now() + pause > deadline) return {ok: true, pending: true, storeId, commandId: command, note: 'Το απόσπασμα κατεβαίνει ακόμη από το κατάστημα. Ξανακάλεσε το mws_video_clip με storeId και αυτό το commandId.'};
        await new Promise(resolve => setTimeout(resolve, pause));
      }
      if (!info?.data?.mediaUrl) {
        info = await context();
        if (!info.ok) return failure(info);
        if (!info.data?.mediaUrl || info.data.event?.storeId !== storeId) return {ok: false, reason: 'Το απόσπασμα δεν είναι διαθέσιμο.'};
      }
      const media = await api({method: 'GET', path: info.data.mediaUrl, binary: true, maxBytes: 80 * 1024 * 1024, timeout: 60_000});
      if (!media.ok) return failure(media);
      // Χωρίς καταγραφή προβολής δεν δίνεται εικόνα.
      const seen = await api({method: 'POST', path: `/api/reports/audit-events/${target.sourceType}/${encodeURIComponent(target.sourceId)}/video-access`, body: {action: args.video ? 'EXPORT' : 'VIEW', outcome: args.video ? 'EXPORTED' : 'OPENED'}});
      if (!seen.ok) return failure(seen);

      const {event, clipWindow} = info.data, offset = Number(event.timeOffsetSeconds || 0) * 1000;
      const start = Date.parse(clipWindow.startAt) - offset, notes = [], content = [];
      let clip = null;
      try {clip = await (ctx.clipFrames || clipFrames)(media.bytes, {count, fromSecond, toSecond});} catch {notes.push('Τα καρέ δεν βγήκαν από το βίντεο.');}
      for (const f of clip?.frames || []) content.push({type: 'image', data: f.data, mimeType: 'image/jpeg'});
      let file = null;
      if (args.video) {
        if (media.bytes.length > MAX_VIDEO) notes.push('Το αρχείο ξεπερνά τα 20 MB. Ζήτησε μικρότερο διάστημα.');
        else {
          file = `${greeceDateInput(start)}_${greeceDateTimeInput(start, true).slice(11).replaceAll(':', '')}_kamera-${String(event.cameraKey).replace(/[^\w-]/g, '')}.mp4`;
          content.push({type: 'resource', resource: {uri: `mws://video/${file}`, mimeType: 'video/mp4', blob: media.bytes.toString('base64')}});
        }
      }
      return {ok: true, storeId, store: event.storeName, camera: {cameraKey: event.cameraKey, name: event.cameraName}, sourceType: target.sourceType, sourceId: target.sourceId,
        eventAt: when(event.eventAt), clipFrom: when(start), clipTo: when(Date.parse(clipWindow.endAt) - offset), durationSeconds: clip?.duration ?? null, sizeMb: n2(media.bytes.length / 1048576),
        frames: (clip?.frames || []).map((f, i) => ({frame: i + 1, second: f.second, time: when(start + f.second * 1000).slice(11)})),
        ...(file ? {file} : {}), ...(notes.length ? {notes} : {}), ...(content.length ? {_content: content} : {})};
    }},
];
