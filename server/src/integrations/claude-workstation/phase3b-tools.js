import {fail} from './errors.js';
import {n2, athensDay, athensTime, businessDay, only, period, storeSelector, periodSchema, call, mapLimit, resolveStores} from './cash-tools.js';
import {trimLists} from './report-tools.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const EXPENSE_TYPES = new Set(['SUPPLIER_PAYMENT', 'OTHER_EXPENSE']);
const SUPPLIER_REPORTS = {balances: 'reports/balances', payments: 'reports/payments', invoices: 'reports/invoices', purchases: 'reports/purchases'};
const denied = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Δεν επιτρέπεται για αυτόν τον ρόλο ή το module δεν είναι ενεργό.' : r.status === 404 ? 'Δεν βρέθηκε.' : 'Το MyWorkStation δεν επέστρεψε στοιχεία.', ...(r.message ? {nativeMessage: r.message} : {})});

// Cash expenses come from the native "reporting overview" (last 20 shifts
// per store, with their transactions). Coverage is reported explicitly.
export function summarizeExpenses(data, p) {
  const sessions = new Map((data?.recent || []).map(s => [s.id, s]));
  const rows = (data?.recentTransactions || []).filter(t => EXPENSE_TYPES.has(t.type) && !t.reversedAt)
    .map(t => ({transactionId: t.id, day: businessDay(sessions.get(t.sessionId)?.openedAt || t.occurredAt), time: athensTime(t.occurredAt), type: t.type, amount: n2(t.amount),
      supplier: t.supplierName || null, description: t.description || null, actor: t.actorName || null,
      shiftOperator: sessions.get(t.sessionId)?.openedByName ?? null, sessionId: t.sessionId}))
    .filter(t => t.day >= p.from && t.day <= p.to);
  const group = key => Object.values(rows.reduce((acc, r) => {const k = key(r) || '—'; const g = acc[k] || (acc[k] = {key: k, count: 0, amount: 0}); g.count += 1; g.amount = n2(g.amount + r.amount); return acc;}, {})).sort((a, b) => b.amount - a.amount);
  // The native list holds at most 500 transactions (sales included), so the
  // covered window starts at the oldest transaction returned, not the oldest shift.
  const all = data?.recentTransactions || [];
  const capped = all.length >= 500;
  const oldestShift = (data?.recent || []).map(s => businessDay(s.openedAt)).filter(Boolean).sort()[0] || null;
  const oldestTx = all.map(t => businessDay(t.occurredAt)).filter(Boolean).sort()[0] || null;
  const coveredFrom = capped ? oldestTx : oldestShift;
  return {total: n2(rows.reduce((s, r) => s + r.amount, 0)), count: rows.length, bySupplier: group(r => r.supplier), byType: group(r => r.type),
    byOperator: group(r => r.shiftOperator), byDay: group(r => r.day).sort((a, b) => a.key.localeCompare(b.key)), rows,
    coverage: {source: capped ? 'τελευταίες 500 κινήσεις ταμείου' : 'τελευταίες 20 βάρδιες', coveredFrom,
      complete: Boolean(coveredFrom && coveredFrom < p.from) || Boolean(!capped && coveredFrom && coveredFrom <= p.from),
      note: 'Για μεγαλύτερα διαστήματα χρησιμοποίησε το mws_cash_shifts (σύνολα εξόδων ανά βάρδια).'}};
}

export const phase3bTools = [
  {name: 'mws_expenses', title: 'Έξοδα ταμείου', readOnly: true,
    description: 'Αναλυτικά έξοδα που πληρώθηκαν από τα ταμεία (πληρωμές προμηθευτών και λοιπά έξοδα) ανά προμηθευτή, τύπο, χειριστή βάρδιας και ημέρα, για πρόσφατες μέρες. Πηγή: η native «Επισκόπηση αναφορών» (έως 20 βάρδιες / 500 κινήσεις)· το πεδίο coverage δείχνει από πότε καλύπτεται. Σύνολα εξόδων ανά βάρδια για μεγάλα διαστήματα: mws_cash_shifts.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to']);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: `/api/cash/stores/${encodeURIComponent(store.storeId)}/reporting-overview`, maxBytes: 4 << 20});
        return r.ok ? {store: {storeId: store.storeId, name: r.data?.store?.name || store.name}, ...summarizeExpenses(r.data, p)} : {store, ...denied(r)};
      });
      return {ok: true, ...p, stores: out};
    }},
  {name: 'mws_supplier_reports', title: 'Προμηθευτές: υπόλοιπα, πληρωμές, τιμολόγια', readOnly: true,
    description: 'Εταιρικές αναφορές προμηθευτών (ίδιες με «Έλεγχος προμηθευτών»): balances (υπόλοιπα), payments (πληρωμές), invoices (τιμολόγια), purchases (αγορές). storeId = οποιοδήποτε κατάστημα της εταιρείας (για Super Admin ορίζει την εταιρεία).',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'report', 'from', 'to'], properties: {storeId: {type: 'string'},
      report: {type: 'string', enum: Object.keys(SUPPLIER_REPORTS)}, ...periodSchema, supplierId: {type: 'string'}, q: {type: 'string', maxLength: 200}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'report', 'from', 'to', 'supplierId', 'q']);
      const p = period(args);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId) || !SUPPLIER_REPORTS[args.report] ||
          (args.supplierId !== undefined && (typeof args.supplierId !== 'string' || !ID.test(args.supplierId))) ||
          (args.q !== undefined && (typeof args.q !== 'string' || args.q.length > 200))) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await call(grant, ctx, args.storeId, {method: 'GET', path: `/api/supplier-control/${SUPPLIER_REPORTS[args.report]}`, maxBytes: 6 << 20,
        query: {...p, ...(args.supplierId ? {supplierId: args.supplierId} : {}), ...(args.q ? {q: args.q} : {})}});
      return r.ok ? {ok: true, report: args.report, ...p, data: trimLists(r.data)} : denied(r);
    }},
  {name: 'mws_mydata_status', title: 'Κατάσταση myDATA', readOnly: true,
    description: 'Κατάσταση σύνδεσης myDATA ανά κατάστημα: ρυθμισμένο/ενεργό, περιβάλλον, πλήθος εισερχόμενων παραστατικών και τελευταίος συγχρονισμός. Για τα ίδια τα παραστατικά χρησιμοποίησε mws_inventory_report με report=documents.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {...storeSelector}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all']);
      const stores = await resolveStores(grant, ctx, args);
      const out = await mapLimit(stores, 3, async store => {
        const r = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/documents/mydata/status', query: {storeId: store.storeId}});
        return r.ok ? {store, ...r.data} : {store, ...denied(r)};
      });
      return {ok: true, stores: out};
    }},
];
