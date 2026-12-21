import {createHash} from 'node:crypto';
import {fail} from './errors.js';

// Νέα είδη (καρτέλες) και συγχωνεύσεις ειδών μέσω Claude (αίτημα ιδιοκτήτη 21/12/2026).
// Και τα δύο περνούν από τις native διαδρομές της «Αποθήκης» με τα δικαιώματα του χρήστη:
//  - νέα καρτέλα: GET /api/owner-products/new-card/options, POST /api/owner-products/new-card
//  - συγχώνευση: POST /api/owner-products/merge/preview και /merge/confirm
// Πάντα prepare → προεπισκόπηση → ρητό ναι → mws_confirm.

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const UNITS = ['PIECE', 'KG', 'LITER', 'PACKAGE'];
const UNIT_LABEL = {PIECE: 'Τεμάχιο', KG: 'Κιλό', LITER: 'Λίτρο', PACKAGE: 'Συσκευασία'};
const n2 = v => Math.round(Number(v) * 100) / 100;
const num = (v, {min = 0, max = 1_000_000} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail('MWS_INVALID_ARGUMENTS', 422);
  return v;
};
const str = (v, {max = 180, min = 0, pattern, required = false} = {}) => {
  if (v === undefined || v === null || v === '') {if (required) fail('MWS_INVALID_ARGUMENTS', 422); return undefined;}
  if (typeof v !== 'string' || v.trim().length < min || v.length > max || (pattern && !pattern.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim();
};
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const failure = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Δεν έχεις δικαίωμα για αυτή την ενέργεια σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
// Σταθερό UUID από το confirmationId: η επανάληψη του ίδιου confirm δεν δημιουργεί δεύτερο είδος.
export const requestUuid = id => {
  const h = createHash('sha256').update('mws-claude-product:' + id).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${(8 + (parseInt(h[16], 16) & 3)).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

async function cardOptions(grant, ctx, storeId) {
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/new-card/options', query: {storeId}, maxBytes: 2 << 20});
  if (!r.ok) return {failure: failure(r)};
  const d = r.data || {};
  return {
    vatDepartments: (d.vatDepartments || []).map(v => ({vatDepartmentId: v.id, description: v.description, vatRate: Number(v.vatRate), cashRegisterDepartment: v.cashRegisterDepartment ?? null})),
    categories: (d.taxonomy?.categories || []).map(c => ({categoryId: c.id, name: c.name})),
    subcategories: (d.taxonomy?.subcategories || []).map(c => ({subcategoryId: c.id, categoryId: c.categoryId, name: c.name})),
    brands: (d.brands || []).map(b => ({productCompanyId: b.id, name: b.name})),
    suppliers: (d.suppliers || []).map(s => ({supplierId: s.id, name: s.name}))};
}

const barcodeSchema = {type: 'object', additionalProperties: false, required: ['barcode'], properties: {
  barcode: {type: 'string', minLength: 3, maxLength: 80}, unitMultiplier: {type: 'number', exclusiveMinimum: 0, description: 'Τεμάχια ανά barcode (1 = τεμάχιο, π.χ. 24 για κιβώτιο)'},
  salePrice: {type: 'number', minimum: 0}}};

export const productTools = [
  {name: 'mws_product_card_options', title: 'Επιλογές νέας καρτέλας είδους', readOnly: true,
    description: 'Τμήματα ΦΠΑ, κατηγορίες/υποκατηγορίες, εταιρείες προϊόντος και προμηθευτές για νέα καρτέλα είδους. Κάλεσέ το πριν από mws_prepare_new_product.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}, q: {type: 'string', maxLength: 80, description: 'Φίλτρο ονόματος για κατηγορίες/προμηθευτές'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'q']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), q = (str(args.q, {max: 80}) || '').toLowerCase();
      const o = await cardOptions(grant, ctx, storeId);
      if (o.failure) return o.failure;
      const f = list => q ? list.filter(x => String(x.name).toLowerCase().includes(q)) : list;
      return {ok: true, storeId, vatDepartments: o.vatDepartments, categories: f(o.categories).slice(0, 200), subcategories: f(o.subcategories).slice(0, 300),
        brands: f(o.brands).slice(0, 200), suppliers: f(o.suppliers).slice(0, 200), totals: {categories: o.categories.length, suppliers: o.suppliers.length}};
    }},
  {name: 'mws_prepare_new_product', title: 'Προετοιμασία νέου είδους', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ δημιουργεί) νέα καρτέλα είδους, π.χ. για γραμμή τιμολογίου που δεν υπάρχει στο κατάστημα. Πρώτα έλεγξε με mws_find_products (όνομα και barcode) ότι δεν υπάρχει ήδη. Τμήμα ΦΠΑ από mws_product_card_options. Χωρίς αρχικό απόθεμα: το απόθεμα μπαίνει από το τιμολόγιο. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι· μετά βάλε το productId στη γραμμή του τιμολογίου.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'name', 'vatDepartmentId', 'salePrice'], properties: {
      storeId: {type: 'string'}, name: {type: 'string', minLength: 2, maxLength: 250}, sku: {type: 'string', maxLength: 80, description: 'Κενό = αυτόματος κωδικός'},
      vatDepartmentId: {type: 'string'}, unit: {type: 'string', enum: UNITS}, salePrice: {type: 'number', minimum: 0, description: 'Λιανική με ΦΠΑ· 0 = ανενεργό μέχρι να οριστεί τιμή'},
      costPrice: {type: 'number', minimum: 0, description: 'Κόστος χωρίς ΦΠΑ (π.χ. από το τιμολόγιο)'}, categoryId: {type: 'string'}, subcategoryId: {type: 'string'}, productCompanyId: {type: 'string'},
      barcodes: {type: 'array', maxItems: 30, items: barcodeSchema}, supplierId: {type: 'string'}, supplierCode: {type: 'string', maxLength: 120}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'name', 'sku', 'vatDepartmentId', 'unit', 'salePrice', 'costPrice', 'categoryId', 'subcategoryId', 'productCompanyId', 'barcodes', 'supplierId', 'supplierCode']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), name = str(args.name, {min: 2, max: 250, required: true});
      const unit = args.unit === undefined ? 'PIECE' : args.unit;
      if (!UNITS.includes(unit)) fail('MWS_INVALID_ARGUMENTS', 422);
      const salePrice = num(args.salePrice), costPrice = args.costPrice === undefined ? 0 : num(args.costPrice);
      const barcodes = args.barcodes === undefined ? [] : args.barcodes;
      if (!Array.isArray(barcodes) || barcodes.length > 30) fail('MWS_INVALID_ARGUMENTS', 422);
      const bc = barcodes.map(b => {only(b, ['barcode', 'unitMultiplier', 'salePrice']);
        return {barcode: str(b.barcode, {min: 3, max: 80, required: true}), unitMultiplier: b.unitMultiplier === undefined ? 1 : num(b.unitMultiplier, {min: 0.0001, max: 100000}),
          salePrice: b.salePrice === undefined ? null : num(b.salePrice), name: null};});
      if (new Set(bc.map(b => b.barcode)).size !== bc.length) return {ok: false, reason: 'Το ίδιο barcode δόθηκε δύο φορές.'};
      const o = await cardOptions(grant, ctx, storeId);
      if (o.failure) return o.failure;
      const vat = o.vatDepartments.find(v => v.vatDepartmentId === args.vatDepartmentId);
      if (!vat) return {ok: false, reason: 'Άγνωστο Τμήμα ΦΠΑ· διάλεξε από mws_product_card_options.', vatDepartments: o.vatDepartments};
      const category = args.categoryId ? o.categories.find(c => c.categoryId === args.categoryId) : null;
      if (args.categoryId && !category) return {ok: false, reason: 'Άγνωστη κατηγορία.'};
      const sub = args.subcategoryId ? o.subcategories.find(c => c.subcategoryId === args.subcategoryId && c.categoryId === args.categoryId) : null;
      if (args.subcategoryId && !sub) return {ok: false, reason: 'Η υποκατηγορία δεν ανήκει στην κατηγορία.'};
      const brand = args.productCompanyId ? o.brands.find(b => b.productCompanyId === args.productCompanyId) : null;
      if (args.productCompanyId && !brand) return {ok: false, reason: 'Άγνωστη εταιρεία προϊόντος.'};
      const supplier = args.supplierId ? o.suppliers.find(s => s.supplierId === args.supplierId) : null;
      if (args.supplierId && !supplier) return {ok: false, reason: 'Άγνωστος προμηθευτής.'};
      // Barcode που υπάρχει ήδη: ο native έλεγχος θα το απέρριπτε· το λέμε πριν από την επιβεβαίωση.
      const existing = [];
      for (const b of bc) {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/inventory-archive', query: {storeId, q: b.barcode, pageSize: '10'}});
        const hit = (r.ok && Array.isArray(r.data?.items) ? r.data.items : []).find(x => x.barcode === b.barcode);
        if (hit) existing.push({barcode: b.barcode, productId: hit.productId || hit.id, name: hit.name});
      }
      if (existing.length) return {ok: false, reason: 'Υπάρχει ήδη είδος με αυτό το barcode· χρησιμοποίησέ το αντί για νέο.', existing};
      const card = {storeId, name, sku: str(args.sku, {max: 80}) || '', description: '', categoryId: category?.categoryId ?? null, subcategoryId: sub?.subcategoryId ?? null,
        productCompanyId: brand?.productCompanyId ?? null, unit, costPrice, salePrice, vatRate: vat.vatRate, vatVerified: true, vatDepartmentId: vat.vatDepartmentId,
        staffPrice: null, deliveryPrice: null, minOrderQuantity: null, capacity: null, openingStock: 0,
        active: salePrice > 0, trackStock: true, allowDiscount: true, allowPosPriceChange: false, freeSalePrice: false, negativeStockWarning: true, isSet: false, isRecipe: false,
        discountA: 0, discountB: 0, discountC: 0, barcodes: bc,
        supplierCodes: supplier ? [{supplierId: supplier.supplierId, supplierCode: str(args.supplierCode, {max: 120}) || ''}] : []};
      const c = ctx.confirmations.create(grant, {action: 'NEW_PRODUCT', storeId, payload: card});
      return {ok: true, action: 'Δημιουργία νέας καρτέλας είδους', storeId, name, sku: card.sku || 'αυτόματος', unit: UNIT_LABEL[unit],
        vat: `${vat.description} (${vat.vatRate}%)`, salePrice: n2(salePrice), costPrice: n2(costPrice), category: category?.name ?? null, subcategory: sub?.name ?? null,
        brand: brand?.name ?? null, supplier: supplier ? {name: supplier.name, code: card.supplierCodes[0].supplierCode || null} : null,
        barcodes: bc.map(b => ({barcode: b.barcode, unitMultiplier: b.unitMultiplier})), active: card.active,
        note: card.active ? 'Ενεργό για πώληση με αυτή τη λιανική.' : 'Μένει ανενεργό μέχρι να οριστεί λιανική τιμή.', openingStock: 0, ...c};
    }},
  {name: 'mws_prepare_merge_products', title: 'Προετοιμασία συγχώνευσης ειδών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) συγχώνευση 2–4 ειδών του καταστήματος σε ένα (targetId = αυτό που κρατάς). Τα υπόλοιπα απενεργοποιούνται, το απόθεμα, τα barcode, οι κωδικοί και οι αντιστοιχίσεις προμηθευτών μεταφέρονται· το ιστορικό μένει. Ο native έλεγχος δείχνει εμπόδια (διαφορετική μονάδα/ΦΠΑ, ανοιχτή απογραφή, άλλα καταστήματα κ.λπ.). Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'productIds', 'targetId', 'reason'], properties: {
      storeId: {type: 'string'}, productIds: {type: 'array', minItems: 2, maxItems: 4, items: {type: 'string'}, description: 'Όλα τα είδη, μαζί με αυτό που κρατάς'},
      targetId: {type: 'string', description: 'Το είδος που μένει'}, reason: {type: 'string', minLength: 3, maxLength: 300}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'productIds', 'targetId', 'reason']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), targetId = str(args.targetId, {pattern: ID, required: true});
      const reason = str(args.reason, {min: 3, max: 300, required: true});
      if (!Array.isArray(args.productIds) || args.productIds.length < 2 || args.productIds.length > 4) fail('MWS_INVALID_ARGUMENTS', 422);
      const productIds = args.productIds.map(x => str(x, {pattern: ID, required: true}));
      if (new Set(productIds).size !== productIds.length || !productIds.includes(targetId)) return {ok: false, reason: 'Δώσε 2–4 διαφορετικά είδη, μαζί με αυτό που κρατάς.'};
      const selection = {storeId, productIds, targetId};
      const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/owner-products/merge/preview', body: selection});
      if (!r.ok) return failure(r);
      const d = r.data || {}, rows = Array.isArray(d.rows) ? d.rows : [];
      const view = rows.map(x => ({productId: x.id, name: x.name, sku: x.sku ?? null, keep: x.id === targetId, currentStock: n2(x.currentStock), salePrice: n2(x.salePrice),
        unit: UNIT_LABEL[x.unit] || x.unit, vatRate: Number(x.vatRate)}));
      const blockers = Array.isArray(d.blockers) ? d.blockers : [];
      if (blockers.length) return {ok: false, reason: 'Η συγχώνευση δεν επιτρέπεται ακόμα.', blockers, blockerDetails: d.blockerDetails ?? null, products: view};
      const c = ctx.confirmations.create(grant, {action: 'MERGE_PRODUCTS', storeId, payload: {...selection, previewHash: d.previewHash, reason}});
      return {ok: true, action: 'Συγχώνευση ειδών', storeId, keep: view.find(x => x.keep), merged: view.filter(x => !x.keep), combinedStock: n2(d.combinedStock),
        barcodes: (d.barcodes || []).map(b => b.barcode), reason,
        effect: 'Τα συγχωνευόμενα απενεργοποιούνται· απόθεμα, barcode, κωδικοί και αντιστοιχίσεις προμηθευτών περνούν στο είδος που μένει. Το ιστορικό πωλήσεων/αγορών δεν αλλάζει.', ...c};
    }},
];

