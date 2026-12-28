import {fail} from './errors.js';

// Εντολή ιδιοκτήτη 28/12/2026: μαζική δημιουργία κατηγοριών/υποκατηγοριών και μετακίνηση καρτών, μόνο Super Admin.
const ID = /^[A-Za-z0-9_-]{1,180}$/, PATH = '/api/owner-products/category-layout';
const call = async (grant, ctx, storeId, body) => ctx.native(grant, {method: 'POST', path: PATH, body, timeout: 90_000, authorization: await ctx.platform.scoped(grant, storeId)});

// Μία γραμμή ανά υποκατηγορία: «ΚΑΤΗΓΟΡΙΑ > ΥΠΟΚΑΤΗΓΟΡΙΑ: id,id,…». Χωρίς ids δημιουργείται μόνο η υποκατηγορία.
export function parseCategoryLayout(content) {
  if (typeof content !== 'string' || !content.trim() || content.length > 60_000) fail('MWS_INVALID_ARGUMENTS', 422);
  return content.split(/\r?\n/).filter(l => l.trim()).map(line => {
    const m = line.match(/^([^>:]{1,160})>([^>:]{1,180}):(.*)$/);
    if (!m || !m[1].trim() || !m[2].trim()) fail('MWS_INVALID_ARGUMENTS', 422);
    const productIds = m[3].split(',').map(s => s.trim()).filter(Boolean);
    if (productIds.some(id => !ID.test(id))) fail('MWS_INVALID_ARGUMENTS', 422);
    return {category: m[1].trim(), subcategory: m[2].trim(), productIds};
  });
}

export const categoryLayoutTools = [
  {name: 'mws_prepare_category_layout', title: 'Προετοιμασία μαζικής διάταξης κατηγοριών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) μαζική δημιουργία κατηγοριών/υποκατηγοριών και μετακίνηση έως 2.000 ειδών σε αυτές. content: μία γραμμή ανά υποκατηγορία, «ΚΑΤΗΓΟΡΙΑ > ΥΠΟΚΑΤΗΓΟΡΙΑ: productId,productId» (χωρίς ids = μόνο δημιουργία). Υπάρχουσες με το ίδιο όνομα χρησιμοποιούνται ξανά. Αλλάζει μόνο κατηγορία/υποκατηγορία· όχι τιμές, ΦΠΑ, απόθεμα, barcode. Μόνο Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'content'], properties: {storeId: {type: 'string'}, content: {type: 'string', maxLength: 60000}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => !['storeId', 'content'].includes(k)) || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, reason: 'Γίνεται μόνο από Super Admin.'};
      const {storeId} = args, groups = parseCategoryLayout(args.content);
      const r = await call(grant, ctx, storeId, {storeId, groups, preview: true});
      if (!r.ok) return {ok: false, reason: r.message || 'Δεν ετοιμάστηκε η διάταξη.'};
      const {ok, preview, missing, companionCategories, ...rest} = r.data;
      if (companionCategories.length) return {ok: false, reason: `Υπάρχει αυτόματο συνοδευτικό στην κατηγορία ${companionCategories.join(', ')}. Μετέφερε πρώτα τον κανόνα.`, ...rest};
      const c = ctx.confirmations.create(grant, {action: 'CATEGORY_LAYOUT', storeId, payload: {storeId, groups}});
      return {ok: true, action: 'Μαζική διάταξη κατηγοριών', storeId, ...rest, missingCount: missing.length, missing: missing.slice(0, 20),
        effect: 'Αλλάζει μόνο κατηγορία/υποκατηγορία, σε μία κίνηση: ή όλα ή τίποτα. Η κάρτα είναι κοινή για την εταιρεία, άρα αλλάζει και όπου αλλού υπάρχει το είδος.', ...c};
    }},
];
export const categoryLayoutConfirm = {
  async CATEGORY_LAYOUT(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {...item.payload, preview: false});
    if (!r.ok) return {ok: false, reason: r.message || 'Δεν έγινε καμία αλλαγή.'};
    const {moves, missing, newSubcategories, ...rest} = r.data;
    return {...rest, done: 'CATEGORY_LAYOUT', newSubcategories: newSubcategories.length, missingCount: missing.length};
  },
};
