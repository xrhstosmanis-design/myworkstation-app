import {fail} from './errors.js';
import {only, call, n2} from './cash-tools.js';
import {greeceDateTimeInput} from '../../../../shared/greece-time.mjs';

// Κινήσεις/συμβάντα βάρδιας και εκκρεμότητες καταστήματος (αίτημα ιδιοκτήτη 30/12/2026). Μόνο ανάγνωση,
// από τις ίδιες διαδρομές και με τα ίδια δικαιώματα με το Audit και το Κέντρο Εκκρεμοτήτων.
const ID = /^[A-Za-z0-9_-]{1,180}$/, DATE = /^\d{4}-\d{2}-\d{2}$/, HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PAGE = 100, MAX_DAYS = 7;
const bad = () => fail('MWS_INVALID_ARGUMENTS', 422);
const text = (v, pattern) => {if (v === undefined) return undefined; if (typeof v !== 'string' || !pattern.test(v)) bad(); return v;};
const when = v => v ? greeceDateTimeInput(v, true).replace('T', ' ') : null;
const failure = (r, denied) => ({ok: false, status: r.status, reason: r.status === 403 ? denied : r.status >= 500 ? 'Το MyWorkStation δεν απάντησε προσωρινά. Δοκίμασε ξανά.' : r.message || 'Δεν βρέθηκε.', ...(r.message ? {nativeMessage: r.message} : {})});
function groups(items, key, name) {
  const out = new Map();
  for (const i of items) {const k = key(i) || '—', g = out.get(k) || {[name]: k, count: 0, amount: 0}; g.count++; g.amount += Number(i.amount) || 0; out.set(k, g);}
  return [...out.values()].map(g => ({...g, amount: n2(g.amount)})).sort((a, b) => b.count - a.count);
}

