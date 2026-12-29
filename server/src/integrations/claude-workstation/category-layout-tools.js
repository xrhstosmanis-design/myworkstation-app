import {fail} from './errors.js';

// Εντολή ιδιοκτήτη 28/12/2026: μαζική δημιουργία κατηγοριών/υποκατηγοριών και μετακίνηση καρτών, μόνο Super Admin.
const ID = /^[A-Za-z0-9_-]{1,180}$/, PATH = '/api/owner-products/category-layout';
const HIDE_PATH = '/api/owner-products/category-hide-empty';
const DELETE_PATH = '/api/owner-products/category-delete-hidden';
const call = async (grant, ctx, storeId, body, path = PATH) => ctx.native(grant, {method: 'POST', path, body, timeout: 90_000, authorization: await ctx.platform.scoped(grant, storeId)});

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
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) μαζική δημιουργία κατηγοριών/υποκατηγοριών και μετακίνηση έως 2.000 ειδών σε αυτές. content: μία γραμμή ανά υποκατηγορία, «ΚΑΤΗΓΟΡΙΑ > ΥΠΟΚΑΤΗΓΟΡΙΑ: productId,productId» (χωρίς ids = μόνο δημιουργία). Αντί για ολόκληρο productId δέχεται τα πρώτα 7–16 ψηφία του, αν ταιριάζουν σε ένα μόνο είδος. Υπάρχουσες με το ίδιο όνομα χρησιμοποιούνται ξανά. Αλλάζει μόνο κατηγορία/υποκατηγορία· όχι τιμές, ΦΠΑ, απόθεμα, barcode. Μόνο Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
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
  {name: 'mws_prepare_hide_empty_categories', title: 'Προετοιμασία απόκρυψης άδειων κατηγοριών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) απόκρυψη των κατηγοριών και υποκατηγοριών που δεν έχουν κανένα ενεργό είδος σε κανένα κατάστημα της εταιρείας, π.χ. παλιές που έμειναν μετά τη μαζική διάταξη. Δεν διαγράφει τίποτα. Δείξε όλη τη λίστα πριν από το ναι. Μόνο Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, reason: 'Γίνεται μόνο από Super Admin.'};
      const {storeId} = args, r = await call(grant, ctx, storeId, {storeId, preview: true}, HIDE_PATH);
      if (!r.ok) return {ok: false, reason: r.message || 'Δεν ετοιμάστηκε η απόκρυψη.'};
      const {categories, subcategories, remainingCategories, ids} = r.data;
      if (!ids.length) return {ok: false, reason: 'Δεν υπάρχουν άδειες κατηγορίες.'};
      const c = ctx.confirmations.create(grant, {action: 'CATEGORY_HIDE_EMPTY', storeId, payload: {storeId, ids}});
      return {ok: true, action: 'Απόκρυψη άδειων κατηγοριών', storeId, categories, subcategories, remainingCategories,
        effect: 'Κρύβονται μόνο όσες είναι ακόμα άδειες τη στιγμή της εκτέλεσης. Δεν διαγράφεται τίποτα και κανένα είδος δεν αλλάζει. Αφορά όλη την εταιρεία.', ...c};
    }},
  {name: 'mws_prepare_delete_hidden_categories', title: 'Προετοιμασία οριστικής διαγραφής κρυμμένων κατηγοριών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) ΟΡΙΣΤΙΚΗ διαγραφή κατηγοριών και υποκατηγοριών που είναι ήδη κρυμμένες και δεν έχουν κανένα είδος, ούτε ανενεργό. Δεν αναιρείται. Όσες έχουν ακόμα παλιό είδος μένουν κρυμμένες (kept*). Για άδειες που φαίνονται ακόμα: πρώτα mws_prepare_hide_empty_categories. Δείξε όλη τη λίστα πριν από το ναι. Μόνο Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      if (!args || typeof args !== 'object' || Object.keys(args).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind !== 'SUPER_ADMIN') return {ok: false, reason: 'Γίνεται μόνο από Super Admin.'};
      const {storeId} = args, r = await call(grant, ctx, storeId, {storeId, preview: true}, DELETE_PATH);
      if (!r.ok) return {ok: false, reason: r.message || 'Δεν ετοιμάστηκε η διαγραφή.'};
      const {categories, subcategories, keptCategories, keptSubcategories, ids} = r.data;
      if (!ids.length) return {ok: false, reason: 'Δεν υπάρχουν κρυμμένες κατηγορίες που να μπορούν να διαγραφούν.', keptCategories, keptSubcategories};
      const c = ctx.confirmations.create(grant, {action: 'CATEGORY_DELETE_HIDDEN', storeId, payload: {storeId, ids}});
      return {ok: true, action: 'Οριστική διαγραφή κρυμμένων κατηγοριών', storeId, categoryCount: categories.length, subcategoryCount: subcategories.length, categories, subcategories, keptCategories, keptSubcategories,
        effect: 'ΟΡΙΣΤΙΚΗ διαγραφή, δεν αναιρείται. Σβήνονται μόνο όσες είναι ακόμα κρυμμένες και χωρίς κανένα είδος τη στιγμή της εκτέλεσης. Κανένα είδος δεν αλλάζει. Αφορά όλη την εταιρεία.', ...c};
    }},
];
export const categoryLayoutConfirm = {
  async CATEGORY_DELETE_HIDDEN(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {...item.payload, preview: false}, DELETE_PATH);
    if (!r.ok) return {ok: false, reason: r.message || 'Δεν διαγράφηκε τίποτα.'};
    return {ok: true, done: 'CATEGORY_DELETE_HIDDEN', categories: r.data.categories.length, subcategories: r.data.subcategories.length, keptCategories: r.data.keptCategories.length, keptSubcategories: r.data.keptSubcategories.length};
  },
  async CATEGORY_HIDE_EMPTY(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {...item.payload, preview: false}, HIDE_PATH);
    if (!r.ok) return {ok: false, reason: r.message || 'Δεν έγινε καμία αλλαγή.'};
    return {ok: true, done: 'CATEGORY_HIDE_EMPTY', categories: r.data.categories.length, subcategories: r.data.subcategories.length, remainingCategories: r.data.remainingCategories};
  },
  async CATEGORY_LAYOUT(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {...item.payload, preview: false});
    if (!r.ok) return {ok: false, reason: r.message || 'Δεν έγινε καμία αλλαγή.'};
    const {moves, missing, newSubcategories, ...rest} = r.data;
    return {...rest, done: 'CATEGORY_LAYOUT', newSubcategories: newSubcategories.length, missingCount: missing.length};
  },
};