export const productConfirm = {
  async NEW_PRODUCT(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/owner-products/new-card', body: {...item.payload, requestId: requestUuid(item.idempotencyKey)}});
    if (!r.ok) return failure(r);
    const noBarcode = !(item.payload.barcodes || []).length;
    return {ok: true, created: 'NEW_PRODUCT', productId: r.data?.id ?? null, sku: r.data?.sku ?? null, ...(r.data?.idempotent ? {replay: true} : {}),
      ...(noBarcode ? {missingBarcode: true, notice: 'Το είδος δημιουργήθηκε ΧΩΡΙΣ barcode. Ετοίμασε ειδοποίηση προς τον ιδιοκτήτη του καταστήματος (mws_prepare_report_email) με τα είδη χωρίς barcode, ώστε να τα συμπληρώσει (ή πρόσθεσέ το με mws_prepare_product_card όταν είναι γνωστό).'} : {}),
      next: 'Χρησιμοποίησε το productId στη γραμμή του τιμολογίου (πρόχειρο ή διόρθωση).'};
  },
  async MERGE_PRODUCTS(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/owner-products/merge/confirm',
      body: {...item.payload, requestId: requestUuid(item.idempotencyKey), confirm: true}});
    if (!r.ok) return failure(r);
    return {ok: true, done: 'MERGE_PRODUCTS', targetId: r.data?.targetId ?? item.payload.targetId, merged: r.data?.merged ?? null,
      combinedStock: r.data?.combinedStock == null ? null : n2(r.data.combinedStock), ...(r.data?.idempotent ? {replay: true} : {})};
  },
};

