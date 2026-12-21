import {fail} from './errors.js';
import {summarizeOrder} from './purchase-fix-tools.js';

// Λίστα ιδιοκτήτη §1 (21/12/2026): μαζική αρχειοθέτηση πρόχειρων (έως 50) με αιτιολογία και επαναφορά.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const str = (v, {max = 180, min = 0, pattern, required = false} = {}) => {
  if (v === undefined || v === null || v === '') {if (required) fail('MWS_INVALID_ARGUMENTS', 422); return undefined;}
  if (typeof v !== 'string' || v.trim().length < min || v.length > max || (pattern && !pattern.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim();
};
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const failure = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Δεν έχεις δικαίωμα αρχειοθέτησης σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {while (i < items.length) {const k = i++; out[k] = await fn(items[k]);}}));
  return out;
}
const REFUSAL = {NOT_FOUND: 'Δεν βρέθηκε.', NOT_DRAFT: 'Δεν είναι πρόχειρο.', AWAITING_INVOICE: 'Σε αναμονή τιμολογίου.', REOPENED: 'Έχει επαναφερθεί.',
  POSTED: 'Έχει καταχωριστεί/κινήσει απόθεμα.', DOCUMENT_NOT_DRAFT: 'Το παραστατικό δεν είναι πρόχειρο.', PAID: 'Έχει πληρωμή.', NOT_ARCHIVED: 'Δεν είναι αρχειοθετημένο.'};

export const archiveTools = [
  {name: 'mws_prepare_archive_purchase_invoices', title: 'Προετοιμασία αρχειοθέτησης/επαναφοράς τιμολογίων αγοράς', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) αρχειοθέτηση έως 50 πρόχειρων τιμολογίων αγοράς ενός καταστήματος μαζί, με υποχρεωτική αιτιολογία (π.χ. «προμήθεια τράπεζας», «διπλό POS/myDATA», «πριν από την έναρξη 7/11/2026»), ή επαναφορά από αρχειοθέτηση (restore=true). Για «όλα τα πρόχειρα πριν από ημερομηνία Χ» πάρε πρώτα τη λίστα με mws_purchase_invoices (status NEW). Αρχειοθετούνται μόνο πρόχειρα χωρίς καταχώριση, απόθεμα ή πληρωμή· τα υπόλοιπα φαίνονται ως «δεν επιτρέπεται». Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds', 'reason'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}}, reason: {type: 'string', minLength: 3, maxLength: 300}, restore: {type: 'boolean'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'reason', 'restore']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Η αρχειοθέτηση μέσω Claude γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), reason = str(args.reason, {min: 3, max: 300, required: true});
      const restore = args.restore === true;
      if (args.restore !== undefined && typeof args.restore !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const orderIds = args.orderIds.map(x => str(x, {pattern: ID, required: true}));
      if (new Set(orderIds).size !== orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(orderIds, 5, async orderId => {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
        if (!r.ok) return {orderId, eligible: false, why: r.status === 404 ? 'Δεν βρέθηκε στο κατάστημα.' : 'Δεν διαβάστηκε.'};
        const o = summarizeOrder(r.data), want = restore ? 'ARCHIVED' : 'NEW';
        const eligible = o.status === want && (restore || (!o.awaitingInvoice && !o.reopenVersion));
        return {orderId, invoiceNumber: o.invoiceNumber, supplier: o.supplierName, date: o.invoiceIssueDate, gross: o.totals.gross, status: o.status,
          eligible, ...(eligible ? {} : {why: o.status !== want ? `Κατάσταση ${o.status}.` : o.awaitingInvoice ? REFUSAL.AWAITING_INVOICE : REFUSAL.REOPENED})};
      });
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: restore ? 'Κανένα αρχειοθετημένο τιμολόγιο για επαναφορά.' : 'Κανένα πρόχειρο που μπορεί να αρχειοθετηθεί.', rows};
      const c = ctx.confirmations.create(grant, {action: restore ? 'UNARCHIVE_PURCHASES' : 'ARCHIVE_PURCHASES', storeId, payload: {storeId, orderIds: ok.map(r => r.orderId), reason}});
      return {ok: true, action: restore ? 'Επαναφορά από αρχειοθέτηση' : 'Αρχειοθέτηση πρόχειρων τιμολογίων', storeId, reason, count: ok.length,
        totalGross: Math.round(ok.reduce((t, r) => t + (r.gross || 0), 0) * 100) / 100, invoices: ok, notAllowed: rows.filter(r => !r.eligible),
        effect: restore ? 'Επιστρέφουν ως πρόχειρα (και η θυρίδα myDATA στην προηγούμενη κατάσταση).' : 'Φεύγουν από τα πρόχειρα· δεν αγγίζεται απόθεμα, πληρωμές ή myDATA. Επαναφέρονται με restore=true.', ...c};
    }},
];

export const archiveConfirm = {
  async ARCHIVE_PURCHASES(grant, ctx, item) {return batch(grant, ctx, item, 'archive-batch');},
  async UNARCHIVE_PURCHASES(grant, ctx, item) {return batch(grant, ctx, item, 'unarchive-batch');},
};
async function batch(grant, ctx, item, path) {
  const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/purchase-orders/${path}`, body: item.payload});
  if (!r.ok) return failure(r);
  return {ok: r.data?.ok !== false, done: r.data?.done ?? 0, refused: r.data?.refused ?? 0,
    results: (r.data?.results || []).map(x => ({orderId: x.orderId, ok: x.ok, ...(x.idempotent ? {already: true} : {}), ...(x.ok ? {} : {why: REFUSAL[x.reason] || x.reason})}))};
}
