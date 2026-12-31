import {fail} from './errors.js';
import {only, call} from './cash-tools.js';

// Πρόγραμμα βαρδιών (αίτημα ιδιοκτήτη 01/01/2027). Το Claude προτείνει, το Workforce ελέγχει κάθε βάρδια
// (διαθεσιμότητα, κανόνες, άδειες, ώρες, κάλυψη) και γράφει μόνο μετά από ρητό ναι. Αμοιβές, τηλέφωνα και
// ο λόγος απουσίας δεν επιστρέφονται.
const ID = /^[A-Za-z0-9_-]{1,180}$/, DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/, DAY = 86_400_000;
const DAYS = ['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'];
const STATUS = {DRAFT: 'Πρόχειρο', PREVIEWED: 'Σε προεπισκόπηση', APPROVED: 'Εγκεκριμένο', PUBLISHED: 'Δημοσιευμένο'};
const CATEGORY = {MORNING: 'Πρωί', AFTERNOON: 'Απόγευμα', NIGHT: 'Βράδυ', INTERMEDIATE: 'Ενδιάμεση'};
const RULE = {NO_WEEKEND: 'Όχι Σαββατοκύριακο', ONLY_MORNING: 'Μόνο πρωί', ONLY_AFTERNOON: 'Μόνο απόγευμα', ONLY_NIGHT: 'Μόνο βράδυ', NO_MORNING_AFTER_NIGHT: 'Όχι πρωί μετά από βράδυ',
  INCOMPATIBLE_EMPLOYEE: 'Όχι στην ίδια βάρδια με', NEVER_ALONE: 'Ποτέ μόνος/μόνη', MIN_DAYS_OFF: 'Ελάχιστα ρεπό', MAX_HOURS_PER_WEEK: 'Μέγιστες ώρες εβδομάδας'};
const bad = () => fail('MWS_INVALID_ARGUMENTS', 422);
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const failure = r => ({ok: false, status: r.status, ...(r.code ? {nativeCode: r.code} : {}), reason: r.status === 403 ? r.message || 'Δεν έχεις δικαίωμα για το πρόγραμμα ή το πακέτο Προσωπικού δεν είναι ενεργό σε αυτό το κατάστημα.'
  : r.status >= 500 ? 'Το MyWorkStation δεν απάντησε προσωρινά. Δοκίμασε ξανά.' : r.message || 'Το MyWorkStation απέρριψε το αίτημα.'});
const STAFF_REASON = 'Το πρόγραμμα μέσω Claude το φτιάχνει μόνο ο Ιδιοκτήτης. Οι συνεργάτες το αλλάζουν από το BackOffice.';

export function weekOf(day) {
  const ms = typeof day === 'string' && DATE.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(ms) || iso(ms) !== day) bad();
  const start = ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
  return {start: iso(start), end: iso(start + 6 * DAY), previousStart: iso(start - 7 * DAY), days: DAYS.map((name, i) => ({date: iso(start + i * DAY), day: name}))};
}
export const shiftHours = s => {const m = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)), d = m(s.endTime) - m(s.startTime); return (d <= 0 ? d + 1440 : d) / 60;};
const storeArg = v => typeof v === 'string' && ID.test(v) ? v : bad();
const flag = v => v === undefined ? false : typeof v === 'boolean' ? v : bad();

