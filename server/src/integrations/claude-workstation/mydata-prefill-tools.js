import {fail} from './errors.js';
import {summarizeOrder} from './purchase-fix-tools.js';

// 21/12/2026: myDATA χωρίς χρέωση βοηθού (Ιδιοκτήτης/Super Admin).
// 1) mws_prepare_mydata_prefill: γραμμές από το αποθηκευμένο πρωτότυπο PDF με τους τοπικούς αναγνώστες
//    (prefillStoredMyDataDraft, native POST /api/commerce/documents/mydata/orders/:orderId/local-prefill)·
//    κανένα AiReaderJob, καμία κλήση AI/wallet. Φρουροί: NEW / POS_OCR_DRAFT / reopenVersion 0 / κενό πρόχειρο.
// 2) mws_prepare_mydata_sync: λήψη εκκρεμών πρωτοτύπων (ίδια λογική με POST /documents/mydata/sync,
//    χωρίς AI jobs) σε έως 5 γύρους των 3 πρωτοτύπων (native POST /api/commerce/documents/mydata/sync-originals).
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const MAX_ORDERS = 50;
async function call(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const ownerOnly = grant => grant.kind === 'STAFF' ? {ok: false, reason: 'Μόνο ο Ιδιοκτήτης ή ο Super Admin.'} : null;
const money = n => n == null || !Number.isFinite(Number(n)) ? null : Math.round(Number(n) * 100) / 100;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const mydataPrefillTools = [
  {name: 'mws_mydata_coverage', title: 'Κάλυψη γραμμών myDATA: ποια τιμολόγια δεν έχουν γραμμές και γιατί', readOnly: true,
    description: 'Μόνο ανάγνωση. Για ένα κατάστημα και διάστημα (έως 93 ημέρες): πόσα εισερχόμενα myDATA έχουν γραμμές, ανά πάροχο, και για κάθε ένα χωρίς γραμμές ο λόγος και η επόμενη ενέργεια (λήψη, συμπλήρωση από PDF/XML/σελίδα παρόχου, ή φωτογραφία από το κατάστημα). Δελτία αποστολής (9.x) και αρχειοθετημένα μετρούν χωριστά. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'from', 'to'], properties: {storeId: {type: 'string'},
      from: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'}, to: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'from', 'to'].includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId) || !DATE.test(String(args.from)) || !DATE.test(String(args.to)) || args.from > args.to) fail('MWS_INVALID_ARGUMENTS', 422);
      const denied = ownerOnly(grant); if (denied) return denied;
      const r = await call(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/documents/mydata/coverage', query: {storeId: args.storeId, from: args.from, to: args.to}, timeout: 60_000});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Το MyWorkStation δεν επέστρεψε την κάλυψη.'};
      return {ok: true, ...r.data, next: 'Για όσα έχουν ενέργεια «Συμπλήρωση», δώσε τα orderId στο mws_prepare_mydata_prefill (έως 50).'};
    }},

  {name: 'mws_prepare_mydata_prefill', title: 'Προετοιμασία: γραμμές από το πρωτότυπο myDATA (χωρίς χρέωση βοηθού)', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) συμπλήρωση γραμμών για έως 50 κενά πρόχειρα myDATA, χωρίς AI και χωρίς χρέωση wallet: από το αποθηκευμένο πρωτότυπο PDF (τοπικοί αναγνώστες)· αν δεν υπάρχει PDF, από το XML του myDATA όταν έχει κωδικό/περιγραφή/ποσότητα, αλλιώς από τη σελίδα προβολής impact/SoftOne. Μόνο πρόχειρα NEW από myDATA, χωρίς γραμμές, που δεν ξανανοίχτηκαν· τα αθροίσματα πρέπει να συμφωνούν με το myDATA. Τίποτα δεν οριστικοποιείται. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: MAX_ORDERS, items: {type: 'string'}}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'orderIds'].includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > MAX_ORDERS || args.orderIds.some(x => typeof x !== 'string' || !ID.test(x)) || new Set(args.orderIds).size !== args.orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const denied = ownerOnly(grant); if (denied) return denied;
      const storeId = args.storeId, rows = [];
      for (const orderId of args.orderIds) {
        const r = await call(grant, ctx, storeId, {method: 'GET', path: `/api/commerce/documents/mydata/orders/${encodeURIComponent(orderId)}/local-prefill`, query: {storeId}});
        if (!r.ok) {rows.push({orderId, eligible: false, why: r.message || 'Δεν βρέθηκε στο κατάστημα.'}); continue;}
        const d = r.data || {};
        rows.push({orderId, invoiceNumber: d.invoiceNumber ?? null, supplier: d.supplierName ?? null, mark: d.mark ?? null, myDataGross: money(d.totalGross),
          lineCount: d.lineCount ?? null, hasOriginalPdf: Boolean(d.hasOriginalPdf), ...(d.source ? {source: d.source} : {}), eligible: d.eligible === true, ...(d.why ? {why: d.why} : {})});
      }
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Κανένα κενό πρόχειρο myDATA με αποθηκευμένο πρωτότυπο.', rows};
      const c = ctx.confirmations.create(grant, {action: 'MYDATA_PREFILL', storeId, payload: {orderIds: ok.map(r => r.orderId), local: true}});
      return {ok: true, action: 'Συμπλήρωση γραμμών από το πρωτότυπο myDATA (τοπικά, χωρίς βοηθό)', storeId, drafts: ok, notAllowed: rows.filter(r => !r.eligible),
        charge: 'Καμία χρέωση βοηθού/wallet.',
        effect: 'Οι τοπικοί αναγνώστες διαβάζουν το αποθηκευμένο PDF και γράφουν γραμμές στο πρόχειρο για έλεγχο. Δεν οριστικοποιείται τίποτα. Καταγράφεται στο ιστορικό.', ...c};
    }},
  {name: 'mws_prepare_mydata_sync', title: 'Προετοιμασία: λήψη εκκρεμών πρωτοτύπων myDATA (χωρίς χρέωση βοηθού)', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) λήψη myDATA για ένα κατάστημα, όπως το κουμπί «Λήψη από myDATA», αλλά χωρίς AI jobs/χρέωση: νέα παραστατικά και εκκρεμή πρωτότυπα PDF (μαζί με την οριοθετημένη επανάληψη impact/Epsilon attempt 3→4). Κάθε γύρος κατεβάζει έως 3 πρωτότυπα· rounds 1–5. Επιστρέφει ανά παραστατικό αν κατέβηκε ή το στάδιο αποτυχίας. Μετά: mws_prepare_mydata_prefill για τις γραμμές. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'},
      rounds: {type: 'integer', minimum: 1, maximum: 5}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'rounds'].includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const rounds = args.rounds ?? 1;
      if (!Number.isInteger(rounds) || rounds < 1 || rounds > 5) fail('MWS_INVALID_ARGUMENTS', 422);
      const denied = ownerOnly(grant); if (denied) return denied;
      const c = ctx.confirmations.create(grant, {action: 'MYDATA_SYNC_NO_AI', storeId: args.storeId, payload: {rounds}});
      return {ok: true, action: 'Λήψη myDATA και εκκρεμών πρωτοτύπων (χωρίς βοηθό)', storeId: args.storeId, rounds, maxOriginals: rounds * 3,
        charge: 'Καμία χρέωση βοηθού/wallet· δεν δημιουργούνται AI jobs.',
        effect: 'Νέα παραστατικά της ΑΑΔΕ μπαίνουν στα Πρόχειρα και κατεβαίνουν εκκρεμή πρωτότυπα PDF. Δεν καταχωρείται απόθεμα, δεν γίνεται διαβίβαση. Καταγράφεται στο ιστορικό.', ...c};
    }},
];