// Λίστα ιδιοκτήτη §5 (21/12/2026): μαζική δημιουργία έως 50 ειδών με τους ίδιους ελέγχους του mws_prepare_new_product
// (Τμήμα ΦΠΑ, κατηγορία, barcode που υπάρχει ήδη) και την ίδια native δημιουργία, ένα-ένα με σταθερό requestId.
const newProductTool = productTools.find(t => t.name === 'mws_prepare_new_product');
const singleFields = ['name', 'sku', 'vatDepartmentId', 'unit', 'salePrice', 'costPrice', 'categoryId', 'subcategoryId', 'productCompanyId', 'barcodes', 'supplierId', 'supplierCode'];
productTools.push({name: 'mws_prepare_new_products', title: 'Προετοιμασία μαζικής δημιουργίας ειδών', readOnly: true,
  description: 'Ετοιμάζει (ΔΕΝ δημιουργεί) έως 50 νέες καρτέλες ειδών μαζί (π.χ. όλες οι νέες γραμμές ενός τιμολογίου). Κάθε είδος με τα ίδια πεδία και ελέγχους του mws_prepare_new_product. Όσα απορρίπτονται (π.χ. barcode που υπάρχει) αναφέρονται χωριστά. Τα είδη χωρίς barcode επισημαίνονται για ειδοποίηση του καταστήματος. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
  inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'products'], properties: {storeId: {type: 'string'},
    products: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'object', additionalProperties: false, required: ['name', 'vatDepartmentId', 'salePrice'],
      properties: Object.fromEntries(Object.entries(newProductTool.inputSchema.properties).filter(([k]) => k !== 'storeId'))}}}},
  async run(grant, args, ctx) {
    only(args, ['storeId', 'products']);
    const storeId = str(args.storeId, {pattern: ID, required: true});
    if (!Array.isArray(args.products) || !args.products.length || args.products.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
    const allCodes = args.products.flatMap(p => Array.isArray(p?.barcodes) ? p.barcodes.map(b => b?.barcode) : []);
    if (new Set(allCodes).size !== allCodes.length) return {ok: false, reason: 'Το ίδιο barcode δόθηκε σε δύο είδη της λίστας.'};
    const ready = [], refused = [];
    for (const [index, product] of args.products.entries()) {
      only(product, singleFields);
      let captured = null;
      const probe = {...ctx, confirmations: {create: (g, item) => {captured = item; return {};}}};
      const r = await newProductTool.run(grant, {storeId, ...product}, probe);
      if (!r.ok || !captured) refused.push({index, name: product.name, reason: r.reason || 'Απορρίφθηκε.', ...(r.existing ? {existing: r.existing} : {})});
      else ready.push({index, card: captured.payload, preview: {name: r.name, salePrice: r.salePrice, costPrice: r.costPrice, vat: r.vat, category: r.category,
        barcodes: r.barcodes, active: r.active, ...(r.barcodes.length ? {} : {missingBarcode: true})}});
    }
    if (!ready.length) return {ok: false, reason: 'Κανένα είδος δεν μπορεί να δημιουργηθεί.', refused};
    const c = ctx.confirmations.create(grant, {action: 'NEW_PRODUCTS', storeId, payload: {cards: ready.map(r => r.card)}});
    const missing = ready.filter(r => r.preview.missingBarcode).map(r => r.preview.name);
    return {ok: true, action: `Δημιουργία ${ready.length} νέων ειδών`, storeId, products: ready.map(r => r.preview), refused,
      ...(missing.length ? {withoutBarcode: missing, notice: 'Μετά τη δημιουργία, στείλε ειδοποίηση στον ιδιοκτήτη του καταστήματος με τα είδη χωρίς barcode (mws_prepare_report_email).'} : {}),
      effect: 'Νέες καρτέλες με απόθεμα 0· όσα έχουν λιανική > 0 είναι ενεργά για πώληση.', ...c};
  }});
productConfirm.NEW_PRODUCTS = async function (grant, ctx, item) {
  const results = [];
  for (const [index, card] of item.payload.cards.entries()) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/owner-products/new-card', body: {...card, requestId: requestUuid(`${item.idempotencyKey}:${index}`)}});
    results.push(r.ok ? {name: card.name, ok: true, productId: r.data?.id ?? null, sku: r.data?.sku ?? null, ...(card.barcodes.length ? {} : {missingBarcode: true})}
      : {name: card.name, ok: false, why: r.message || 'Απορρίφθηκε.'});
  }
  const missing = results.filter(r => r.ok && r.missingBarcode).map(r => r.name);
  return {ok: results.every(r => r.ok), done: 'NEW_PRODUCTS', created: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results,
    ...(missing.length ? {withoutBarcode: missing, notice: 'Ετοίμασε ειδοποίηση στον ιδιοκτήτη του καταστήματος με αυτά τα είδη χωρίς barcode (mws_prepare_report_email).'} : {})};
};
