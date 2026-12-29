import {fail} from './errors.js';

// Εντολή ιδιοκτήτη 26/12/2026: σε όλες τις κάρτες να μπαίνει αυτόματα η ΠΑΡΟΧΗ. Ρύθμιση ανά κατηγορία και κατάστημα.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const PATH = '/api/owner-products/category-companion';
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
export const companionTools = [
  {name: 'mws_prepare_category_companion', title: 'Προετοιμασία αυτόματου συνοδευτικού κατηγορίας', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) τον κανόνα «κάθε είδος αυτής της κατηγορίας φέρνει μόνο του στο ταμείο και ένα συνοδευτικό είδος» (π.χ. ΚΑΡΤΕΣ → ΠΑΡΟΧΗ 0,50 €), για ένα κατάστημα. Ισχύει και για κάθε νέα κάρτα της κατηγορίας. relatedProductId null = κατάργηση του κανόνα. categoryId από mws_product_card_options, relatedProductId από mws_find_products. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'categoryId', 'relatedProductId'], properties: {
      storeId: {type: 'string'}, categoryId: {type: 'string'}, relatedProductId: {type: ['string', 'null']},
      quantity: {type: 'number', exclusiveMinimum: 0, maximum: 100, default: 1, description: 'Τεμάχια συνοδευτικού ανά είδος'}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'categoryId', 'relatedProductId', 'quantity'].includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
      const {storeId, categoryId, relatedProductId, quantity = 1} = args;
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if ([storeId, categoryId].some(v => typeof v !== 'string' || !ID.test(v)) || (relatedProductId !== null && (typeof relatedProductId !== 'string' || !ID.test(relatedProductId)))
        || typeof quantity !== 'number' || !(quantity > 0 && quantity <= 100)) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: PATH, query: {storeId, categoryId}});
      if (!r.ok) return {ok: false, reason: r.message || 'Δεν βρέθηκε η κατηγορία.'};
      let companion = null;
      if (relatedProductId) {
        const c = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/catalog', query: {productId: relatedProductId}});
        const row = c.ok && Array.isArray(c.data) ? c.data.find(p => p.id === relatedProductId) : null;
        const here = row?.stores?.find(s => s.storeId === storeId);
        if (!row || !here || here.active === false) return {ok: false, reason: 'Το συνοδευτικό δεν είναι ενεργό σε αυτό το κατάστημα.'};
        companion = {productId: row.id, name: row.name, salePrice: Number(here.salePrice ?? row.salePrice ?? 0), quantity};
      }
      const products = r.data.products || [];
      return {ok: true, action: companion ? 'Αυτόματο συνοδευτικό κατηγορίας' : 'Κατάργηση αυτόματου συνοδευτικού', storeId, category: r.data.category, current: r.data.current, companion,
        count: products.length, products: products.map(p => ({name: p.name, salePrice: p.salePrice})),
        effect: companion ? 'Σε κάθε πώληση είδους της κατηγορίας προστίθεται αυτόματα το συνοδευτικό ως ξεχωριστή γραμμή, με τη δική του τιμή και ΦΠΑ. Τιμές, απόθεμα και παλιές πωλήσεις δεν αλλάζουν. Ισχύει στο ταμείο μόλις ανανεωθεί ο κατάλογός του.' : 'Τα είδη της κατηγορίας πωλούνται ξανά χωρίς αυτόματο συνοδευτικό.',
        ...ctx.confirmations.create(grant, {action: 'CATEGORY_COMPANION', storeId, payload: {body: {storeId, categoryId, relatedProductId, quantity, confirmed: true}}})};
    }},
];
export const companionConfirm = {
  async CATEGORY_COMPANION(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'PUT', path: PATH, body: item.payload.body});
    return r.ok ? {ok: true, done: 'CATEGORY_COMPANION', category: r.data?.category?.name ?? null, products: r.data?.products ?? null, cleaned: r.data?.cleaned ?? 0} : {ok: false, reason: r.message || 'Απορρίφθηκε.'};
  },
};
