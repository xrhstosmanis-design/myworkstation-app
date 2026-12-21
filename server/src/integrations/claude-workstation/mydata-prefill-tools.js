import {fail} from './errors.js';
import {summarizeOrder} from './purchase-fix-tools.js';

// Λίστα ιδιοκτήτη §8 (21/12/2026): γραμμές από το πρωτότυπο myDATA για πρόχειρα χωρίς γραμμές.
// Native POST /api/commerce/documents/mydata/orders/:orderId/prefill {storeId} (ίδιο με το κουμπί «Συμπλήρωση γραμμών
// από myDATA»: μόνο ανοιχτό πρόχειρο myDATA με συνημμένο πρωτότυπο· η ανάγνωση γίνεται από τον AI Reader).
const ID = /^[A-Za-z0-9_-]{1,180}$/;
async function call(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

export const mydataPrefillTools = [
  {name: 'mws_prepare_mydata_prefill', title: 'Προετοιμασία: γραμμές από myDATA σε πρόχειρα χωρίς γραμμές', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) συμπλήρωση γραμμών από το πρωτότυπο PDF του myDATA για έως 20 πρόχειρα αγοράς ΧΩΡΙΣ γραμμές (ίδιο με το κουμπί «Συμπλήρωση γραμμών από myDATA»· η ανάγνωση γίνεται από τον AI Reader και μπορεί να χρεώνει AI). Οι γραμμές μπαίνουν στο πρόχειρο για έλεγχο· τίποτα δεν οριστικοποιείται. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: 20, items: {type: 'string'}}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'orderIds'].includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId;
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > 20 || args.orderIds.some(x => typeof x !== 'string' || !ID.test(x)) || new Set(args.orderIds).size !== args.orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = [];
      for (const orderId of args.orderIds) {
        const r = await call(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
        if (!r.ok) {rows.push({orderId, eligible: false, why: 'Δεν βρέθηκε στο κατάστημα.'}); continue;}
        const o = summarizeOrder(r.data);
        const why = o.status !== 'NEW' ? `Κατάσταση ${o.status}.` : o.lineCount ? `Έχει ήδη ${o.lineCount} γραμμές.` : null;
        rows.push({orderId, invoiceNumber: o.invoiceNumber, supplier: o.supplierName, eligible: !why, ...(why ? {why} : {})});
      }
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Κανένα πρόχειρο χωρίς γραμμές.', rows};
      const c = ctx.confirmations.create(grant, {action: 'MYDATA_PREFILL', storeId, payload: {orderIds: ok.map(r => r.orderId)}});
      return {ok: true, action: 'Συμπλήρωση γραμμών από myDATA', storeId, drafts: ok, notAllowed: rows.filter(r => !r.eligible),
        effect: 'Ο AI Reader διαβάζει το PDF myDATA και γράφει γραμμές στο πρόχειρο για έλεγχο (μετά: mws_purchase_invoice_detail / διόρθωση). Δεν οριστικοποιείται τίποτα.', ...c};
    }},
];

export const mydataPrefillConfirm = {
  async MYDATA_PREFILL(grant, ctx, item) {
    const results = [];
    for (const orderId of item.payload.orderIds) {
      const r = await call(grant, ctx, item.storeId, {method: 'POST', path: `/api/commerce/documents/mydata/orders/${encodeURIComponent(orderId)}/prefill`,
        body: {storeId: item.storeId}, timeout: 170_000});
      results.push(r.ok ? {orderId, ok: !r.data?.reconciliationRequired, lines: r.data?.lineCount ?? null,
          ...(r.data?.reconciliationRequired ? {why: 'Χρειάζεται συμφωνία με πρόχειρο POS (ίδιο τιμολόγιο) στη θυρίδα myDATA.'} : {}),
          ...(r.data?.prefillReason ? {why: r.data.prefillReason} : {})}
        : {orderId, ok: false, why: r.message || 'Απορρίφθηκε.'});
    }
    return {ok: results.some(r => r.ok), done: 'MYDATA_PREFILL', filled: results.filter(r => r.ok && r.lines).length, results,
      next: 'Έλεγξε τις γραμμές (mws_purchase_invoice_detail) πριν από οριστικοποίηση.'};
  },
};
