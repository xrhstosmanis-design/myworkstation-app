import {fail} from './errors.js';
import {only, period, storeSelector, periodSchema, call, mapLimit, resolveStores, athensDay} from './cash-tools.js';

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

export const reportTools = [
  {name: 'mws_sales_report', title: 'Αναφορά πωλήσεων με σύγκριση', readOnly: true,
    description: 'Πλήρης αναφορά πωλήσεων (ίδια με «Αναλυτικές αναφορές → Πωλήσεις»): τζίρος, κέρδος, είδη, κατηγορίες, τρόποι πληρωμής, με προαιρετική σύγκριση με προηγούμενη περίοδο, ίδια μέρα προηγούμενης εβδομάδας ή πέρυσι. Ιδιοκτήτης, Admin, Manager, Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema,
      q: {type: 'string', maxLength: 120, description: 'Αναζήτηση είδους'},
      compareTo: {type: 'string', enum: ['previous_period', 'same_weekday_last_week', 'last_year']}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to', 'q', 'compareTo']);
      const p = period(args), cmp = comparePeriod(p, args.compareTo);
      // Native comparison accepts only completed Greek calendar days.
      if (cmp && p.to >= athensDay(new Date())) fail('MWS_COMPARE_INCOMPLETE_DAY', 422);
      const stores = await resolveStores(grant, ctx, args);
      if (args.q !== undefined && (typeof args.q !== 'string' || args.q.length > 120)) fail('MWS_INVALID_ARGUMENTS', 422);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/reports/sales-analysis', maxBytes: 6 << 20,
          // timeZone=Europe/Athens: Greek calendar days (without it the native report uses UTC days) and required for comparison/hourly.
          query: {storeId: store.storeId, ...p, timeZone: 'Europe/Athens', includeHourly: '1', ...(args.q ? {q: args.q} : {}), ...(cmp || {})}});
        return r.ok ? {store, report: trimLists(r.data)} : {store, ...denied(r)};
      });
      return {ok: true, ...p, ...(cmp ? {compare: {mode: args.compareTo, from: cmp.compareFrom, to: cmp.compareTo}} : {}), stores: out};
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
