import {fail} from './errors.js';

// Λίστα ιδιοκτήτη §7 (21/12/2026): ποιο παραστατικό θεωρείται διπλό και ρητό «δεν είναι διπλό».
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
const failure = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Μόνο ο Ιδιοκτήτης ή ο Super Admin επιβεβαιώνει «δεν είναι διπλό».' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

export const duplicateTools = [
  {name: 'mws_invoice_duplicate_check', title: 'Έλεγχος διπλοεγγραφής τιμολογίου', readOnly: true,
    description: 'Για τιμολόγιο αγοράς (orderId) που σταμάτησε ως «πιθανό διπλό»: επιστρέφει ΠΟΙΟ παραστατικό θεωρείται διπλό (πρόχειρο ή myDATA, αριθμός, ημερομηνία, ποσό, ΜΑΡΚ). Δεν αλλάζει τίποτα.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId'], properties: {storeId: {type: 'string'}, orderId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Μόνο ο Ιδιοκτήτης ή ο Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), orderId = str(args.orderId, {pattern: ID, required: true});
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/duplicate-check`, query: {storeId}});
      if (!r.ok) return failure(r);
      const d = r.data?.duplicate;
      return {ok: true, orderId, duplicate: d ? {kind: d.mydataDocumentId ? 'MYDATA' : 'DRAFT', otherDocumentId: d.documentId ?? null, mydataDocumentId: d.mydataDocumentId ?? null,
        otherOrderId: d.orderId ?? d.linkedOrderId ?? null, number: [d.series, d.documentNumber].filter(Boolean).join(' ') || null, date: d.issueDate ?? d.documentDate ?? null,
        totalGross: d.totalGross ?? null, mark: d.mark ?? null, message: d.message} : null, otherBlock: r.data?.otherBlock ?? null, note: r.data?.note ?? null};
    }},
  {name: 'mws_prepare_confirm_not_duplicate', title: 'Προετοιμασία «δεν είναι διπλό»', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) ρητή επιβεβαίωση ότι το τιμολόγιο (orderId) ΔΕΝ είναι διπλό με το συγκεκριμένο παραστατικό από mws_invoice_duplicate_check (otherDocumentId ή mydataDocumentId). Υποχρεωτική αιτιολογία (≥10 χαρακτήρες)· καταγράφεται στο ιστορικό και ισχύει μόνο για αυτό το ζεύγος. Μόνο Ιδιοκτήτης/Super Admin. Ζήτα ρητό ναι αφού δείξεις και τα δύο παραστατικά, και μετά mws_confirm· ύστερα ξαναδοκίμασε την οριστικοποίηση.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId', 'reason'], properties: {storeId: {type: 'string'}, orderId: {type: 'string'},
      otherDocumentId: {type: 'string'}, mydataDocumentId: {type: 'string'}, reason: {type: 'string', minLength: 10, maxLength: 500}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId', 'otherDocumentId', 'mydataDocumentId', 'reason']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Μόνο ο Ιδιοκτήτης ή ο Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), orderId = str(args.orderId, {pattern: ID, required: true});
      const reason = str(args.reason, {min: 10, max: 500, required: true});
      const otherDocumentId = str(args.otherDocumentId, {pattern: ID}), mydataDocumentId = str(args.mydataDocumentId, {pattern: ID});
      if (Boolean(otherDocumentId) === Boolean(mydataDocumentId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const check = await this.checkTool.run(grant, {storeId, orderId}, ctx);
      if (!check.ok) return check;
      const d = check.duplicate;
      if (!d || (otherDocumentId && d.otherDocumentId !== otherDocumentId) || (mydataDocumentId && d.mydataDocumentId !== mydataDocumentId))
        return {ok: false, reason: 'Το παραστατικό αυτό δεν είναι αυτό που μπλοκάρει τώρα το τιμολόγιο. Ξανατρέξε mws_invoice_duplicate_check.', current: d};
      const c = ctx.confirmations.create(grant, {action: 'NOT_DUPLICATE', storeId, payload: {orderId, body: {storeId, ...(otherDocumentId ? {otherDocumentId} : {mydataDocumentId}), reason}}});
      return {ok: true, action: 'Επιβεβαίωση «δεν είναι διπλό» (μόνο για αυτό το ζεύγος)', orderId, other: d, reason,
        effect: 'Ο έλεγχος διπλοεγγραφής θα αγνοεί ΜΟΝΟ αυτό το ζεύγος· όλοι οι άλλοι έλεγχοι οριστικοποίησης μένουν. Δεν γίνεται καταχώρηση ούτε κίνηση αποθήκης.', ...c};
    }},
];
duplicateTools[1].checkTool = duplicateTools[0];

export const duplicateConfirm = {
  async NOT_DUPLICATE(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/purchase-orders/${encodeURIComponent(item.payload.orderId)}/not-duplicate`, body: item.payload.body});
    if (!r.ok) return failure(r);
    return {ok: true, done: 'NOT_DUPLICATE', auditId: r.data?.auditId ?? null, ...(r.data?.idempotent ? {replay: true} : {}),
      next: 'Ξαναδοκίμασε την οριστικοποίηση· αν σταματήσει για άλλο παραστατικό, επανέλαβε τον έλεγχο.'};
  },
};