async function basePath(grant, ctx, storeId) {
  const companyId = grant.kind === 'SUPER_ADMIN' ? (await ctx.platform.listStores()).find(s => s.storeId === storeId)?.companyId : grant.identity.companyId;
  if (!companyId) fail('MWS_STORE_REQUIRED', 422);
  return `/api/platform/store-modules/companies/${encodeURIComponent(companyId)}/stores/${encodeURIComponent(storeId)}/workforce-v2`;
}
async function load(grant, ctx, storeId, week) {
  const base = await basePath(grant, ctx, storeId), get = (path, query) => call(grant, ctx, storeId, {method: 'GET', path: base + path, query, maxBytes: 8 << 20});
  const parts = await Promise.all([get('/employees', {scope: 'STORE'}), get('/shift-templates', {includeInactive: 'false'}), get('/schedules', {from: week.previousStart, to: week.end}),
    get('/leaves', {from: week.start, to: week.end, status: 'APPROVED'})]);
  const failed = parts.find(p => !p.ok);
  if (failed) return {failed: failure(failed)};
  const [employees, shifts, schedules, leaves] = parts.map(p => p.data?.items || []);
  return {base, shifts, schedules, leaves, employees: employees.filter(e => e.active !== false && (e.baseStoreId === storeId || (e.storeAccess || []).some(a => a.storeId === storeId && a.active && a.canSchedule)))};
}
const rows = schedule => (schedule?.assignments || []).filter(a => a.employee).map(a => ({date: a.date, shiftTypeId: a.shiftTemplate.id, shift: a.shiftTemplate.name, employeeId: a.employee.id, employee: a.employee.fullName}));
const newest = list => [...list].sort((a, b) => (b.status === 'PUBLISHED') - (a.status === 'PUBLISHED') || b.version - a.version)[0];

