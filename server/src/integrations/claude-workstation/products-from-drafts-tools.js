import {fail} from './errors.js';

// Εντολή ιδιοκτήτη 29/12/2026: άδειο κατάστημα → είδη χωρίς barcode από τα πρόχειρα τιμολόγια, μόνο Super Admin.
const ID = /^[A-Za-z0-9_-]{1,180}$/, PATH = '/api/owner-products/products-from-drafts';
const call = async (grant, ctx, storeId, body) => ctx.native(grant, {method: 'POST', path: PATH, body, timeout: 175_000, authorization: await ctx.platform.scoped(grant, storeId)});

export const productsFromDraftsTools = [
  {name: 'mws_prepare_products_from_drafts', title: 'Προετοιμασία νέων ειδών από πρόχειρα τιμολόγια', readOnly: true,
    description: 'Για άδειο ή νέο κατάστημα. Ετοιμάζει (ΔΕΝ εκτελεί), για όλα τα πρόχειρα τιμολόγια του myDATA μαζί: προμηθευτές από το ΑΦΜ εκδότη, νέα είδη ΧΩΡΙΣ barcode (ένα ανά προμηθευτή και κωδικό), λιανική από την τυπωμένη τιμή ή από τα άλλα καταστήματα με ίδιο ΑΦΜ και κωδικό (αλλιώς 0), κωδικούς προμηθευτών και σύνδεση των γραμμών. Δεν αλλάζει απόθεμα, ποσά ή κατάσταση τιμολογίου· η οριστικοποίηση γίνεται μετά με mws_prepare_finalize_purchase_drafts. content: κανόνες, ένας ανά γραμμή, ισχύει ο πρώτος που ταιριάζει: «[@ΑΦΜ ]ΛΕΞΗ|ΛΕΞΗ+ΛΕΞΗ => ΚΑΤΗΓΟΡΙΑ > ΥΠΟΚΑΤΗΓΟΡΙΑ[ => ΚΟΙΝΗ ΚΑΡΤΑ]» ή «[@ΑΦΜ ]ΛΕΞΕΙΣ => ΕΞΟΔΟ» για εξοπλισμό. «|» = ή, «+» = και, αρχή λέξης, «ΛΕΞΗ!» = ολόκληρη λέξη, «*» = όλα. Οι κατηγορίες πρέπει να υπάρχουν. Μόνο Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'content'], properties: {storeId: {type: 'string'}, content: {type: 'string', maxLength: 60000}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'content'].includes(k)) || typeof args.storeId !== 'string' || !ID.test(args.storeId)
        || typeof args.content !== 'string' || !args.content.trim() || args.content.length > 60_000) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, reason: 'Γίνεται μόνο από Super Admin.'};
      const {storeId, content} = args, r = await call(grant, ctx, storeId, {storeId, content, preview: true});
      if (!r.ok) return {ok: false, reason: r.message || 'Δεν ετοιμάστηκε η δημιουργία.'};
      const {ok, preview, fingerprint, ...rest} = r.data;
      if (!rest.products && !rest.draftsGetSupplier) return {ok: false, reason: 'Δεν υπάρχει πρόχειρο που να χρειάζεται είδη ή προμηθευτή.', ...rest};
      const c = ctx.confirmations.create(grant, {action: 'PRODUCTS_FROM_DRAFTS', storeId, payload: {storeId, content, fingerprint}});
      return {ok: true, action: 'Νέα είδη από πρόχειρα τιμολόγια', storeId, ...rest,
        effect: 'Όλα σε μία κίνηση: ή όλα ή τίποτα. Τα είδη μπαίνουν ενεργά, χωρίς barcode και με απόθεμα 0. Όσα δεν έχουν λιανική μένουν με τιμή 0 μέχρι να μπει τιμή. Αν αλλάξει κάτι στα πρόχειρα πριν από το ναι, δεν γράφεται τίποτα.', ...c};
    }},
];
export const productsFromDraftsConfirm = {
  async PRODUCTS_FROM_DRAFTS(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {...item.payload, preview: false});
    if (!r.ok) return {ok: false, reason: r.message || 'Δεν επιβεβαιώθηκε η δημιουργία. Έλεγξε με νέα προεπισκόπηση πριν ξαναδοκιμάσεις.'};
    const {newSupplierNames, withoutPriceSample, packagesWithoutUnitsSample, ...rest} = r.data;
    return {...rest, done: 'PRODUCTS_FROM_DRAFTS'};
  },
};
