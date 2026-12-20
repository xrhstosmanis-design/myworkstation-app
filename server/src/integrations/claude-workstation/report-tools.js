import {fail} from './errors.js';
import {only, period, storeSelector, periodSchema, call, mapLimit, resolveStores, athensDay, n2, readShifts, shiftWindow, DAY_START_HOUR} from './cash-tools.js';

const MAX_ROWS = 200;
const shift = (day, days) => new Date(Date.parse(day + 'T12:00:00Z') + days * 86_400_000).toISOString().slice(0, 10);
const shiftYear = day => {const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y - 1, m - 1, m === 2 && d === 29 ? 28 : d)).toISOString().slice(0, 10);};

// previous_period: the same number of days right before; same_weekday_last_week: -7 days; last_year: same dates one year earlier.
export function comparePeriod({from, to}, mode) {
  if (!mode) return null;
  const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
  if (mode === 'previous_period') return {compareFrom: shift(from, -days), compareTo: shift(from, -1)};
  if (mode === 'same_weekday_last_week') return {compareFrom: shift(from, -7), compareTo: shift(to, -7)};
  if (mode === 'last_year') return {compareFrom: shiftYear(from), compareTo: shiftYear(to)};
  fail('MWS_INVALID_ARGUMENTS', 422);
}

// Long lists are cut at MAX_ROWS with an explicit marker, never silently.
export function trimLists(value, depth = 0) {
  if (Array.isArray(value)) {
    const items = value.slice(0, MAX_ROWS).map(v => trimLists(v, depth + 1));
    return value.length > MAX_ROWS ? {items, truncated: true, total: value.length, shown: MAX_ROWS} : items;
  }
  if (value && typeof value === 'object' && depth < 6) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = trimLists(v, depth + 1);
    return out;
  }
  return value;
}

const INVENTORY_REPORTS = {
  stock_analysis: {path: '/api/reports/stock-analysis', label: 'Ανάλυση αποθέματος'},
  movements: {path: '/api/reports/movements', label: 'Κινήσεις αποθέματος'},
  destructions: {path: '/api/reports/destructions', label: 'Καταστροφές / φθορές'},
  price_changes: {path: '/api/reports/price-changes', label: 'Αλλαγές τιμών'},
  stocktakes: {path: '/api/reports/stocktakes', label: 'Απογραφές και αποκλίσεις'},
  dispatch_notes: {path: '/api/reports/delivery', label: 'Δελτία αποστολής'},
  documents: {path: '/api/reports/documents', label: 'Παραστατικά (αγορές/πωλήσεις)'},
};

const denied = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Η αναφορά δεν επιτρέπεται για αυτόν τον ρόλο ή το module (π.χ. Αποθήκη) δεν είναι ενεργό.' : 'Το MyWorkStation δεν επέστρεψε στοιχεία.', ...(r.message ? {nativeMessage: r.message} : {})});

const num = v => n2(Number(v) || 0);
// Business-day sales (owner rule 20/12/2026): the exact window of the period's
// shifts (first opening → last closing) read from the native advanced report,
// plus the shifts' own cash/card totals.
export function summarizeBusinessSales(adv, shifts, window) {
  const s = adv?.summary || {}, rows = (a, map, limit = 50) => (Array.isArray(a) ? a : []).slice(0, limit).map(map);
  const cash = shifts.reduce((t, x) => t + (x.cashSales || 0), 0), card = shifts.reduce((t, x) => t + (x.cardSales || 0), 0);
  return {window, shifts: shifts.length, shiftTurnover: n2(cash + card), cashSales: n2(cash), cardSales: n2(card),
    revenue: num(s.revenue), sales: Number(s.sales) || 0, average: num(s.average), discounts: num(s.discounts),
    categories: rows(adv?.categories, c => ({category: c.category, quantity: num(c.quantity), revenue: num(c.revenue)}), 100),
    topProducts: rows(adv?.products, x => ({product: x.description, quantity: num(x.quantity), revenue: num(x.revenue)}), 50),
    employees: rows(adv?.employees, e => ({employee: e.employee, sales: Number(e.sales) || 0, revenue: num(e.revenue)})),
    paymentMethods: rows(adv?.methods, m => ({method: m.method, payments: Number(m.payments) || 0, total: num(m.total)})),
    hours: rows(adv?.hours, h => ({hour: h.hour, sales: Number(h.sales) || 0, revenue: num(h.revenue)}), 24)};
}

async function businessDaySales(grant, ctx, store, p, q) {
  const r = await readShifts(grant, ctx, store, p);
  if (!r.ok) return {ok: false, failure: r.failure};
  const w = shiftWindow(r.shifts);
  if (!w) return {ok: true, empty: true};
  const a = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', maxBytes: 6 << 20,
    query: {storeId: store.storeId, from: w.from, to: w.to, ...(q ? {q} : {})}});
  if (!a.ok) return {ok: false, failure: denied(a)};
  return {ok: true, store: r.store, ...summarizeBusinessSales(a.data, r.shifts, w)};
}

