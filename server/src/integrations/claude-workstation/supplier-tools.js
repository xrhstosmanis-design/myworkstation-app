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

// ΔΡΑΚΟΥ 25/12/2026: παλιά καρτέλα προμηθευτή χωρίς ΑΦΜ (π.χ. Μουχαλής) → τα πρόχειρα του myDATA
// ερχόντουσαν «χωρίς προμηθευτή» και ο νέος προμηθευτής θα γινόταν διπλός. Πριν από νέα καρτέλα
// ψάχνουμε ενεργό προμηθευτή ΧΩΡΙΣ ΑΦΜ με ίδια επωνυμία (ΑΑΔΕ): αν είναι ένας, συμπληρώνεται το ΑΦΜ του.
export const supplierNameKey = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
  .replace(/[.'΄`]/g, '').replace(/[^0-9A-ZΑ-Ω]+/g, ' ').trim();
async function sameNameWithoutVat(grant, ctx, storeId, name) {
  const key = supplierNameKey(name);
  if (!key) return [];
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/suppliers', query: {storeId}});
  const rows = r.ok && Array.isArray(r.data) ? r.data : [];
  return rows.filter(x => x?.active !== false && !/^\d{9}$/.test(String(x?.taxId || '').replace(/\D/g, '')) && supplierNameKey(x?.name) === key)
    .map(x => ({id: x.id, name: x.name, taxId: x.taxId || null}));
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
      if (found?.valid) {
        const same = await sameNameWithoutVat(grant, ctx, storeId, name);
        if (same.length > 1) return {ok: false, reason: 'Υπάρχουν πολλοί προμηθευτές με αυτή την επωνυμία και χωρίς ΑΦΜ· συγχώνευσέ τους πρώτα (mws_prepare_merge_suppliers).', candidates: same};
        if (same.length === 1) {
          const c = ctx.confirmations.create(grant, {action: 'SET_SUPPLIER_TAX_ID', storeId, payload: {storeId, supplierId: same[0].id, taxId, orderIds: assign.orders.map(o => o.orderId)}});
          return {ok: true, exists: true, action: `Συμπλήρωση ΑΦΜ ${taxId} στον υπάρχοντα προμηθευτή` + (assign.orders.length ? ` και ανάθεση σε ${assign.orders.length} πρόχειρα` : ''),
            storeId, supplier: same[0], officialName: name, source, ...(assign.orders.length ? {assignTo: assign.orders} : {}), ...(assign.skipped.length ? {notAssignable: assign.skipped} : {}),
            note: 'Υπάρχει ήδη καρτέλα με την ίδια επωνυμία χωρίς ΑΦΜ· δεν δημιουργείται διπλός. Μετά τη συμπλήρωση τα νέα πρόχειρα του myDATA θα συνδέονται αυτόματα.', ...c};
        }
      }
      const supplier = {name, taxId, ...(found?.address ? {address: String(found.address).slice(0, 250)} : {}), ...(found?.city ? {city: String(found.city).slice(0, 120)} : {}),
        ...(email ? {email} : {}), ...(phone ? {phone} : {})};
      const c = ctx.confirmations.create(grant, {action: 'NEW_SUPPLIER', storeId, payload: {storeId, supplier, orderIds: assign.orders.map(o => o.orderId)}});
      return {ok: true, action: 'Νέος προμηθευτής' + (assign.orders.length ? ` και ανάθεση σε ${assign.orders.length} πρόχειρα` : ''), storeId, supplier,
        ...(assign.orders.length ? {assignTo: assign.orders} : {}), ...(assign.skipped.length ? {notAssignable: assign.skipped} : {}), verified: Boolean(found?.valid), source: found?.valid ? source : 'Χωρίς επιβεβαίωση — επωνυμία από τον χρήστη',
        ...(found?.profession ? {profession: found.profession} : {}), effect: 'Δημιουργείται ενεργός προμηθευτής για όλη την εταιρεία.', ...c};
    }},
  {name: 'mws_prepare_merge_suppliers', title: 'Προετοιμασία: συγχώνευση διπλού προμηθευτή', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) συγχώνευση ενός διπλού προμηθευτή (sourceSupplierId, θα γίνει ανενεργός) σε αυτόν που μένει (targetSupplierId), ίδια εταιρεία: όλα τα τιμολόγια, παραστατικά, πληρωμές, προκαταβολές, διορθώσεις υπολοίπου, δελτία, θυρίδα και αντιστοιχίσεις κωδικών περνούν στον target σε μία συναλλαγή. Απορρίπτεται αν έχουν διαφορετικό ΑΦΜ, ίδιο αριθμό παραστατικού και στους δύο ή ίδιο κωδικό σε διαφορετικό είδος. Δεν αναιρείται αυτόματα. Υποχρεωτική αιτιολογία. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'targetSupplierId', 'sourceSupplierId', 'reason'], properties: {
      storeId: {type: 'string'}, targetSupplierId: {type: 'string', description: 'Ο προμηθευτής που ΜΕΝΕΙ'}, sourceSupplierId: {type: 'string', description: 'Ο διπλός που συγχωνεύεται και γίνεται ανενεργός'},
      reason: {type: 'string', minLength: 5, maxLength: 300}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'targetSupplierId', 'sourceSupplierId', 'reason']);
      for (const k of ['storeId', 'targetSupplierId', 'sourceSupplierId']) if (typeof args[k] !== 'string' || !ID.test(args[k])) fail('MWS_INVALID_ARGUMENTS', 422);
      const reason = text(args.reason, 300);
      if (!reason || reason.length < 5) return {ok: false, reason: 'Χρειάζεται αιτιολογία (τουλάχιστον 5 χαρακτήρες).'};
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Η συγχώνευση προμηθευτών γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const {storeId, targetSupplierId: targetId, sourceSupplierId: sourceId} = args;
      const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/suppliers/merge/preview', body: {storeId, targetId, sourceId}});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Το MyWorkStation απέρριψε την προεπισκόπηση.'};
      const p = r.data || {};
      const why = {SAME_SUPPLIER: 'Είναι ο ίδιος προμηθευτής.', SUPPLIER_NOT_FOUND: 'Δεν βρέθηκε ένας από τους δύο προμηθευτές στην εταιρεία.', TARGET_INACTIVE: 'Ο προμηθευτής που μένει είναι ανενεργός.',
        DIFFERENT_TAX_ID: 'Έχουν διαφορετικό ΑΦΜ: δεν είναι ο ίδιος προμηθευτής.', DUPLICATE_DOCUMENTS: 'Υπάρχει ίδιος αριθμός παραστατικού και στους δύο· θα γινόταν διπλό. Λύσε πρώτα τα διπλά.',
        MAPPING_CONFLICTS: 'Ο ίδιος κωδικός προμηθευτή δείχνει σε διαφορετικό είδος σε κάθε προμηθευτή. Διόρθωσε πρώτα τις αντιστοιχίσεις.'};
      const brief = x => x ? {id: x.id, name: x.name, taxId: x.taxId || null, active: x.active} : null;
      if (!p.ok) return {ok: false, reason: why[p.reason] || p.reason, target: brief(p.target), source: brief(p.source),
        ...(p.duplicateDocuments?.length ? {duplicateDocuments: p.duplicateDocuments} : {}), ...(p.mappingConflicts?.length ? {mappingConflicts: p.mappingConflicts} : {})};
      const c = ctx.confirmations.create(grant, {action: 'MERGE_SUPPLIERS', storeId, payload: {storeId, targetId, sourceId, reason}});
      return {ok: true, action: 'Συγχώνευση διπλού προμηθευτή', storeId, keeps: brief(p.target), mergesAndDeactivates: brief(p.source), reason,
        moves: Object.fromEntries(Object.entries(p.counts || {}).filter(([, n]) => n > 0)), affectedStores: p.stores || [],
        approvedDocumentsGross: p.approvedDocumentsGross, identicalMappingsRemoved: p.sameMappings || 0,
        effect: 'Όλες οι εγγραφές του διπλού περνούν στον προμηθευτή που μένει, σε μία συναλλαγή· ο διπλός γίνεται ανενεργός (δεν διαγράφεται). Απόθεμα και ποσά δεν αλλάζουν. ΔΕΝ αναιρείται αυτόματα. Καταγράφεται με την αιτιολογία.', ...c};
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
  async SET_SUPPLIER_TAX_ID(grant, ctx, item) {
    const {storeId, supplierId, taxId} = item.payload;
    const local = await lookup(grant, ctx, storeId, taxId, {localOnly: '1'});
    if (local.ok && local.data?.existingSupplier && local.data.existingSupplier.id !== supplierId)
      return {ok: false, reason: 'Στο μεταξύ καταχωρίστηκε άλλος προμηθευτής με αυτό το ΑΦΜ· χρειάζεται συγχώνευση.', existingSupplier: local.data.existingSupplier};
    const r = await storeCall(grant, ctx, storeId, {method: 'PATCH', path: `/api/commerce/suppliers/${encodeURIComponent(supplierId)}`, body: {taxId}});
    if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Το MyWorkStation απέρριψε τη συμπλήρωση ΑΦΜ.'};
    const out = {ok: true, done: 'SET_SUPPLIER_TAX_ID', supplierId, taxId, name: r.data?.name};
    if (item.payload.orderIds?.length) {const a = await assignOrders(grant, ctx, storeId, supplierId, item.payload.orderIds); out.assigned = a; out.ok = a.every(x => x.ok);}
    return out;
  },
  async MERGE_SUPPLIERS(grant, ctx, item) {
    const {storeId, targetId, sourceId, reason} = item.payload;
    const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/suppliers/merge', body: {storeId, targetId, sourceId, reason}, timeout: 150_000});
    if (!r.ok) return {ok: false, status: r.status, reason: r.data?.reason || r.message || 'Η συγχώνευση απορρίφθηκε· δεν άλλαξε τίποτα.'};
    return {ok: true, done: 'MERGE_SUPPLIERS', keeps: r.data?.target?.name, deactivated: r.data?.source?.name,
      moved: Object.fromEntries(Object.entries(r.data?.moved || {}).filter(([, n]) => Number(n) > 0))};
  },
  async ASSIGN_SUPPLIER(grant, ctx, item) {
    const a = await assignOrders(grant, ctx, item.storeId, item.payload.supplierId, item.payload.orderIds);
    return {ok: a.every(x => x.ok), done: 'ASSIGN_SUPPLIER', supplierId: item.payload.supplierId, assigned: a};
  },
};
