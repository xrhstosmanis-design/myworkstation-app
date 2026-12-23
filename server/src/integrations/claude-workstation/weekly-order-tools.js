// 23/12/2026 — «Παραγγελία της εβδομάδας» στον Claude (module Claude· χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
export const weeklyOrderTools = [
  {name: 'mws_weekly_order_proposal', title: 'Παραγγελία της εβδομάδας', readOnly: true,
    description: 'Μόνο ανάγνωση. Πρόταση παραγγελίας εβδομάδας ανά προμηθευτή (πωλήσεις 4 εβδομάδων με διπλό βάρος στις 2 τελευταίες × 1,2 ασφάλεια, μείον απόθεμα, σε κιβώτια της τελευταίας αγοράς). Ο χρήστης μπορεί να ζητήσει αλλαγές· αν ζητήσει, γράψε κείμενο παραγγελίας προς τον προμηθευτή για να το στείλει ο ίδιος (ο σύνδεσμος δεν στέλνει παραγγελίες). Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Η Παραγγελία της εβδομάδας είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      if (Object.keys(args || {}).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const request = {method: 'GET', path: '/api/commerce/weekly-order', query: {storeId: args.storeId}};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)})
        : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Η πρόταση παραγγελίας δεν διαβάστηκε.'};
      return {ok: true, source: 'Παραγγελία της εβδομάδας MyWorkStation', ...r.data};
    }},
];
