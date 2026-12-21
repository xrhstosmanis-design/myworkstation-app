import {fail} from './errors.js';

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

export const mappingTools = [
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
      const rows = mappings.map(m => {
        const before = current.get(`${m.supplierId}|${m.supplierItemCode}`), product = names.get(m.productId);
        const why = !product ? 'Δεν βρέθηκε το είδος.' : !product.active ? 'Το είδος είναι ανενεργό.' : null;
        const same = before && before.productId === m.productId && (m.unitsPerPackage === undefined || Number(before.unitsPerPackage) === m.unitsPerPackage);
        return {...m, product: product?.name ?? null, sku: product?.sku ?? null, eligible: !why && !same,
          change: !before ? 'Νέα αντιστοίχιση' : before.productId === m.productId ? (same ? 'Ήδη έτσι' : 'Αλλαγή τεμαχίων ανά μονάδα') : 'Αλλαγή είδους',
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
  async SET_SUPPLIER_MAPPINGS(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/commerce/supplier-item-mappings/set', body: item.payload});
    if (!r.ok) return {ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα.' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})};
    return {ok: r.data?.ok !== false, done: r.data?.done ?? 0, unchanged: r.data?.unchanged ?? 0, refused: r.data?.refused ?? 0,
      results: (r.data?.results || []).map(x => ({supplierCode: x.supplierItemCode, productId: x.productId, ok: x.ok, ...(x.ok ? {} : {why: REFUSAL[x.reason] || x.reason})}))};
  },
};