export const scheduleTools = [
  {name: 'mws_schedule', title: 'Πρόγραμμα βαρδιών εβδομάδας', readOnly: true,
    description: 'Μόνο ανάγνωση. Για ένα κατάστημα και μία εβδομάδα (Δευτέρα έως Κυριακή): ποιοι εργάζονται, πότε είναι διαθέσιμοι, όρια ημερών και ωρών, κανόνες, εγκεκριμένες απουσίες, οι τύποι βαρδιών με τα άτομα που χρειάζονται, το πρόγραμμα της εβδομάδας αν υπάρχει και της προηγούμενης. Κάλεσέ το πριν προτείνεις πρόγραμμα.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'week'], properties: {storeId: {type: 'string'}, week: {type: 'string', pattern: DATE.source, description: 'Οποιαδήποτε ημέρα της εβδομάδας'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'week']);
      const storeId = storeArg(args.storeId), week = weekOf(args.week);
      if (grant.kind === 'STAFF') return {ok: false, reason: STAFF_REASON};
      const d = await load(grant, ctx, storeId, week);
      if (d.failed) return d.failed;
      const live = d.schedules.filter(s => s.status !== 'SUPERSEDED'), current = live.filter(s => s.periodStart === week.start && s.periodEnd === week.end), previous = newest(live.filter(s => s.periodStart === week.previousStart));
      const names = new Map(d.employees.map(e => [e.id, e.fullName]));
      return {ok: true, storeId, week: {from: week.start, to: week.end, days: week.days},
        shiftTypes: d.shifts.map(s => ({shiftTypeId: s.id, name: s.name, category: CATEGORY[s.category] || s.category, from: s.startTime, to: s.endTime, minimumPeople: s.minimumPeople, maximumPeople: s.maximumPeople, ...(s.requiredRole ? {requiredRole: s.requiredRole.name} : {})})),
        employees: d.employees.map(e => ({employeeId: e.id, name: e.fullName, roles: (e.roles || []).map(r => r.name), maxDaysPerWeek: e.maxDaysPerWeek, maxHoursPerWeek: e.maxHoursPerWeek,
          available: [e.worksMorning && 'Πρωί', e.worksAfternoon && 'Απόγευμα', e.worksNight && 'Βράδυ', e.worksWeekend && 'Σαββατοκύριακο'].filter(Boolean),
          rules: (e.rules || []).filter(r => r.active).map(r => ({rule: RULE[r.ruleType] || r.ruleType, ...(r.value?.days ? {days: r.value.days} : {}), ...(r.value?.hours ? {hours: r.value.hours} : {}),
            ...(r.relatedEmployeeId ? {with: names.get(r.relatedEmployeeId) || 'άλλο εργαζόμενο'} : {}), ...(r.validFrom ? {from: String(r.validFrom).slice(0, 10)} : {}), ...(r.validTo ? {to: String(r.validTo).slice(0, 10)} : {})})),
          absences: d.leaves.filter(l => l.employee?.id === e.id).map(l => ({from: l.startDate, to: l.endDate}))})),
        schedules: current.map(s => ({status: STATUS[s.status] || s.status, version: s.version, shifts: (s.assignments || []).length})),
        current: rows(newest(current)), previousWeek: rows(previous),
        next: !d.shifts.length ? 'Δεν έχουν οριστεί τύποι βαρδιών. Ρώτησε ώρες και άτομα ανά βάρδια και ετοίμασέ τους με mws_prepare_shift_types.'
          : 'Φτιάξε πρόταση που σέβεται διαθεσιμότητα, κανόνες, απουσίες, όρια και άτομα ανά βάρδια, και ετοίμασέ την με mws_prepare_schedule. Ρώτησε ό,τι λείπει, μην το υποθέσεις.'};
    }},
  {name: 'mws_prepare_schedule', title: 'Πρόγραμμα βαρδιών (προετοιμασία)', readOnly: true,
    description: 'Ελέγχει ολόκληρο το πρόγραμμα μιας εβδομάδας με τους κανόνες του Workforce και δείχνει προεπισκόπηση ανά εργαζόμενο. ΔΕΝ γράφει τίποτα: καταχωρείται με mws_confirm μόνο μετά από ρητό ναι. publish=false αποθηκεύει πρόχειρο που δεν το βλέπει το προσωπικό. publish=true το δημοσιεύει και το στέλνει στο Chat του καταστήματος. Δώσε ΟΛΕΣ τις βάρδιες της εβδομάδας, και σε αλλαγή υπάρχοντος προγράμματος.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'week', 'shifts'], properties: {storeId: {type: 'string'}, week: {type: 'string', pattern: DATE.source},
      shifts: {type: 'array', minItems: 1, maxItems: 400, items: {type: 'object', additionalProperties: false, required: ['date', 'shiftTypeId', 'employeeId'], properties: {date: {type: 'string', pattern: DATE.source}, shiftTypeId: {type: 'string'}, employeeId: {type: 'string'}}}},
      publish: {type: 'boolean', description: 'true μόνο αν ο χρήστης ζήτησε δημοσίευση'}, replace: {type: 'boolean', description: 'true μόνο αν ο χρήστης είπε να αντικατασταθεί το υπάρχον πρόγραμμα της εβδομάδας'},
      approveWarnings: {type: 'boolean', description: 'Για δημοσίευση: true μόνο αν ο χρήστης είδε τις προειδοποιήσεις και τις ενέκρινε'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'week', 'shifts', 'publish', 'replace', 'approveWarnings']);
      const storeId = storeArg(args.storeId), week = weekOf(args.week), publish = flag(args.publish), replace = flag(args.replace), approveWarnings = flag(args.approveWarnings);
      if (!Array.isArray(args.shifts) || !args.shifts.length || args.shifts.length > 400) bad();
      const assignments = args.shifts.map(s => {only(s, ['date', 'shiftTypeId', 'employeeId']); if (typeof s.date !== 'string' || !DATE.test(s.date)) bad(); return {date: s.date, shiftTemplateId: storeArg(s.shiftTypeId), employeeId: storeArg(s.employeeId)};});
      if (grant.kind === 'STAFF') return {ok: false, reason: STAFF_REASON};
      const d = await load(grant, ctx, storeId, week);
      if (d.failed) return d.failed;
      const body = {periodStart: week.start, assignments, publish, replace, approveWarnings, confirmed: true, reason: 'Πρόγραμμα εβδομάδας μέσω Claude, με έγκριση χρήστη'};
      const r = await call(grant, ctx, storeId, {method: 'POST', path: `${d.base}/schedules/week`, body: {...body, dryRun: true}, timeout: 60_000, maxBytes: 4 << 20});
      if (!r.ok) return {...failure(r), ...(r.code === 'SCHEDULE_EXISTS' ? {next: 'Ρώτησε τον χρήστη αν θέλει να αντικατασταθεί. Μόνο με ναι ξανακάλεσε με replace=true.'}
        : r.code === 'SCHEDULE_PUBLISHED' ? {next: 'Ρώτησε αν θέλει να δημοσιευτεί η αλλαγή (θα σταλεί νέο μήνυμα στο Chat). Μόνο με ναι ξανακάλεσε με publish=true και replace=true.'} : {})};
      const people = new Map(d.employees.map(e => [e.id, e.fullName])), types = new Map(d.shifts.map(s => [s.id, s])), v = r.data;
      const label = x => ({...(x.date ? {date: x.date} : {}), ...(x.employeeId ? {employee: people.get(x.employeeId) || null} : {}), ...(x.shiftTemplateId ? {shift: types.get(x.shiftTemplateId)?.name || null} : {}), message: x.message});
      const schedule = d.employees.map(e => {
        const mine = assignments.filter(a => a.employeeId === e.id);
        return {employee: e.fullName, daysOfWork: new Set(mine.map(a => a.date)).size, hours: Math.round(mine.reduce((sum, a) => sum + shiftHours(types.get(a.shiftTemplateId)), 0) * 10) / 10,
          days: week.days.map(day => {const list = mine.filter(a => a.date === day.date).map(a => types.get(a.shiftTemplateId)).sort((a, b) => a.startTime.localeCompare(b.startTime)); return {day: day.day, date: day.date, shift: list.length ? list.map(s => `${s.name} ${s.startTime}–${s.endTime}`).join(' / ') : 'ΡΕΠΟ'};})};
      });
      const checks = {notAllowed: v.blocked.map(label), missingPeople: v.errors.map(label), warnings: v.warnings.map(label), needsApproval: v.approvals.filter(a => !v.warnings.some(w => w.message === a.message && w.date === a.date && w.employeeId === a.employeeId)).map(label)};
      if (!v.canSave) return {ok: false, reason: 'Κάποιες βάρδιες δεν επιτρέπονται. Διόρθωσέ τες και ετοίμασέ το ξανά.', schedule, checks};
      if (publish && !v.canPublish) return {ok: false, schedule, checks, reason: checks.missingPeople.length ? 'Δεν δημοσιεύεται: λείπουν άτομα ή σπάει κανόνας. Συμπλήρωσε τις βάρδιες ή αποθήκευσέ το ως πρόχειρο (publish=false).'
        : checks.needsApproval.length ? 'Δεν δημοσιεύεται από εδώ: ξεπερνά όριο ατόμων ή δεν τηρεί τα ελάχιστα ρεπό. Διόρθωσέ το ή αποθήκευσέ το ως πρόχειρο.'
          : 'Υπάρχουν προειδοποιήσεις. Δείξε τες στον χρήστη. Αν τις εγκρίνει ρητά, ξανακάλεσε με approveWarnings=true.'};
      const preview = {week: `${week.start} – ${week.end}`, action: publish ? 'Δημοσίευση και μήνυμα στο Chat του καταστήματος' : 'Αποθήκευση ως πρόχειρο (δεν το βλέπει το προσωπικό)',
        ...(v.replaces.length ? {replaces: v.replaces.map(x => `${STATUS[x.status] || x.status}, έκδοση ${x.version}`)} : {}), schedule, checks};
      const c = ctx.confirmations.create(grant, {action: 'WEEK_SCHEDULE', storeId, payload: {path: `${d.base}/schedules/week`, body}, preview: {week: preview.week}});
      return {ok: true, preview, ...c, next: 'Δείξε το πρόγραμμα ανά εργαζόμενο, τις ελλείψεις και τις προειδοποιήσεις, και πες καθαρά αν είναι πρόχειρο ή δημοσίευση. Εκτέλεσε με mws_confirm μόνο μετά από ρητό ναι.'};
    }},
  {name: 'mws_prepare_shift_types', title: 'Τύποι βαρδιών (προετοιμασία)', readOnly: true,
    description: 'Ετοιμάζει νέους τύπους βαρδιών για κατάστημα που δεν τους έχει (π.χ. Πρωί 07:00–15:00, 1 άτομο). ΔΕΝ γράφει τίποτα: καταχωρούνται με mws_confirm μόνο μετά από ρητό ναι. Οι ώρες και τα άτομα δίνονται από τον χρήστη, δεν υποτίθενται.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'shiftTypes'], properties: {storeId: {type: 'string'},
      shiftTypes: {type: 'array', minItems: 1, maxItems: 10, items: {type: 'object', additionalProperties: false, required: ['name', 'category', 'from', 'to', 'minimumPeople'], properties: {name: {type: 'string', minLength: 2, maxLength: 60},
        category: {type: 'string', enum: Object.keys(CATEGORY)}, from: {type: 'string', pattern: TIME.source}, to: {type: 'string', pattern: TIME.source}, minimumPeople: {type: 'integer', minimum: 1, maximum: 100}, maximumPeople: {type: 'integer', minimum: 1, maximum: 100}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'shiftTypes']);
      const storeId = storeArg(args.storeId), plain = v => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
      if (!Array.isArray(args.shiftTypes) || !args.shiftTypes.length || args.shiftTypes.length > 10) bad();
      const types = args.shiftTypes.map(s => {
        only(s, ['name', 'category', 'from', 'to', 'minimumPeople', 'maximumPeople']);
        const name = typeof s.name === 'string' ? s.name.trim() : '', people = n => Number.isInteger(n) && n >= 1 && n <= 100;
        if (name.length < 2 || name.length > 60 || !Object.hasOwn(CATEGORY, s.category) || ![s.from, s.to].every(t => typeof t === 'string' && TIME.test(t)) || s.from === s.to || !people(s.minimumPeople)
          || (s.maximumPeople !== undefined && (!people(s.maximumPeople) || s.maximumPeople < s.minimumPeople))) bad();
        return {name, category: s.category, startTime: s.from, endTime: s.to, minimumPeople: s.minimumPeople, maximumPeople: s.maximumPeople ?? null};
      });
      if (new Set(types.map(t => plain(t.name))).size !== types.length) bad();
      if (grant.kind === 'STAFF') return {ok: false, reason: STAFF_REASON};
      const base = await basePath(grant, ctx, storeId), r = await call(grant, ctx, storeId, {method: 'GET', path: `${base}/shift-templates`, query: {includeInactive: 'true'}});
      if (!r.ok) return failure(r);
      const have = r.data?.items || [], clash = types.filter(t => have.some(h => plain(h.name) === plain(t.name)));
      if (clash.length) return {ok: false, reason: 'Υπάρχουν ήδη τύποι βαρδιών με αυτό το όνομα.', existing: clash.map(t => t.name)};
      const preview = {newShiftTypes: types.map(t => ({name: t.name, category: CATEGORY[t.category], hours: `${t.startTime}–${t.endTime}`, minimumPeople: t.minimumPeople, maximumPeople: t.maximumPeople ?? 'χωρίς όριο'})), alreadyActive: have.filter(h => h.active).map(h => `${h.name} ${h.startTime}–${h.endTime}`)};
      return {ok: true, preview, ...ctx.confirmations.create(grant, {action: 'SHIFT_TYPES', storeId, payload: {path: `${base}/shift-templates`, types}, preview: {}}), next: 'Δείξε ώρες και άτομα. Εκτέλεσε με mws_confirm μόνο μετά από ρητό ναι.'};
    }},
];

