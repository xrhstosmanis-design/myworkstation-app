import {fail} from './errors.js';

// 24/12/2026: κουμπί κατηγορίας POS με υποκατηγορίες (π.χ. ΕΙΣΙΤΗΡΙΑ → ΟΛΟΚΛΗΡΑ / ΜΕΙΩΜΕΝΑ),
// ίδια μορφή με τη «Ρύθμιση πλήκτρων» του POS (StorePosButtonEditor). Αποθήκευση μόνο με
// mws_confirm και μόνο αν η διάταξη δεν άλλαξε στο μεταξύ (expectedVersion).
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const CHILD_SEP = '::MWSCHILD::';
export const MAX_CHILDREN = 12, MAX_CHILD_PRODUCTS = 40, MAX_CATEGORIES = 20;
const DEFAULT_COLOR = '#168ca0';

const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const label = v => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > 40) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim().replace(/\s+/g, ' ');
};
const norm = v => String(v || '').split(CHILD_SEP)[0].split('::MWSMETA::')[0].trim().toLocaleUpperCase('el-GR');
const packChildren = (name, children) => `${name}${CHILD_SEP}${encodeURIComponent(JSON.stringify(children))}`;
const isEmptySlot = b => !b || b.emptySlot === true || (norm(b.label) === 'ΚΕΝΟ' && !(b.productCodes || []).length && !(Array.isArray(b.children) && b.children.length));

