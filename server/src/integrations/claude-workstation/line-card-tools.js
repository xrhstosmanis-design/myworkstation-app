import {fail} from './errors.js';

// Μεταφορά μεμονωμένων γραμμών καταχωρισμένων τιμολογίων στη σωστή καρτέλα είδους
// (24/12/2026: KINDER BUENO μέσα στο KINDER ΕΚΠΛΗΞΗ), χωρίς επαναφορά ολόκληρου του τιμολογίου.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const refused = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})});
const WHY = {LINE_NOT_FOUND: 'Δεν βρέθηκε η γραμμή στο κατάστημα.', PRODUCT_NOT_FOUND: 'Δεν βρέθηκε ενεργό είδος.', ALREADY_THERE: 'Η γραμμή είναι ήδη σε αυτό το είδος.',
  LINE_WITHOUT_PRODUCT: 'Η γραμμή δεν έχει είδος.', NOT_APPROVED: 'Το τιμολόγιο δεν είναι οριστικό.', STOCK_NOT_TRACKED: 'Κάποιο από τα δύο είδη δεν παρακολουθεί απόθεμα.',
  NO_STOCK_POSTING: 'Το τιμολόγιο δεν έχει καταχωρίσει απόθεμα· διόρθωσέ το με το mws_prepare_purchase_invoice_correction.',
  STOCK_MISMATCH: 'Οι κινήσεις αποθέματος δεν συμφωνούν με τις γραμμές· χρειάζεται έλεγχο.', DOCUMENT_LINE_UNCLEAR: 'Δεν ταυτοποιήθηκε με βεβαιότητα η γραμμή του εγκεκριμένου παραστατικού.'};

export const lineCardTools = [
  {name: 'mws_prepare_move_purchase_lines', title: 'Προετοιμασία μεταφοράς γραμμών αγοράς σε άλλο είδος', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) τη μεταφορά έως 100 γραμμών ΗΔΗ καταχωρισμένων τιμολογίων αγοράς στη σωστή καρτέλα είδους: αλλάζει το είδος της γραμμής, μεταφέρει τα τεμάχια από τη λάθος στη σωστή καρτέλα (όχι σε όποια μετρήθηκε με απογραφή μετά την καταχώριση), διορθώνει το κόστος που προήλθε από τη γραμμή και την αντιστοίχιση του κωδικού. Δεν ανοίγει το τιμολόγιο και δεν αλλάζει σύνολα ή πληρωμές. lineId από το mws_purchase_invoice_detail. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'lines', 'reason'], properties: {storeId: {type: 'string'}, reason: {type: 'string', minLength: 5, maxLength: 300},
      lines: {type: 'array', minItems: 1, maxItems: 100, items: {type: 'object', additionalProperties: false, required: ['lineId', 'productId'], properties: {
        lineId: {type: 'string'}, productId: {type: 'string', description: 'Το σωστό είδος, από το mws_find_products'}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'lines', 'reason']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.reason !== 'string' || args.reason.trim().length < 5 || args.reason.length > 300) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 100) fail('MWS_INVALID_ARGUMENTS', 422);
      const items = args.lines.map(l => {only(l, ['lineId', 'productId']);
        if (![l.lineId, l.productId].every(v => typeof v === 'string' && ID.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
        return {lineId: l.lineId, productId: l.productId};});
      if (new Set(items.map(i => i.lineId)).size !== items.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, reason = args.reason.trim();
      const preview = body => storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/purchase-line-card/preview', body});
      let r = await preview({storeId, reason, items});
      if (!r.ok) return refused(r);
      const skipped = r.data.lines.filter(l => !l.ok).map(l => ({lineId: l.lineId, invoiceNumber: l.invoiceNumber ?? null, description: l.description ?? null, why: WHY[l.reason] || l.reason}));
      const ready = items.filter(i => r.data.lines.some(l => l.ok && l.lineId === i.lineId));
      if (!ready.length) return {ok: false, reason: 'Καμία γραμμή δεν μπορεί να μεταφερθεί.', skipped};
      // Η έγκριση δένεται με το hash ακριβώς των γραμμών που θα εκτελεστούν.
      if (skipped.length) {r = await preview({storeId, reason, items: ready}); if (!r.ok) return refused(r); if (r.data.rejected) return {ok: false, reason: 'Τα δεδομένα άλλαξαν. Κάνε νέα προετοιμασία.'};}
      const c = ctx.confirmations.create(grant, {action: 'MOVE_PURCHASE_LINES', storeId, payload: {storeId, reason, items: ready, previewHash: r.data.hash, confirm: true}});
      return {ok: true, action: 'Μεταφορά γραμμών αγοράς στη σωστή καρτέλα', storeId, reason, count: ready.length,
        lines: r.data.lines.map(l => ({lineId: l.lineId, invoiceNumber: l.invoiceNumber, description: l.description, from: l.fromProduct, to: l.toProduct, pieces: l.quantity,
          ...(l.fromCounted ? {note: 'Η παλιά καρτέλα μετρήθηκε με απογραφή μετά την καταχώριση· το απόθεμά της δεν αλλάζει.'} : {}),
          ...(l.toCounted ? {noteTo: 'Η σωστή καρτέλα μετρήθηκε με απογραφή μετά την καταχώριση· το απόθεμά της δεν αλλάζει.'} : {})})),
        products: r.data.products.map(p => ({product: p.name, stockBefore: p.stockBefore, stockAfter: p.stockAfter, costBefore: p.costBefore, costAfter: p.costAfter,
          ...(p.hasStoreCost ? {note: 'Έχει ξεχωριστό κόστος καταστήματος, που δεν αλλάζει.'} : {})})),
        skipped, effect: 'Σύνολα τιμολογίων, πληρωμές και λιανικές δεν αλλάζουν. Μετά τη μεταφορά, η επαναφορά αυτών των τιμολογίων σε πρόχειρο δεν επιτρέπεται.', ...c};
    }},
];

export const lineCardConfirm = {
  async MOVE_PURCHASE_LINES(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/commerce/purchase-line-card/apply', body: item.payload});
    if (!r.ok) return refused(r);
    return {ok: true, corrected: r.data.corrected, products: r.data.products.map(p => ({product: p.name, stockAfter: p.stockAfter, costAfter: p.costAfter}))};
  },
};