export const scheduleConfirm = {
  async WEEK_SCHEDULE(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {method: 'POST', path: item.payload.path, body: item.payload.body, timeout: 60_000, maxBytes: 4 << 20});
    if (!r.ok) return r.status >= 500 ? {ok: false, outcome: 'UNKNOWN', status: r.status, reason: 'Δεν επιβεβαιώθηκε. Δες το πρόγραμμα με mws_schedule πριν το ετοιμάσεις ξανά.'} : failure(r);
    const s = r.data.schedule;
    return {ok: true, done: 'WEEK_SCHEDULE', status: STATUS[s.status] || s.status, version: s.version, week: item.preview.week, shifts: s.assignments, ...(s.status === 'PUBLISHED' ? {chat: 'Στάλθηκε στο Chat του καταστήματος.'} : {})};
  },
  async SHIFT_TYPES(grant, ctx, item) {
    const created = [], failed = [];
    for (const t of item.payload.types) {
      const r = await call(grant, ctx, item.storeId, {method: 'POST', path: item.payload.path, body: {...t, requiresSupervisor: false, changeAllowed: true, confirmed: true, reason: 'Τύπος βάρδιας μέσω Claude, με έγκριση χρήστη'}});
      if (r.ok) created.push(t.name); else failed.push({name: t.name, reason: failure(r).reason});
    }
    return {ok: !failed.length, done: 'SHIFT_TYPES', created, ...(failed.length ? {failed, reason: 'Κάποιοι τύποι δεν δημιουργήθηκαν.'} : {})};
  },
};
