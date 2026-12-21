import {fail} from './errors.js';

// Λίστα ιδιοκτήτη §5 (21/12/2026): αλλαγή λιανικής τιμής, ΦΠΑ και ενεργό/ανενεργό σε υπάρχοντα είδη, έως 50 μαζί.
// Διαβάζει την τρέχουσα καρτέλα από GET /api/owner-products/catalog?productId=… και γράφει με το native
// PATCH /api/owner-products/:productId/prices (ιστορικό τιμών όπως στην οθόνη). Η PATCH αγγίζει ΜΟΝΟ τα
// καταστήματα που στέλνονται. Πριν από την εγγραφή ξαναδιαβάζει: αν η καρτέλα άλλαξε από την προεπισκόπηση, σταματά.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const money = v => Math.round(Number(v) * 100) / 100;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
async function readCard(grant, ctx, storeId, productId) {
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/catalog', query: {productId}});
  const row = r.ok && Array.isArray(r.data) ? r.data.find(p => p.id === productId) : null;
  if (!row) return null;
  const stores = (Array.isArray(row.stores) ? row.stores : []).map(s => ({storeId: s.storeId, storeName: s.storeName, salePrice: s.salePrice == null ? null : money(s.salePrice), active: s.active !== false}));
  return {id: row.id, name: row.name, sku: row.sku ?? null, basePrice: money(row.salePrice || 0), vatRate: Number(row.vatRate ?? 0), vatVerified: Boolean(row.vatVerified), stores};
}
const fingerprint = card => JSON.stringify([card.basePrice, card.vatRate, card.stores.map(s => [s.storeId, s.salePrice, s.active]).sort()]);