export const reportTools = [
  {name: 'mws_sales_report', title: 'Αναφορά πωλήσεων με σύγκριση', readOnly: true,
    description: 'Αναφορά πωλήσεων ανά ΕΡΓΑΣΙΜΗ μέρα (προεπιλογή basis=business_day: από την πρώτη πρωινή βάρδια έως το κλείσιμο της νυχτερινής το επόμενο πρωί): τζίρος βαρδιών (μετρητά+κάρτα), τζίρος πωλήσεων, κατηγορίες, κορυφαία είδη, χειριστές, τρόποι πληρωμής, ώρες, με προαιρετική σύγκριση. basis=calendar: η native «Αναλυτικές αναφορές → Πωλήσεις» ανά ημερολογιακή μέρα 00:00–24:00 (με κέρδος/κόστος ανά είδος). Ιδιοκτήτης, Admin, Manager, Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema,
      q: {type: 'string', maxLength: 120, description: 'Αναζήτηση είδους'},
      basis: {type: 'string', enum: ['business_day', 'calendar'], description: 'Προεπιλογή business_day'},
      compareTo: {type: 'string', enum: ['previous_period', 'same_weekday_last_week', 'last_year']}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to', 'q', 'compareTo', 'basis']);
      const basis = args.basis === undefined ? 'business_day' : args.basis;
      if (!['business_day', 'calendar'].includes(basis)) fail('MWS_INVALID_ARGUMENTS', 422);
      const p = period(args), cmp = comparePeriod(p, args.compareTo);
      if (args.q !== undefined && (typeof args.q !== 'string' || args.q.length > 120)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (basis === 'business_day') {
        // The business day of "today" ends tomorrow morning; yesterday's ends with this morning's night shift close.
        const lastComplete = athensDay(Date.now() - (24 + DAY_START_HOUR + 2) * 3_600_000);
        if (cmp && p.to > lastComplete) fail('MWS_COMPARE_INCOMPLETE_DAY', 422);
        const stores = await resolveStores(grant, ctx, args);
        const out = await mapLimit(stores, 2, async store => {
          const cur = await businessDaySales(grant, ctx, store, p, args.q);
          if (!cur.ok) return {store, ...cur.failure};
          if (cur.empty) return {store, ok: true, empty: true, note: 'Καμία κλειστή βάρδια στην περίοδο· για ημερολογιακές μέρες χρησιμοποίησε basis=calendar.'};
          const {ok, store: st, ...current} = cur;
          if (!cmp) return {store: st, current};
          const prev = await businessDaySales(grant, ctx, store, {from: cmp.compareFrom, to: cmp.compareTo}, args.q);
          if (!prev.ok || prev.empty) return {store: st, current, comparison: {available: false}};
          const {ok: _o, store: _s, ...previous} = prev;
          const delta = (a, b) => ({current: a, previous: b, change: n2(a - b), changePercent: b ? n2((a - b) / b * 100) : null});
          return {store: st, current, previous, comparison: {available: true, shiftTurnover: delta(current.shiftTurnover, previous.shiftTurnover), revenue: delta(current.revenue, previous.revenue)}};
        });
        return {ok: true, basis, ...p, rule: 'Εργάσιμη μέρα: από την πρώτη πρωινή βάρδια έως το κλείσιμο της νυχτερινής το επόμενο πρωί.',
          ...(cmp ? {compare: {mode: args.compareTo, from: cmp.compareFrom, to: cmp.compareTo}} : {}), stores: out,
          note: 'Τα ποσά είναι προσωρινά (όχι οριστική οικονομική συμφωνία). Ο τζίρος πωλήσεων μπορεί να διαφέρει από μετρητά+κάρτα βαρδιών όταν υπάρχουν άλλοι τρόποι πληρωμής ή επιστροφές.'};
      }
      // Native comparison accepts only completed Greek calendar days.
      if (cmp && p.to >= athensDay(new Date())) fail('MWS_COMPARE_INCOMPLETE_DAY', 422);
      const stores = await resolveStores(grant, ctx, args);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/reports/sales-analysis', maxBytes: 6 << 20,
          // timeZone=Europe/Athens: Greek calendar days (without it the native report uses UTC days) and required for comparison/hourly.
          query: {storeId: store.storeId, ...p, timeZone: 'Europe/Athens', includeHourly: '1', ...(args.q ? {q: args.q} : {}), ...(cmp || {})}});
        return r.ok ? {store, report: trimLists(r.data)} : {store, ...denied(r)};
      });
      return {ok: true, basis, ...p, ...(cmp ? {compare: {mode: args.compareTo, from: cmp.compareFrom, to: cmp.compareTo}} : {}), stores: out};
    }},
  {name: 'mws_inventory_report', title: 'Αναφορές αποθήκης και παραστατικών', readOnly: true,
    description: 'Αναφορές αποθήκης: stock_analysis (απόθεμα, χαμηλά, αξία), movements, destructions, price_changes, stocktakes (αποκλίσεις απογραφής), dispatch_notes (δελτία αποστολής), documents (παραστατικά αγορών/πωλήσεων). Ίδια πηγή με τις «Αναλυτικές αναφορές». Λίστες πάνω από 200 γραμμές κόβονται με ένδειξη.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['report', 'from', 'to'], properties: {...storeSelector, ...periodSchema,
      report: {type: 'string', enum: Object.keys(INVENTORY_REPORTS)}, q: {type: 'string', maxLength: 120}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to', 'report', 'q']);
      const def = INVENTORY_REPORTS[args.report];
      if (!def || (args.q !== undefined && (typeof args.q !== 'string' || args.q.length > 120))) fail('MWS_INVALID_ARGUMENTS', 422);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: def.path, maxBytes: 6 << 20, query: {storeId: store.storeId, ...p, ...(args.q ? {q: args.q} : {})}});
        return r.ok ? {store, data: trimLists(r.data)} : {store, ...denied(r)};
      });
      return {ok: true, report: args.report, label: def.label, ...p, stores: out};
    }},
];
