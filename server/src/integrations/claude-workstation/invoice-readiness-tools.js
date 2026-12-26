// 23/12/2026 — «Έτοιμα τιμολόγια» στον Claude (module Claude· χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
export const invoiceReadinessTools = [
  {name: 'mws_invoice_readiness', title: 'Έτοιμα τιμολόγια', readOnly: true,
    description: 'Μόνο ανάγνωση. Τα πρόχειρα τιμολόγια αγορών ενός καταστήματος (90 ημέρες) χωρισμένα σε: έτοιμα για τιμολόγηση (προμηθευτής, όλες οι γραμμές με είδος, τεμάχια κιβωτίου, σύνολο = myDATA, χωρίς πιθανό διπλό και χωρίς κωδικό που άλλαξε κάρτα), χρειάζονται κάτι (φωτογραφία/PDF, προμηθευτής, αντιστοίχιση, τεμάχια κιβωτίου, διαφορά συνόλου, πιθανό διπλό, αλλαγή κάρτας) και σε αυτόματη συμπλήρωση· με τους κωδικούς προμηθευτών χωρίς κάρτα, και credits = πιστωτικά του myDATA που λείπουν (MISSING) ή ακυρώθηκαν (CANCELLED) στο πρόγραμμα. Για τιμολόγηση: mws_prepare_finalize_purchase_drafts / mws_prepare_invoice_purchase_orders με τα orderId των έτοιμων και ρητό ναι. Για κωδικούς: mws_prepare_set_supplier_mappings. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τα Έτοιμα τιμολόγια είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      if (Object.keys(args || {}).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const request = {method: 'GET', path: '/api/commerce/invoice-readiness', query: {storeId: args.storeId}};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)})
        : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Τα Έτοιμα τιμολόγια δεν διαβάστηκαν.'};
      return {ok: true, source: 'Έτοιμα τιμολόγια MyWorkStation', ...r.data};
    }},
];
