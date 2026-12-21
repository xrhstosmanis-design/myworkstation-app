import {fail} from './errors.js';

// Λίστα ιδιοκτήτη §4 (21/12/2026): νέος προμηθευτής από ΑΦΜ μέσω Claude.
// Στοιχεία από την ΑΑΔΕ (ή VIES όταν δεν έχει ρυθμιστεί η ΑΑΔΕ) μέσω του native
// GET /api/commerce/vat-lookup· δημιουργία με το native POST /api/commerce/suppliers (όπως η οθόνη
// «Νέα εγγραφή προμηθευτή»). Αν υπάρχει ήδη ενεργός προμηθευτής με το ίδιο ΑΦΜ, δεν δημιουργείται
// δεύτερος (έλεγχος και στην προετοιμασία και αμέσως πριν από τη δημιουργία).
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const text = (v, max) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || !v.trim() || v.length > max) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim().replace(/\s+/g, ' ');
};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const lookup = (grant, ctx, storeId, taxId, extra = {}) =>
  storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/vat-lookup', query: {storeId, taxId, ...extra}});


// Λίστα ιδιοκτήτη 2 §6: ανάθεση σε πρόχειρα «χωρίς προμηθευτή» (μόνο NEW, χωρίς προμηθευτή).
async function assignable(grant, ctx, storeId, list) {
  if (list === undefined) return {ok: true, orders: [], skipped: []};
  if (!Array.isArray(list) || list.length > 50 || list.some(id => typeof id !== 'string' || !ID.test(id)) || new Set(list).size !== list.length) fail('MWS_INVALID_ARGUMENTS', 422);
  const orders = [], skipped = [];
  for (const orderId of list) {
    const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
    const o = r.ok ? r.data?.order || {} : null;
    if (!o) skipped.push({orderId, why: 'Δεν βρέθηκε στο κατάστημα.'});
    else if (o.status !== 'NEW') skipped.push({orderId, invoiceNumber: o.invoiceNumber ?? null, why: `Κατάσταση ${o.status}: ανάθεση μόνο σε πρόχειρο.`});
    else if (o.supplierId) skipped.push({orderId, invoiceNumber: o.invoiceNumber ?? null, why: 'Έχει ήδη προμηθευτή· η αλλαγή γίνεται με διόρθωση τιμολογίου.'});
    else orders.push({orderId, invoiceNumber: o.invoiceNumber ?? null, mydataIssuer: o.mydataIssuerName ?? null});
  }
  return {ok: true, orders, skipped};
}
function existingOffer(grant, ctx, storeId, supplier, assign) {
  const base = {ok: true, exists: true, supplier, note: 'Ο προμηθευτής υπάρχει ήδη· δεν δημιουργείται νέος.'};
  if (!assign.orders.length) return {...base, ...(assign.skipped.length ? {notAssignable: assign.skipped} : {})};
  const c = ctx.confirmations.create(grant, {action: 'ASSIGN_SUPPLIER', storeId, payload: {storeId, supplierId: supplier.id, orderIds: assign.orders.map(o => o.orderId)}});
  return {...base, action: `Ανάθεση του υπάρχοντος προμηθευτή σε ${assign.orders.length} πρόχειρα`, assignTo: assign.orders,
    ...(assign.skipped.length ? {notAssignable: assign.skipped} : {}), ...c};
}
async function assignOrders(grant, ctx, storeId, supplierId, orderIds = []) {
  const results = [];
  for (const orderId of orderIds) {
    const r = await storeCall(grant, ctx, storeId, {method: 'PATCH', path: `/api/purchase-orders/${encodeURIComponent(orderId)}`, body: {supplierId}});
    results.push(r.ok ? {orderId, ok: true} : {orderId, ok: false, why: r.message || 'Απορρίφθηκε.'});
  }
  return results;
}