async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
async function readPos(grant, ctx, storeId) {
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/store-pos/stores/${encodeURIComponent(storeId)}`, maxBytes: 24 * 1024 * 1024, timeout: 60_000});
  if (!r.ok) return {error: r.status === 403 ? 'Δεν έχεις δικαίωμα «Ρύθμιση πλήκτρων POS» σε αυτό το κατάστημα.' : 'Το POS του καταστήματος δεν διαβάστηκε.'};
  const layout = r.data?.layout;
  if (!layout || !Array.isArray(layout.quickKeys) || !Array.isArray(layout.categories)) return {error: 'Το κατάστημα δεν έχει δημοσιευμένη διάταξη πλήκτρων POS.'};
  return {layout, version: Number(r.data?.layoutVersion || 0), products: Array.isArray(r.data?.products) ? r.data.products : []};
}
// Ίδιο κουμπί αν υπάρχει (ίδια ονομασία)· αλλιώς πρώτη κενή θέση· αλλιώς νέα θέση στο τέλος.
export function targetSlot(categories, name, replaceLabel = null) {
  // Μετονομασία στη θέση του (π.χ. «ΚΑΡΤΕΣ» → «ΕΙΣΙΤΗΡΙΑ»), 25/12/2026.
  if (replaceLabel) {
    const at = categories.findIndex(b => norm(b?.label) === norm(replaceLabel) || norm(b?.categoryName) === norm(replaceLabel));
    return at >= 0 ? {index: at, mode: 'RENAME'} : null;
  }
  const same = categories.findIndex(b => norm(b?.label) === norm(name) || norm(b?.categoryName) === norm(name));
  if (same >= 0) return {index: same, mode: 'REPLACE'};
  const empty = categories.findIndex(isEmptySlot);
  if (empty >= 0) return {index: empty, mode: 'EMPTY_SLOT'};
  if (categories.length < MAX_CATEGORIES) return {index: categories.length, mode: 'NEW_SLOT'};
  return null;
}
export function buildButton(previous, index, used, {name, color, children}) {
  let id = previous?.id && !isEmptySlot(previous) ? previous.id : previous?.id || `category-${index + 1}`, n = 2;
  if (!previous?.id) while (used.has(id)) id = `category-${index + 1}-${n++}`;
  const tone = color || (previous && !isEmptySlot(previous) ? previous.color : null) || DEFAULT_COLOR;
  const kids = children.map((c, i) => ({id: `child-${i + 1}`, label: c.label, categoryName: c.label, productCodes: [...c.productIds], color: tone, visible: true}));
  return {id, label: name, color: tone, visible: true, productCodes: [], categoryName: packChildren(name, kids), children: kids};
}
function summarize(b) {
  if (!b || isEmptySlot(b)) return null;
  const kids = Array.isArray(b.children) ? b.children : [];
  return {label: b.label, products: (b.productCodes || []).length, children: kids.map(c => ({label: c.label, products: (c.productCodes || []).length}))};
}

export const posButtonTools = [
  {name: 'mws_prepare_pos_category_buttons', title: 'Προετοιμασία κουμπιού κατηγορίας POS με υποκατηγορίες', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) ένα κουμπί κατηγορίας στο POS ενός καταστήματος με υποκατηγορίες και τα προϊόντα τους — π.χ. «ΕΙΣΙΤΗΡΙΑ» με «ΟΛΟΚΛΗΡΑ» και «ΜΕΙΩΜΕΝΑ». Όπως η «Ρύθμιση πλήκτρων» του POS: έως 12 υποκατηγορίες, έως 40 προϊόντα η καθεμία. Αν υπάρχει ήδη κουμπί με την ίδια ονομασία αντικαθίσταται· με replaceLabel αντικαθίσταται και μετονομάζεται άλλο κουμπί στη θέση του· αλλιώς μπαίνει στην πρώτη κενή θέση. Τα productIds από mws_find_products. Μόνο Ιδιοκτήτης/Super Admin. Αποθήκευση μόνο με mws_confirm μετά από ρητό ναι· αν η διάταξη αλλάξει στο μεταξύ, η αποθήκευση απορρίπτεται.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'label', 'children'], properties: {
      storeId: {type: 'string'}, label: {type: 'string', minLength: 1, maxLength: 40, description: 'Ονομασία κουμπιού, π.χ. ΕΙΣΙΤΗΡΙΑ'},
      replaceLabel: {type: 'string', minLength: 1, maxLength: 40, description: 'Προαιρετικό: ονομασία υπάρχοντος κουμπιού που αντικαθίσταται και μετονομάζεται στη θέση του (π.χ. ΚΑΡΤΕΣ)'},
      color: {type: 'string', pattern: '^#[0-9a-fA-F]{6}$'},
      children: {type: 'array', minItems: 1, maxItems: MAX_CHILDREN, items: {type: 'object', additionalProperties: false, required: ['label', 'productIds'], properties: {
        label: {type: 'string', minLength: 1, maxLength: 40}, productIds: {type: 'array', minItems: 1, maxItems: MAX_CHILD_PRODUCTS, items: {type: 'string'}}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'label', 'replaceLabel', 'color', 'children']);
      const replaceLabel = args.replaceLabel === undefined ? null : label(args.replaceLabel);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τα πλήκτρα POS μέσω Claude αλλάζουν από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.color !== undefined && (typeof args.color !== 'string' || !COLOR.test(args.color))) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.children) || !args.children.length || args.children.length > MAX_CHILDREN) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, name = label(args.label);
      const children = args.children.map(c => {
        only(c, ['label', 'productIds']);
        if (!Array.isArray(c.productIds) || !c.productIds.length || c.productIds.length > MAX_CHILD_PRODUCTS || c.productIds.some(x => typeof x !== 'string' || !ID.test(x))) fail('MWS_INVALID_ARGUMENTS', 422);
        if (new Set(c.productIds).size !== c.productIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
        return {label: label(c.label), productIds: c.productIds};
      });
      if (new Set(children.map(c => norm(c.label))).size !== children.length) return {ok: false, reason: 'Δύο υποκατηγορίες έχουν την ίδια ονομασία.'};
      const pos = await readPos(grant, ctx, storeId);
      if (pos.error) return {ok: false, reason: pos.error};
      const byId = new Map(pos.products.map(p => [p.id, p]));
      const missing = children.flatMap(c => c.productIds.filter(id => !byId.has(id)));
      if (missing.length) return {ok: false, reason: 'Κάποια προϊόντα δεν είναι ενεργά στο POS του καταστήματος.', missingProductIds: missing};
      const slot = targetSlot(pos.layout.categories, name, replaceLabel);
      if (!slot) return {ok: false, reason: replaceLabel ? `Δεν βρέθηκε κουμπί «${replaceLabel}» στο POS.` : `Δεν υπάρχει κενή θέση κατηγορίας (έως ${MAX_CATEGORIES}).`};
      if (replaceLabel && norm(replaceLabel) !== norm(name) && pos.layout.categories.some((b, i) => i !== slot.index && norm(b?.label) === norm(name))) return {ok: false, reason: `Υπάρχει ήδη άλλο κουμπί «${name}».`};
      const previous = summarize(pos.layout.categories[slot.index]);
      const c = ctx.confirmations.create(grant, {action: 'POS_CATEGORY_BUTTONS', storeId,
        payload: {storeId, name, replaceLabel, color: args.color || null, children, expectedVersion: pos.version, slotIndex: slot.index}});
      return {ok: true, action: 'Κουμπί κατηγορίας POS με υποκατηγορίες', storeId, button: name, layoutVersion: pos.version,
        position: slot.index + 1, mode: {RENAME: `Αντικαθιστά και μετονομάζει το κουμπί «${replaceLabel}»`, REPLACE: 'Αντικαθιστά το υπάρχον κουμπί', EMPTY_SLOT: 'Σε κενή θέση', NEW_SLOT: 'Σε νέα θέση στο τέλος'}[slot.mode], replaces: previous,
        children: children.map(ch => ({label: ch.label, count: ch.productIds.length,
          products: ch.productIds.map(id => ({productId: id, name: byId.get(id).name, price: byId.get(id).salePrice ?? null}))})),
        effect: 'Αλλάζει μόνο αυτό το κουμπί κατηγορίας· τα υπόλοιπα πλήκτρα, οι τιμές και το απόθεμα δεν αγγίζονται. Εμφανίζεται στο POS μετά την ανανέωση της οθόνης.', ...c};
    }},
  {name: 'mws_prepare_pos_category_follow', title: 'Προετοιμασία κουμπιών POS που ακολουθούν τις κατηγορίες', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) ΟΛΑ τα κουμπιά κατηγοριών του POS ενός καταστήματος ώστε καθένα να ακολουθεί μία κατηγορία προϊόντων: δείχνει τις υποκατηγορίες της και κάθε νέο είδος εμφανίζεται μόνο του. categories: 1-20 ακριβή ονόματα κατηγοριών με τη σειρά που θα φαίνονται. Αντικαθιστά όλα τα τωρινά κουμπιά κατηγοριών· τα γρήγορα πλήκτρα μένουν. Μόνο Ιδιοκτήτης/Super Admin. Αποθήκευση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'categories'], properties: {
      storeId: {type: 'string'}, categories: {type: 'array', minItems: 1, maxItems: MAX_CATEGORIES, items: {type: 'string', minLength: 1, maxLength: 80}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'categories']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τα πλήκτρα POS μέσω Claude αλλάζουν από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.categories) || !args.categories.length || args.categories.length > MAX_CATEGORIES || args.categories.some(x => typeof x !== 'string' || !x.trim() || x.length > 80)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, wanted = args.categories.map(norm);
      if (new Set(wanted).size !== wanted.length) return {ok: false, reason: 'Μια κατηγορία υπάρχει δύο φορές στη λίστα.'};
      const pos = await readPos(grant, ctx, storeId);
      if (pos.error) return {ok: false, reason: pos.error};
      const groups = new Map();
      for (const p of pos.products) {
        const key = norm(p.categoryName);
        if (!key) continue;
        if (!groups.has(key)) groups.set(key, {name: String(p.categoryName), products: 0, subcategories: new Set()});
        const g = groups.get(key); g.products += 1; g.subcategories.add(String(p.subcategoryName || ''));
      }
      const unknown = args.categories.filter((_, i) => !groups.has(wanted[i]));
      if (unknown.length) return {ok: false, reason: 'Κάποιες κατηγορίες δεν έχουν ενεργά είδη στο POS του καταστήματος.', unknownCategories: unknown};
      const names = wanted.map(key => groups.get(key).name);
      const c = ctx.confirmations.create(grant, {action: 'POS_CATEGORY_FOLLOW', storeId, payload: {storeId, names, expectedVersion: pos.version}});
      return {ok: true, action: 'Κουμπιά POS ανά κατηγορία', storeId, layoutVersion: pos.version,
        before: pos.layout.categories.map(b => ({label: b?.label ?? null, products: (b?.productCodes || []).length, children: (b?.children || []).length})),
        after: wanted.map((key, i) => ({position: i + 1, label: names[i], products: groups.get(key).products, subcategories: groups.get(key).subcategories.size})),
        categoriesWithoutButton: [...groups].filter(([key]) => !wanted.includes(key)).map(([, g]) => ({name: g.name, products: g.products})),
        effect: 'Αντικαθιστά όλα τα κουμπιά κατηγοριών. Γρήγορα πλήκτρα, τιμές και απόθεμα δεν αγγίζονται. Εμφανίζεται στο POS μετά την ανανέωση της οθόνης.', ...c};
    }},
  {name: 'mws_prepare_pos_category_move', title: 'Προετοιμασία μετακίνησης κουμπιού κατηγορίας POS', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) τη μετακίνηση ενός υπάρχοντος κουμπιού κατηγορίας του POS σε άλλη θέση (1 = πρώτο, πάνω από όλα). Τα ενδιάμεσα κουμπιά μετακινούνται κατά μία θέση και κρατούν τη σειρά τους. Δεν αλλάζει περιεχόμενο κουμπιών, γρήγορα πλήκτρα, τιμές ή απόθεμα. Μόνο Ιδιοκτήτης/Super Admin. Αποθήκευση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'label', 'position'], properties: {
      storeId: {type: 'string'}, label: {type: 'string', minLength: 1, maxLength: 40, description: 'Ονομασία του κουμπιού, π.χ. ΕΙΣΙΤΗΡΙΑ'},
      position: {type: 'integer', minimum: 1, maximum: MAX_CATEGORIES, description: 'Νέα θέση, 1 = πρώτο'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'label', 'position']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τα πλήκτρα POS μέσω Claude αλλάζουν από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Number.isInteger(args.position) || args.position < 1 || args.position > MAX_CATEGORIES) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, name = label(args.label);
      const pos = await readPos(grant, ctx, storeId);
      if (pos.error) return {ok: false, reason: pos.error};
      const buttons = pos.layout.categories;
      const matches = buttons.flatMap((b, i) => !isEmptySlot(b) && norm(b?.label) === norm(name) ? [i] : []);
      if (!matches.length) return {ok: false, reason: `Δεν βρέθηκε κουμπί «${name}» στο POS.`};
      if (matches.length > 1) return {ok: false, reason: `Υπάρχουν ${matches.length} κουμπιά «${name}».`};
      if (args.position > buttons.length) return {ok: false, reason: `Το POS έχει ${buttons.length} θέσεις κατηγοριών.`};
      const from = matches[0], to = args.position - 1;
      if (from === to) return {ok: false, reason: `Το κουμπί «${name}» είναι ήδη στη θέση ${args.position}.`};
      const labels = list => list.map((b, i) => `${i + 1}. ${b?.label || 'ΚΕΝΟ'}`);
      const c = ctx.confirmations.create(grant, {action: 'POS_CATEGORY_MOVE', storeId, payload: {storeId, from, to, expectedVersion: pos.version}});
      return {ok: true, action: 'Μετακίνηση κουμπιού κατηγορίας POS', storeId, layoutVersion: pos.version, button: buttons[from].label, from: from + 1, to: to + 1,
        before: labels(buttons), after: labels(moveButton(buttons, from, to)),
        effect: 'Αλλάζει μόνο η σειρά των κουμπιών κατηγοριών. Περιεχόμενο, γρήγορα πλήκτρα, τιμές και απόθεμα δεν αγγίζονται. Εμφανίζεται στο POS μετά την ανανέωση της οθόνης.', ...c};
    }},
];

export function moveButton(categories, from, to) {
  const next = [...categories];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export function buildFollowButtons(layout, names) {
  const used = new Set(layout.quickKeys.map(b => b?.id).filter(Boolean));
  return names.map((name, index) => {
    const previous = layout.categories[index];
    let id = previous?.id && !used.has(previous.id) ? previous.id : `category-${index + 1}`, n = 2;
    while (used.has(id)) id = `category-${index + 1}-${n++}`;
    used.add(id);
    return {id, label: name, color: COLOR.test(previous?.color || '') ? previous.color : DEFAULT_COLOR, visible: true, productCodes: [], categoryName: name, children: [], groupBySubcategory: true};
  });
}

export const posButtonConfirm = {
  async POS_CATEGORY_MOVE(grant, ctx, item) {
    const {storeId, from, to, expectedVersion} = item.payload;
    const pos = await readPos(grant, ctx, storeId);
    if (pos.error) return {ok: false, reason: pos.error};
    if (pos.version !== expectedVersion) return {ok: false, reason: 'Η διάταξη πλήκτρων άλλαξε μετά την προεπισκόπηση. Ετοίμασε ξανά.'};
    const layout = {...pos.layout, categories: moveButton(pos.layout.categories, from, to)};
    delete layout.audienceSettings;
    const r = await storeCall(grant, ctx, storeId, {method: 'PUT', path: `/api/store-pos/stores/${encodeURIComponent(storeId)}/layout`, body: {layout, expectedVersion}});
    if (!r.ok) return {ok: false, status: r.status, reason: r.status === 409 ? 'Η διάταξη πλήκτρων άλλαξε στο μεταξύ. Ετοίμασε ξανά.' : 'Το MyWorkStation απέρριψε την αποθήκευση.', ...(r.message ? {nativeMessage: r.message} : {})};
    return {ok: true, created: 'POS_CATEGORY_MOVE', button: layout.categories[to].label, position: to + 1, layoutVersion: r.data?.version ?? null, note: 'Στο POS εμφανίζεται μετά την ανανέωση της οθόνης.'};
  },
  async POS_CATEGORY_FOLLOW(grant, ctx, item) {
    const {storeId, names, expectedVersion} = item.payload;
    const pos = await readPos(grant, ctx, storeId);
    if (pos.error) return {ok: false, reason: pos.error};
    if (pos.version !== expectedVersion) return {ok: false, reason: 'Η διάταξη πλήκτρων άλλαξε μετά την προεπισκόπηση. Ετοίμασε ξανά.'};
    const layout = {...pos.layout, categories: buildFollowButtons(pos.layout, names)};
    delete layout.audienceSettings;
    const r = await storeCall(grant, ctx, storeId, {method: 'PUT', path: `/api/store-pos/stores/${encodeURIComponent(storeId)}/layout`, body: {layout, expectedVersion}});
    if (!r.ok) return {ok: false, status: r.status, reason: r.status === 409 ? 'Η διάταξη πλήκτρων άλλαξε στο μεταξύ. Ετοίμασε ξανά.' : 'Το MyWorkStation απέρριψε την αποθήκευση.', ...(r.message ? {nativeMessage: r.message} : {})};
    return {ok: true, created: 'POS_CATEGORY_FOLLOW', buttons: names, layoutVersion: r.data?.version ?? null, note: 'Στο POS εμφανίζεται μετά την ανανέωση της οθόνης.'};
  },
  async POS_CATEGORY_BUTTONS(grant, ctx, item) {
    const {storeId, name, replaceLabel = null, color, children, expectedVersion, slotIndex} = item.payload;
    const pos = await readPos(grant, ctx, storeId);
    if (pos.error) return {ok: false, reason: pos.error};
    if (pos.version !== expectedVersion) return {ok: false, reason: 'Η διάταξη πλήκτρων άλλαξε μετά την προεπισκόπηση. Ετοίμασε ξανά.'};
    const slot = targetSlot(pos.layout.categories, name, replaceLabel);
    if (!slot || slot.index !== slotIndex) return {ok: false, reason: 'Η θέση του κουμπιού άλλαξε. Ετοίμασε ξανά.'};
    const layout = {...pos.layout, quickKeys: [...pos.layout.quickKeys], categories: [...pos.layout.categories]};
    delete layout.audienceSettings;
    const used = new Set([...layout.quickKeys, ...layout.categories].map(b => b?.id).filter(Boolean));
    layout.categories[slot.index] = buildButton(layout.categories[slot.index], slot.index, used, {name, color, children});
    const r = await storeCall(grant, ctx, storeId, {method: 'PUT', path: `/api/store-pos/stores/${encodeURIComponent(storeId)}/layout`, body: {layout, expectedVersion}});
    if (!r.ok) return {ok: false, status: r.status, reason: r.status === 409 ? 'Η διάταξη πλήκτρων άλλαξε στο μεταξύ. Ετοίμασε ξανά.' : 'Το MyWorkStation απέρριψε την αποθήκευση.', ...(r.message ? {nativeMessage: r.message} : {})};
    return {ok: true, created: 'POS_CATEGORY_BUTTON', button: name, position: slot.index + 1, layoutVersion: r.data?.version ?? null,
      children: children.map(c => ({label: c.label, count: c.productIds.length})), note: 'Στο POS εμφανίζεται μετά την ανανέωση της οθόνης.'};
  },
};
