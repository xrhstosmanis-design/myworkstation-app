// 26/12/2026 — «Έλεγχος προμηθευτών» στον Claude (μόνο με το module· Claude-only, χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const supplierReconciliationTools = [
  {name: 'mws_supplier_reconciliation', title: 'Έλεγχος προμηθευτών (MyWorkStation, myDATA, πληρωμές)', readOnly: true,
    description: 'Μόνο ανάγνωση. Για ένα κατάστημα και έναν μήνα (YYYY-MM), ανά προμηθευτή: παραστατικά myDATA που λείπουν από το MyWorkStation, παραστατικά του MyWorkStation που δεν υπάρχουν στο myDATA, διαφορές ποσού, πλήθος/σύνολα και των δύο, πληρωμές του μήνα και υπόλοιπο. Για αναφορά σε τιμολόγιο γράφε προμηθευτή, αριθμό και ημερομηνία. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'month'], properties: {
      storeId: {type: 'string'}, month: {type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'Μήνας YYYY-MM'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Ο έλεγχος προμηθευτών είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      const extra = Object.keys(args || {}).filter(k => !['storeId', 'month'].includes(k));
      if (extra.length || typeof args.storeId !== 'string' || !ID.test(args.storeId) || typeof args.month !== 'string' || !MONTH.test(args.month)) fail('MWS_INVALID_ARGUMENTS', 422);
      const request = {method: 'GET', path: '/api/commerce/supplier-reconciliation', query: {storeId: args.storeId, month: args.month}};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)}) : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Ο έλεγχος προμηθευτών δεν διαβάστηκε.'};
      return {ok: true, source: 'Έλεγχος προμηθευτών MyWorkStation', ...r.data};
    }},
];