export const mydataPrefillConfirm = {
  async MYDATA_PREFILL(grant, ctx, item) {
    const results = [];
    for (const orderId of item.payload.orderIds) {
      const local = item.payload.local === true;
      const r = await call(grant, ctx, item.storeId, local
        ? {method: 'POST', path: `/api/commerce/documents/mydata/orders/${encodeURIComponent(orderId)}/local-prefill`, body: {storeId: item.storeId}, timeout: 120_000}
        : {method: 'POST', path: `/api/commerce/documents/mydata/orders/${encodeURIComponent(orderId)}/prefill`, body: {storeId: item.storeId}, timeout: 170_000});
      if (!r.ok) {results.push({orderId, ok: false, why: r.message || 'Απορρίφθηκε.'}); continue;}
      const d = r.data || {}, row = {orderId, ok: Boolean(d.lineCount) && !d.reconciliationRequired, lineCount: d.lineCount ?? null,
        ...(d.prefillSource ? {prefillSource: d.prefillSource} : {}), ...(d.prefillReason ? {prefillReason: d.prefillReason} : {}),
        ...(d.reconciliationRequired ? {why: 'Χρειάζεται συμφωνία με πρόχειρο POS (ίδιο τιμολόγιο) στη θυρίδα myDATA.'} : {})};
      if (row.lineCount) {
        const detail = await call(grant, ctx, item.storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId: item.storeId}});
        if (detail.ok) {const o = summarizeOrder(detail.data); Object.assign(row, {invoiceNumber: o.invoiceNumber, gross: o.totalGross ?? null});}
      }
      results.push(row);
    }
    return {ok: results.some(r => r.ok), done: 'MYDATA_PREFILL', filled: results.filter(r => r.ok).length, results,
      ...(item.payload.local ? {charge: 'Καμία χρέωση βοηθού.'} : {}),
      next: 'Έλεγξε τις γραμμές και ότι το σύνολο ισούται με το myDATA (mws_purchase_invoice_detail) πριν από οριστικοποίηση.'};
  },
  async MYDATA_SYNC_NO_AI(grant, ctx, item) {
    const documents = new Map(); let downloaded = 0, failed = 0, created = 0, roundsRun = 0, stop = null;
    for (let round = 0; round < item.payload.rounds; round++) {
      const r = await call(grant, ctx, item.storeId, {method: 'POST', path: '/api/commerce/documents/mydata/sync-originals', body: {storeId: item.storeId, rounds: 1}, timeout: 180_000});
      if (!r.ok) {stop = r.message || 'Η λήψη δεν ολοκληρώθηκε.'; break;}
      roundsRun++; downloaded += r.data?.originalsDownloaded || 0; failed += r.data?.originalsFailed || 0; created += r.data?.created || 0;
      for (const d of r.data?.documents || []) documents.set(d.inboxId, d);
      // Νέος γύρος μόνο αν ο προηγούμενος κατέβασε κάτι: αλλιώς θα ξαναδοκίμαζε το ίδιο αποτυχημένο παραστατικό
      // και θα ξόδευε τις προσπάθειές του (21/12 ΔΡΑΚΟΥ: 00ΤΔΓ 17701 έφτασε 3 σε ένα λεπτό).
      if (!(r.data?.documents || []).length || !(r.data?.originalsDownloaded > 0)) break;
    }
    return {ok: roundsRun > 0, done: 'MYDATA_SYNC_NO_AI', rounds: roundsRun, created, originalsDownloaded: downloaded, originalsFailed: failed, aiJobsCreated: 0,
      documents: [...documents.values()], ...(stop ? {stoppedBecause: stop} : {}),
      next: 'Για τα πρόχειρα με πρωτότυπο που κατέβηκε: mws_prepare_mydata_prefill (orderId).'};
  },
};