export const activityTools = [
  {name: 'mws_store_activity', title: 'Κινήσεις και συμβάντα καταστήματος', readOnly: true,
    description: 'Αναλυτικά όσα έγιναν σε ένα κατάστημα από το Audit: πωλήσεις, προσθήκες και διαγραφές στο καλάθι, ακυρώσεις, επιστροφές, αλλαγές τιμής, πληρωμές, αναλήψεις, απόθεμα, είσοδοι χειριστών, αποτυχημένες κάρτες. Για ημέρα ή έως 7 ημέρες, με φίλτρα ώρας, βάρδιας (sessionId), χειριστή, λέξης, είδους ή ποσού. Δίνει σύνοψη για όλα και έως 100 γραμμές ανά κλήση από το νεότερο (offset για τις επόμενες). Τα ποσά της σύνοψης είναι άθροισμα γραμμών Audit, όχι τζίρος: για ταμείο χρησιμοποίησε το mws_cash_shifts.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'from'], properties: {
      storeId: {type: 'string'}, from: {type: 'string', pattern: DATE.source, description: 'Από (ώρα Ελλάδας)'}, to: {type: 'string', pattern: DATE.source, description: 'Έως (προεπιλογή: ίδια ημέρα)'},
      timeFrom: {type: 'string', pattern: HM.source}, timeTo: {type: 'string', pattern: HM.source}, sessionId: {type: 'string', description: 'Βάρδια από το mws_cash_shifts'},
      operator: {type: 'string', maxLength: 80, description: 'Όνομα χειριστή'}, q: {type: 'string', maxLength: 120, description: 'Λέξη: προϊόν ή περιγραφή'}, eventType: {type: 'string', maxLength: 80, description: 'Είδος, π.χ. ακύρωση ή CART_CANCEL'},
      amountMin: {type: 'number'}, amountMax: {type: 'number'}, offset: {type: 'integer', minimum: 0, maximum: 50000}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'from', 'to', 'timeFrom', 'timeTo', 'sessionId', 'operator', 'q', 'eventType', 'amountMin', 'amountMax', 'offset']);
      const storeId = text(args.storeId, ID), from = text(args.from, DATE), to = text(args.to, DATE) ?? from, timeFrom = text(args.timeFrom, HM), timeTo = text(args.timeTo, HM), sessionId = text(args.sessionId, ID), offset = args.offset ?? 0;
      if (!storeId || !from || from > to || !(Date.parse(to) - Date.parse(from) < MAX_DAYS * 86_400_000) || (timeFrom && timeTo && timeFrom > timeTo) || !Number.isInteger(offset) || offset < 0 || offset > 50_000) bad();
      for (const k of ['amountMin', 'amountMax']) if (args[k] !== undefined && !Number.isFinite(args[k])) bad();
      const r = await call(grant, ctx, storeId, {method: 'GET', path: '/api/reports/audit-events', maxBytes: 32 * 1024 * 1024, timeout: 90_000,
        query: {storeId, from, to, timeFrom, timeTo, operatorId: text(args.operator, /^.{1,80}$/s), q: text(args.q, /^.{1,120}$/s), eventType: text(args.eventType, /^.{1,80}$/s), amountMin: args.amountMin, amountMax: args.amountMax}});
      if (!r.ok) return failure(r, 'Δεν έχεις δικαίωμα στο Audit αυτού του καταστήματος.');
      const items = (r.data?.items || []).filter(i => i.storeId === storeId && (!sessionId || i.shiftId === sessionId)), shown = items.slice(offset, offset + PAGE);
      return {ok: true, storeId, from, to, timeZone: 'Europe/Athens', count: items.length, offset, shown: shown.length,
        ...(offset + shown.length < items.length ? {nextOffset: offset + shown.length} : {}),
        byType: groups(items, i => i.eventType, 'type'), byOperator: groups(items, i => i.actorName, 'operator'),
        events: shown.map(i => ({at: when(i.createdAt), type: i.eventType, description: String(i.description || '').slice(0, 300), amount: n2(i.amount), operator: i.actorName || null, terminal: i.terminalPos || null,
          sessionId: i.shiftId || null, ...(i.reversedAt ? {reversedAt: when(i.reversedAt), reversedBy: i.reversedByName || null, reason: i.reversalReason || null} : {}), sourceType: i.sourceType, sourceId: i.id}))};
    }},
  {name: 'mws_store_pending', title: 'Εκκρεμότητες καταστήματος', readOnly: true,
    description: 'Οι εκκρεμότητες ενός καταστήματος από το Κέντρο Εκκρεμοτήτων (όσες άνοιξαν από μηνύματα του Chat): τίτλος, μήνυμα, ποιος το έγραψε, πότε και αν έκλεισε. Προεπιλογή: μόνο οι ανοιχτές. Τα πρόχειρα τιμολόγια δεν είναι εδώ· βλ. mws_invoice_readiness.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}, status: {type: 'string', enum: ['OPEN', 'COMPLETED', 'ALL']}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'status']);
      const storeId = text(args.storeId, ID), status = args.status ?? 'OPEN';
      if (!storeId || !['OPEN', 'COMPLETED', 'ALL'].includes(status)) bad();
      const r = await call(grant, ctx, storeId, {method: 'GET', path: '/api/pending-center/chat-tasks', query: {storeId, status}, maxBytes: 8 * 1024 * 1024});
      if (!r.ok) return failure(r, 'Το Κέντρο Εκκρεμοτήτων δεν είναι ενεργό ή δεν έχεις δικαίωμα σε αυτό.');
      const rows = (r.data?.rows || []).filter(t => t.storeId === storeId);
      return {ok: true, storeId, status, count: rows.length, shown: Math.min(rows.length, 200), pending: rows.slice(0, 200).map(t => ({taskId: t.id, title: t.title, open: t.status === 'OPEN', createdAt: when(t.createdAt),
        from: t.senderName, messageId: t.messageId, message: String(t.body || '').slice(0, 500), ...(t.completedAt ? {completedAt: when(t.completedAt), completedBy: t.completedByName} : {})}))};
    }},
];