export const supplierTools = [
  {name: 'mws_prepare_new_supplier', title: 'Προετοιμασία νέου προμηθευτή από ΑΦΜ', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) νέο προμηθευτή από ελληνικό ΑΦΜ: φέρνει επωνυμία/διεύθυνση από ΑΑΔΕ (ή VIES) και ελέγχει αν υπάρχει ήδη στην εταιρεία. Αν υπάρχει, επιστρέφει τον υπάρχοντα και δεν ετοιμάζει τίποτα. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'taxId'], properties: {storeId: {type: 'string'},
      taxId: {type: 'string', description: '9 ψηφία'}, name: {type: 'string', maxLength: 180, description: 'Μόνο αν η ΑΑΔΕ/VIES δεν δίνει επωνυμία· αλλιώς αγνοείται'},
      email: {type: 'string', maxLength: 180}, phone: {type: 'string', maxLength: 40},
      assignToOrderIds: {type: 'array', maxItems: 50, items: {type: 'string'}, description: 'Πρόχειρα «χωρίς προμηθευτή» που θα πάρουν αυτόν τον προμηθευτή (νέο ή υπάρχοντα)'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'taxId', 'name', 'email', 'phone', 'assignToOrderIds']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Νέος προμηθευτής μέσω Claude γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, taxId = String(args.taxId || '').replace(/\D/g, '');
      if (!/^\d{9}$/.test(taxId)) return {ok: false, reason: 'Το ελληνικό ΑΦΜ πρέπει να έχει 9 ψηφία.'};
      const email = text(args.email, 180), phone = text(args.phone, 40), givenName = text(args.name, 180);
      const assign = await assignable(grant, ctx, storeId, args.assignToOrderIds);
      if (!assign.ok) return assign;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('MWS_INVALID_ARGUMENTS', 422);
      const local = await lookup(grant, ctx, storeId, taxId, {localOnly: '1'});
      if (!local.ok && local.status === 403) return {ok: false, reason: 'Δεν έχεις δικαίωμα ελέγχου ΑΦΜ σε αυτό το κατάστημα.'};
      if (local.ok && local.data?.existingSupplier) return existingOffer(grant, ctx, storeId, local.data.existingSupplier, assign);
      let official = await lookup(grant, ctx, storeId, taxId, {official: '1'}), source = 'ΑΑΔΕ';
      if (!official.ok && official.status === 409) {official = await lookup(grant, ctx, storeId, taxId); source = 'VIES';}
      const found = official.ok ? official.data : null;
      if (found?.existingSupplier) return existingOffer(grant, ctx, storeId, found.existingSupplier, assign);
      const name = (found?.valid && found.name?.trim()) ? found.name.trim().replace(/\s+/g, ' ').slice(0, 180) : givenName;
      if (!name) return {ok: false, reason: official.message || 'Το ΑΦΜ δεν επιβεβαιώθηκε και δεν δόθηκε επωνυμία.', source};
      const supplier = {name, taxId, ...(found?.address ? {address: String(found.address).slice(0, 250)} : {}), ...(found?.city ? {city: String(found.city).slice(0, 120)} : {}),
        ...(email ? {email} : {}), ...(phone ? {phone} : {})};
      const c = ctx.confirmations.create(grant, {action: 'NEW_SUPPLIER', storeId, payload: {storeId, supplier, orderIds: assign.orders.map(o => o.orderId)}});
      return {ok: true, action: 'Νέος προμηθευτής' + (assign.orders.length ? ` και ανάθεση σε ${assign.orders.length} πρόχειρα` : ''), storeId, supplier,
        ...(assign.orders.length ? {assignTo: assign.orders} : {}), ...(assign.skipped.length ? {notAssignable: assign.skipped} : {}), verified: Boolean(found?.valid), source: found?.valid ? source : 'Χωρίς επιβεβαίωση — επωνυμία από τον χρήστη',
        ...(found?.profession ? {profession: found.profession} : {}), effect: 'Δημιουργείται ενεργός προμηθευτής για όλη την εταιρεία.', ...c};
    }},
];

export const supplierConfirm = {
  async NEW_SUPPLIER(grant, ctx, item) {
    const {storeId, supplier} = item.payload;
    const local = await lookup(grant, ctx, storeId, supplier.taxId, {localOnly: '1'});
    let supplierId, out;
    if (local.ok && local.data?.existingSupplier) {supplierId = local.data.existingSupplier.id; out = {ok: true, already: true, supplier: local.data.existingSupplier};}
    else {
      const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/suppliers', body: supplier});
      if (!r.ok) return {ok: false, status: r.status, reason: r.status === 403 ? 'Δεν έχεις δικαίωμα δημιουργίας προμηθευτή.' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})};
      supplierId = r.data?.id; out = {ok: true, done: 'NEW_SUPPLIER', supplierId, name: r.data?.name || supplier.name};
    }
    if (item.payload.orderIds?.length && supplierId) {const a = await assignOrders(grant, ctx, storeId, supplierId, item.payload.orderIds); out.assigned = a; out.ok = out.ok && a.every(x => x.ok);}
    return out;
  },
  async ASSIGN_SUPPLIER(grant, ctx, item) {
    const a = await assignOrders(grant, ctx, item.storeId, item.payload.supplierId, item.payload.orderIds);
    return {ok: a.every(x => x.ok), done: 'ASSIGN_SUPPLIER', supplierId: item.payload.supplierId, assigned: a};
  },
};