export const productUpdateTools = [
  {name: 'mws_prepare_product_update', title: 'Προετοιμασία αλλαγής τιμής/ΦΠΑ/κατάστασης ειδών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) αλλαγές σε έως 50 υπάρχοντα είδη: λιανική τιμή, ΦΠΑ %, ενεργό/ανενεργό. scope=STORE αλλάζει μόνο το κατάστημα storeId· scope=ALL_STORES αλλάζει τη βασική τιμή και την τιμή/κατάσταση σε όλα τα καταστήματα όπου υπάρχει το είδος. Το ΦΠΑ είναι πάντα για όλη την εταιρεία. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'items'], properties: {storeId: {type: 'string'},
      scope: {type: 'string', enum: ['STORE', 'ALL_STORES'], default: 'STORE'},
      items: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'object', additionalProperties: false, required: ['productId'], properties: {
        productId: {type: 'string', description: 'Από το mws_find_products'}, salePrice: {type: 'number', minimum: 0, description: 'Λιανική με ΦΠΑ'},
        vatRate: {type: 'number', enum: [0, 4, 6, 9, 13, 17, 24]}, active: {type: 'boolean'}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'scope', 'items']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Αλλαγές τιμών μέσω Claude γίνονται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, scope = args.scope ?? 'STORE';
      if (!['STORE', 'ALL_STORES'].includes(scope)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.items) || !args.items.length || args.items.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const items = args.items.map(i => {only(i, ['productId', 'salePrice', 'vatRate', 'active']);
        if (typeof i.productId !== 'string' || !ID.test(i.productId)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.salePrice !== undefined && !(typeof i.salePrice === 'number' && Number.isFinite(i.salePrice) && i.salePrice >= 0 && i.salePrice <= 100000)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.vatRate !== undefined && ![0, 4, 6, 9, 13, 17, 24].includes(i.vatRate)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.active !== undefined && typeof i.active !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.salePrice === undefined && i.vatRate === undefined && i.active === undefined) fail('MWS_INVALID_ARGUMENTS', 422);
        return i;});
      if (new Set(items.map(i => i.productId)).size !== items.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = [], plans = [];
      for (const item of items) {
        const card = await readCard(grant, ctx, storeId, item.productId);
        if (!card) {rows.push({productId: item.productId, ok: false, why: 'Δεν βρέθηκε.'}); continue;}
        const here = card.stores.find(s => s.storeId === storeId);
        if (scope === 'STORE' && !here) {rows.push({productId: item.productId, name: card.name, ok: false, why: 'Το είδος δεν υπάρχει σε αυτό το κατάστημα.'}); continue;}
        const price = item.salePrice === undefined ? undefined : money(item.salePrice);
        const targets = scope === 'STORE' ? [here] : card.stores;
        const stores = targets.map(s => ({storeId: s.storeId, active: item.active ?? s.active, salePrice: price ?? s.salePrice}));
        const basePrice = scope === 'ALL_STORES' && price !== undefined ? price : card.basePrice;
        const body = {basePrice, ...(item.vatRate !== undefined ? {vatRate: item.vatRate, vatVerified: true} : {}), stores};
        rows.push({productId: card.id, name: card.name, sku: card.sku, ok: true,
          before: {salePrice: scope === 'STORE' ? here.salePrice ?? card.basePrice : card.basePrice, vatRate: card.vatRate, active: scope === 'STORE' ? here.active : undefined},
          after: {salePrice: price ?? (scope === 'STORE' ? here.salePrice ?? card.basePrice : card.basePrice), vatRate: item.vatRate ?? card.vatRate, ...(item.active !== undefined ? {active: item.active} : {})},
          stores: stores.length, ...(item.vatRate !== undefined && item.vatRate !== card.vatRate ? {note: 'Το ΦΠΑ αλλάζει σε όλα τα καταστήματα.'} : {})});
        plans.push({productId: card.id, fingerprint: fingerprint(card), body});
      }
      if (!plans.length) return {ok: false, reason: 'Κανένα είδος δεν μπορεί να αλλάξει.', rows};
      const c = ctx.confirmations.create(grant, {action: 'PRODUCT_UPDATE', storeId, payload: {storeId, scope, plans}});
      return {ok: true, action: scope === 'STORE' ? 'Αλλαγή ειδών σε αυτό το κατάστημα' : 'Αλλαγή ειδών σε όλα τα καταστήματα', storeId, scope,
        count: plans.length, changes: rows.filter(r => r.ok), notAllowed: rows.filter(r => !r.ok),
        effect: 'Γράφεται ιστορικό τιμών όπως στην οθόνη. Απόθεμα, barcode και κωδικοί δεν αλλάζουν.', ...c};
    }},
];

export const productUpdateConfirm = {
  async PRODUCT_UPDATE(grant, ctx, item) {
    const {storeId, plans} = item.payload, results = [];
    for (const plan of plans) {
      const card = await readCard(grant, ctx, storeId, plan.productId);
      if (!card) {results.push({productId: plan.productId, ok: false, why: 'Δεν βρέθηκε.'}); continue;}
      const now = fingerprint(card);
      if (now !== plan.fingerprint) {
        // Επανάληψη μετά από επιτυχία: η καρτέλα έχει ήδη τις νέες τιμές.
        const applied = plan.body.stores.every(s => {const c = card.stores.find(x => x.storeId === s.storeId); return c && c.active === s.active && c.salePrice === s.salePrice;})
          && card.basePrice === plan.body.basePrice && (plan.body.vatRate === undefined || card.vatRate === plan.body.vatRate);
        results.push(applied ? {productId: plan.productId, ok: true, already: true} : {productId: plan.productId, ok: false, why: 'Η καρτέλα άλλαξε μετά την προεπισκόπηση· ξαναετοίμασε την αλλαγή.'});
        continue;
      }
      const r = await storeCall(grant, ctx, storeId, {method: 'PATCH', path: `/api/owner-products/${encodeURIComponent(plan.productId)}/prices`, body: plan.body});
      results.push(r.ok ? {productId: plan.productId, ok: true} : {productId: plan.productId, ok: false, why: r.status === 403 ? 'Χωρίς δικαίωμα.' : (r.message || 'Απορρίφθηκε.')});
    }
    return {ok: results.every(r => r.ok), done: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results};
  },
};
