import {fail} from './errors.js';
import {mapLimit} from './cash-tools.js';

// Λίστα ιδιοκτήτη §6 (21/12/2026): ορισμός/διόρθωση αντιστοιχίσεων «κωδικός προμηθευτή → είδος», έως 100 μαζί.
// Προεπισκόπηση: τρέχουσα αντιστοίχιση (GET /api/commerce/supplier-item-mappings) και όνομα είδους (catalog).
// Εκτέλεση: native POST /api/commerce/supplier-item-mappings/set (audit, μία συναλλαγή).
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const norm = v => String(v || '').trim().toLocaleUpperCase('el-GR').replace(/\s+/g, '');
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const REFUSAL = {SUPPLIER_NOT_FOUND: 'Δεν βρέθηκε ενεργός προμηθευτής.', PRODUCT_NOT_FOUND: 'Δεν βρέθηκε ενεργό είδος.'};

const DAY = /^\d{4}-\d{2}-\d{2}$/, MAX_APPLY = 100;
const day = v => {if (v === undefined) return undefined; if (typeof v !== 'string' || !DAY.test(v) || Number.isNaN(Date.parse(v))) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const REVIEW = {DIFFERENT_CARDS: 'Το ίδιο barcode/κωδικός δείχνει σε περισσότερες από μία κάρτες.', DIFFERENT_UNITS: 'Τα καταστήματα έχουν άλλα τεμάχια ανά κιβώτιο.',
  SIZE_MISMATCH: 'Η περιγραφή και η κάρτα έχουν άλλο μέγεθος.', UNRELATED_NAME: 'Η περιγραφή και η κάρτα δεν έχουν κοινή λέξη.'};
const refusedCall = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα.' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})});
const savedMappings = (grant, ctx, storeId, orderId, confirmed) => storeCall(grant, ctx, storeId, {method: 'POST',
  path: `/api/purchase-orders/${encodeURIComponent(orderId)}/saved-mappings`, body: {storeId, ...(confirmed ? {confirmed} : {})}});

export const mappingTools = [
  // 26/12/2026: νέο κατάστημα παίρνει έτοιμη τη δουλειά των άλλων (ίδιο ΑΦΜ + κωδικός + barcode).
  {name: 'mws_supplier_mapping_suggestions', title: 'Προτάσεις αντιστοίχισης από άλλα καταστήματα', readOnly: true,
    description: 'Μόνο ανάγνωση, μόνο Super Admin. Για τους κωδικούς προμηθευτών χωρίς κάρτα στα πρόχειρα τιμολόγια ενός καταστήματος, προτείνει κάρτα του ίδιου καταστήματος όταν ο ίδιος προμηθευτής (ΑΦΜ) και κωδικός είναι ήδη αντιστοιχισμένος σε άλλο κατάστημα και συμφωνεί το barcode. suggestions = σίγουρα, review = θέλουν έλεγχο (άλλη κάρτα, τεμάχια, μέγεθος ή όνομα), missing = καμία πρόταση. Έλεγξε τα ονόματα και πέρασέ τα με mws_prepare_set_supplier_mappings και ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}, from: {type: 'string', description: 'Μόνο τιμολόγια με ημερομηνία έκδοσης από (YYYY-MM-DD)'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'from']);
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, reason: 'Διαβάζει αντιστοιχίσεις άλλων καταστημάτων· γίνεται μόνο από Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const from = day(args.from);
      const r = await storeCall(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/supplier-item-mappings/suggest', query: {storeId: args.storeId, ...(from ? {from} : {})}});
      if (!r.ok) return refusedCall(r);
      return {...r.data, review: (r.data.review || []).map(x => ({...x, why: REVIEW[x.why] || x.why}))};
    }},

  {name: 'mws_prepare_apply_saved_mappings', title: 'Προετοιμασία εφαρμογής αντιστοιχίσεων σε πρόχειρα', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) την εφαρμογή των ήδη αποθηκευμένων αντιστοιχίσεων «κωδικός προμηθευτή → είδος» σε έως 100 ΠΡΟΧΕΙΡΑ τιμολόγια μαζί, όπως το κουμπί «Αποθηκευμένες αντιστοιχίσεις» του BackOffice. Συμπληρώνει μόνο γραμμές χωρίς είδος και τεμάχια κιβωτίου· δεν αλλάζει είδος που υπάρχει, ποσά, απόθεμα ή τιμές και δεν τιμολογεί. Χωρίς orderIds παίρνει τα νεότερα που έχουν γραμμές χωρίς κάρτα. checkUnits = γραμμές που έμειναν τεμάχιο ενώ ο κωδικός είναι κιβώτιο: έλεγξέ τες. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'},
      from: {type: 'string', description: 'Μόνο τιμολόγια με ημερομηνία έκδοσης από (YYYY-MM-DD)'}, orderIds: {type: 'array', minItems: 1, maxItems: MAX_APPLY, items: {type: 'string'}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'from', 'orderIds']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = args.storeId, from = day(args.from);
      if (typeof storeId !== 'string' || !ID.test(storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.orderIds !== undefined && (from || !Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > MAX_APPLY
        || args.orderIds.some(v => typeof v !== 'string' || !ID.test(v)) || new Set(args.orderIds).size !== args.orderIds.length)) fail('MWS_INVALID_ARGUMENTS', 422);
      const info = new Map(); let ids = args.orderIds, remaining = 0;
      const list = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/invoice-readiness', query: {storeId}});
      if (!list.ok) return refusedCall(list);
      const supplierOf = new Map([...(list.data.needs || []), ...(list.data.ready || [])].map(n => [n.orderId, n.supplierId]));
      if (!ids) {
        const wanted = (list.data.needs || []).filter(n => n.needs.some(x => ['MAPPING', 'PACK'].includes(x.code)) && !n.needs.some(x => x.code === 'SUPPLIER')
          && (!from || String(n.issueDate || '').slice(0, 10) >= from)).sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')));
        for (const n of wanted) info.set(n.orderId, {invoiceNumber: n.invoiceNumber, supplier: n.supplierName, issueDate: n.issueDate ? String(n.issueDate).slice(0, 10) : null});
        ids = wanted.map(n => n.orderId);
      }
      // Πρώτα όλα τα πρόχειρα, μετά το όριο: αλλιώς όσα δεν έχουν ακόμη αντιστοίχιση θα έκρυβαν τα επόμενα.
      const rows = await mapLimit(ids, 4, async orderId => ({orderId, r: await savedMappings(grant, ctx, storeId, orderId)}));
      const found = rows.filter(x => x.r.ok && x.r.data?.matches?.length), take = found.slice(0, MAX_APPLY);
      remaining = found.length - take.length;
      const skipped = rows.filter(x => !x.r.ok).map(x => ({orderId: x.orderId, ...(info.get(x.orderId) || {}), why: x.r.message || 'Δεν είναι πρόχειρο με προμηθευτή.'}));
      if (!take.length) return {ok: false, reason: 'Καμία γραμμή δεν ταιριάζει με αποθηκευμένη αντιστοίχιση.', checked: rows.length, skipped};
      const orders = take.map(x => ({orderId: x.orderId, confirmed: x.r.data.matches.map(m => ({id: m.id, productId: m.productId, invoiceUnit: m.invoiceUnit, stockUnitsPerInvoiceUnit: m.stockUnitsPerInvoiceUnit}))}));
      const all = take.flatMap(x => x.r.data.matches.map(m => ({...m, orderId: x.orderId}))), items = new Map();
      for (const m of all) {
        const key = `${m.supplierCode}|${m.productId}|${m.invoiceUnit}|${m.stockUnitsPerInvoiceUnit}`, old = items.get(key);
        if (old) old.lines++; else items.set(key, {supplierCode: m.supplierCode, description: m.description, product: m.productName ?? m.productId,
          unit: m.invoiceUnit === 'PACKAGE' ? `κιβώτιο × ${m.stockUnitsPerInvoiceUnit}` : 'τεμάχιο', lines: 1});
      }
      // Κιβώτιο στην αντιστοίχιση, αλλά η τιμή δεν το έδειξε και η γραμμή μένει τεμάχιο: το δείχνουμε για έλεγχο.
      const packs = new Map();
      for (const supplierId of new Set(take.map(x => supplierOf.get(x.orderId)).filter(Boolean))) {
        const m = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/supplier-item-mappings', query: {supplierId}});
        for (const row of m.ok && Array.isArray(m.data) ? m.data : []) if (Number(row.unitsPerPackage) > 1) packs.set(`${supplierId}|${norm(row.supplierItemCode)}`, Number(row.unitsPerPackage));
      }
      for (const m of all) if (m.invoiceUnit !== 'PACKAGE') m.mappedUnits = packs.get(`${supplierOf.get(m.orderId)}|${norm(m.supplierCode)}`);
      const c = ctx.confirmations.create(grant, {action: 'APPLY_SAVED_MAPPINGS', storeId, payload: {storeId, orders}});
      return {ok: true, action: 'Εφαρμογή αποθηκευμένων αντιστοιχίσεων σε πρόχειρα', storeId, checked: rows.length, invoices: take.length, lines: all.length, ...(remaining ? {remaining} : {}),
        items: [...items.values()].slice(0, 400),
        checkUnits: all.filter(m => m.mappedUnits).slice(0, 200).map(m => ({orderId: m.orderId, ...(info.get(m.orderId) || {}), supplierCode: m.supplierCode, description: m.description, quantity: Number(m.quantity), mappedUnits: m.mappedUnits})),
        skipped, effect: 'Μόνο πρόχειρα: μπαίνει το είδος (και τα τεμάχια κιβωτίου) στις γραμμές που δεν το είχαν. Ποσά, απόθεμα, τιμές και τιμολόγηση δεν αλλάζουν.', ...c};
    }},

  {name: 'mws_prepare_set_supplier_mappings', title: 'Προετοιμασία αντιστοιχίσεων κωδικών προμηθευτή', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) ορισμό ή διόρθωση έως 100 αντιστοιχίσεων «κωδικός προμηθευτή → είδος» (και προαιρετικά τεμάχια ανά μονάδα τιμολογίου), ώστε τα επόμενα τιμολόγια να ταιριάζουν αυτόματα. Δείχνει την τρέχουσα αντιστοίχιση κάθε κωδικού. Δεν αλλάζει τιμολόγια, απόθεμα ή τιμές. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'mappings', 'reason'], properties: {storeId: {type: 'string'},
      reason: {type: 'string', minLength: 3, maxLength: 300},
      mappings: {type: 'array', minItems: 1, maxItems: 100, items: {type: 'object', additionalProperties: false, required: ['supplierId', 'supplierCode', 'productId'], properties: {
        supplierId: {type: 'string'}, supplierCode: {type: 'string', maxLength: 120}, productId: {type: 'string', description: 'Από το mws_find_products'},
        unitsPerPackage: {type: 'number', exclusiveMinimum: 0, description: 'Τεμάχια αποθήκης ανά μονάδα τιμολογίου (π.χ. κιβώτιο 24)'}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'mappings', 'reason']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (typeof args.reason !== 'string' || args.reason.trim().length < 3 || args.reason.length > 300) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.mappings) || !args.mappings.length || args.mappings.length > 100) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, reason = args.reason.trim();
      const mappings = args.mappings.map(m => {only(m, ['supplierId', 'supplierCode', 'productId', 'unitsPerPackage']);
        if (![m.supplierId, m.productId].every(v => typeof v === 'string' && ID.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
        const code = norm(m.supplierCode); if (!code || code.length > 120) fail('MWS_INVALID_ARGUMENTS', 422);
        if (m.unitsPerPackage !== undefined && !(typeof m.unitsPerPackage === 'number' && m.unitsPerPackage > 0 && m.unitsPerPackage <= 100000)) fail('MWS_INVALID_ARGUMENTS', 422);
        return {supplierId: m.supplierId, supplierItemCode: code, productId: m.productId, ...(m.unitsPerPackage !== undefined ? {unitsPerPackage: m.unitsPerPackage} : {})};});
      if (new Set(mappings.map(m => `${m.supplierId}|${m.supplierItemCode}`)).size !== mappings.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const current = new Map();
      for (const supplierId of new Set(mappings.map(m => m.supplierId))) {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/supplier-item-mappings', query: {supplierId}, maxBytes: 4 << 20});
        if (!r.ok) return {ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα σε αυτό το κατάστημα.' : 'Δεν διαβάστηκαν οι αντιστοιχίσεις.'};
        for (const m of Array.isArray(r.data) ? r.data : []) current.set(`${supplierId}|${norm(m.supplierItemCode)}`, m);
      }
      const names = new Map();
      for (const productId of new Set(mappings.map(m => m.productId))) {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/catalog', query: {productId}});
        const p = r.ok && Array.isArray(r.data) ? r.data.find(x => x.id === productId) : null;
        if (p) names.set(productId, {name: p.name, sku: p.sku ?? null, active: p.active !== false});
      }
      // Η ίδια κάρτα δεν αλλάζει τίποτα, αλλά η ρητή επιβεβαίωση σταματά την προειδοποίηση «δεν μοιάζει η κάρτα».
      const rows = mappings.map(m => {
        const before = current.get(`${m.supplierId}|${m.supplierItemCode}`), product = names.get(m.productId);
        const why = !product ? 'Δεν βρέθηκε το είδος.' : !product.active ? 'Το είδος είναι ανενεργό.' : null;
        const same = before && before.productId === m.productId && (m.unitsPerPackage === undefined || Number(before.unitsPerPackage) === m.unitsPerPackage);
        return {...m, product: product?.name ?? null, sku: product?.sku ?? null, eligible: !why,
          change: !before ? 'Νέα αντιστοίχιση' : before.productId === m.productId ? (same ? 'Ίδια κάρτα: επιβεβαίωση' : 'Αλλαγή τεμαχίων ανά μονάδα') : 'Αλλαγή είδους',
          ...(before ? {currentProduct: before.productName ?? before.productId, currentUnitsPerPackage: before.unitsPerPackage == null ? null : Number(before.unitsPerPackage)} : {}),
          ...(why ? {why} : {})};
      });
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Καμία αλλαγή για καταχώριση.', rows};
      const c = ctx.confirmations.create(grant, {action: 'SET_SUPPLIER_MAPPINGS', storeId, payload: {storeId, reason,
        mappings: ok.map(({supplierId, supplierItemCode, productId, unitsPerPackage}) => ({supplierId, supplierItemCode, productId, ...(unitsPerPackage !== undefined ? {unitsPerPackage} : {})}))}});
      return {ok: true, action: 'Αντιστοιχίσεις κωδικών προμηθευτή', storeId, reason, count: ok.length,
        changes: ok.map(({eligible, ...r}) => r), skipped: rows.filter(r => !r.eligible).map(({eligible, ...r}) => r),
        effect: 'Τα επόμενα τιμολόγια με αυτούς τους κωδικούς ταιριάζουν στα είδη αυτά. Παλιά τιμολόγια, απόθεμα και τιμές δεν αλλάζουν.', ...c};
    }},
];

export const mappingConfirm = {
  async APPLY_SAVED_MAPPINGS(grant, ctx, item) {
    // Κάθε τιμολόγιο ξαναελέγχεται στον server (409 αν άλλαξε κάτι από την προεπισκόπηση)· ένα που απορρίπτεται δεν σταματά τα υπόλοιπα.
    const rows = await mapLimit(item.payload.orders, 2, async o => ({o, r: await savedMappings(grant, ctx, item.storeId, o.orderId, o.confirmed)}));
    const failed = rows.filter(x => !x.r.ok);
    return {ok: !failed.length, invoices: rows.length - failed.length, lines: rows.filter(x => x.r.ok).reduce((s, x) => s + (x.r.data?.applied || 0), 0),
      ...(failed.length ? {failed: failed.map(x => ({orderId: x.o.orderId, status: x.r.status, why: x.r.message || 'Απορρίφθηκε.'}))} : {})};
  },
  async SET_SUPPLIER_MAPPINGS(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/commerce/supplier-item-mappings/set', body: item.payload});
    if (!r.ok) return {ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα.' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})};
    return {ok: r.data?.ok !== false, done: r.data?.done ?? 0, unchanged: r.data?.unchanged ?? 0, refused: r.data?.refused ?? 0,
      results: (r.data?.results || []).map(x => ({supplierCode: x.supplierItemCode, productId: x.productId, ok: x.ok, ...(x.ok ? {} : {why: REFUSAL[x.reason] || x.reason})}))};
  },
};
