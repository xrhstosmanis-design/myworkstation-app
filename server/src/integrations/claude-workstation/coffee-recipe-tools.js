import {fail} from './errors.js';

// Εντολή ιδιοκτήτη 27/12/2026: οι συνταγές αφαιρούν από τις κάρτες των τιμολογίων, με περιεχόμενο ανά τεμάχιο. Για κάθε κατάστημα με καφέ.
const ID = /^[A-Za-z0-9_-]{1,180}$/, UNITS = ['PCS', 'GR', 'ML'];
const path = storeId => `/api/management/preparation/stores/${encodeURIComponent(storeId)}/setup`;
const only = (o, keys) => {if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422); return o;};
const ident = v => {if (typeof v !== 'string' || !ID.test(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const amount = (v, min) => {if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > 1000000) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const measure = v => {if (!UNITS.includes(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const list = (v, max) => {if (v === undefined) return []; if (!Array.isArray(v) || v.length > max) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const refused = r => ({ok: false, reason: r.status === 403 ? 'Χωρίς δικαίωμα.' : r.message || 'Το MyWorkStation απέρριψε το αίτημα.'});
const text = lines => lines.map(l => `${l.ingredient} ${l.quantity} ${l.unit}`).join(' + ');
const contentText = c => ({material: c.selfContent ? null : c.material, card: c.card, content: `${c.quantity} ${c.unit}`});

export const coffeeRecipeTools = [
  {name: 'mws_coffee_recipes', title: 'Συνταγές ροφημάτων καταστήματος', readOnly: true,
    description: 'Μόνο ανάγνωση: τα ροφήματα παρασκευής ενός καταστήματος με τις δόσεις τους, τα γενικά υλικά (ids για το mws_prepare_coffee_recipes) και ποια κάρτα αγοράς αφαιρεί κάθε υλικό, με το περιεχόμενο ανά τεμάχιο.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId']); const storeId = ident(args.storeId);
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: path(storeId)});
      return r.ok ? {ok: true, storeId, ...r.data} : refused(r);
    }},
  {name: 'mws_recipe_costs', title: 'Κόστος από συνταγή', readOnly: true,
    description: 'Μόνο ανάγνωση: για κάθε είδος του καταστήματος με συνταγή (ρόφημα, σάντουιτς, σαλάτα) το κόστος υλικών χωρίς ΦΠΑ, ανά υλικό, και τι λείπει για να βγει. Επίσης οι επιλογές (μέτριος, γλυκός, καστανή ζάχαρη, γάλα) με ids, τι ξοδεύει η καθεμία και τι κοστίζει. Το κόστος της κάρτας ενημερώνεται μόνο του όταν η συνταγή είναι πλήρης· suspect = υλικά ακριβότερα από την πώληση, δεν γράφεται.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId']); const storeId = ident(args.storeId);
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: path(storeId).replace(/setup$/, 'costs')});
      return r.ok ? {ok: true, storeId, ...r.data} : refused(r);
    }},
  {name: 'mws_prepare_coffee_recipes', title: 'Προετοιμασία συνταγών ροφημάτων', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) για ένα κατάστημα: (α) contents = από ποια κάρτα αγοράς αφαιρείται ένα γενικό υλικό και τι περιέχει μία μονάδα της κάρτας (KG → 1000 GR, LITER → 1000 ML, τεμάχιο → π.χ. 1500 ML ή 100 PCS)· materialProductId null = μόνο περιεχόμενο της ίδιας της κάρτας· quantity 0 = κατάργηση, (β) recipes = ολόκληρη η νέα συνταγή κάθε ροφήματος (αντικαθιστά την παλιά). Γάλα με κάρτα αγοράς συνδεδεμένη στο ΓΑΛΑ ΦΡΕΣΚΟ μένει στη δόση της συνταγής και αντικαθίσταται μόνο όταν ο πελάτης διαλέξει άλλο γάλα. Απόθεμα και τιμές δεν αλλάζουν. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'},
      contents: {type: 'array', maxItems: 100, items: {type: 'object', additionalProperties: false, required: ['materialProductId', 'stockProductId', 'quantity', 'unit'], properties: {
        materialProductId: {type: ['string', 'null']}, stockProductId: {type: 'string'}, quantity: {type: 'number', minimum: 0}, unit: {type: 'string', enum: UNITS}}}},
      recipes: {type: 'array', maxItems: 100, items: {type: 'object', additionalProperties: false, required: ['productId', 'lines'], properties: {productId: {type: 'string'},
        lines: {type: 'array', minItems: 1, maxItems: 30, items: {type: 'object', additionalProperties: false, required: ['ingredientProductId', 'quantity', 'unit'], properties: {
          ingredientProductId: {type: 'string'}, quantity: {type: 'number', exclusiveMinimum: 0}, unit: {type: 'string', enum: UNITS}}}}}}},
      modifiers: {type: 'array', maxItems: 100, description: 'Τι ξοδεύει κάθε επιλογή (π.χ. ΚΑΣΤΑΝΗ ΖΑΧΑΡΗ → 4 GR)· αντικαθιστά ό,τι υπήρχε, ποσότητα 0 = τίποτα. Ισχύει για όλη την εταιρεία. ids από mws_recipe_costs.', items: {type: 'object', additionalProperties: false, required: ['modifierId', 'ingredientProductId', 'quantity', 'unit'], properties: {
        modifierId: {type: 'string'}, ingredientProductId: {type: 'string'}, quantity: {type: 'number', minimum: 0}, unit: {type: 'string', enum: UNITS}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'contents', 'recipes', 'modifiers']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = ident(args.storeId);
      const contents = list(args.contents, 100).map(c => {only(c, ['materialProductId', 'stockProductId', 'quantity', 'unit']);
        return {materialProductId: c.materialProductId === null ? null : ident(c.materialProductId), stockProductId: ident(c.stockProductId), quantity: amount(c.quantity, 0), unit: measure(c.unit)};});
      const recipes = list(args.recipes, 100).map(r => {only(r, ['productId', 'lines']); const lines = list(r.lines, 30); if (!lines.length) fail('MWS_INVALID_ARGUMENTS', 422);
        return {productId: ident(r.productId), lines: lines.map(l => {only(l, ['ingredientProductId', 'quantity', 'unit']); return {ingredientProductId: ident(l.ingredientProductId), quantity: amount(l.quantity, 0.0001), unit: measure(l.unit)};})};});
      const modifiers = list(args.modifiers, 100).map(m => {only(m, ['modifierId', 'ingredientProductId', 'quantity', 'unit']);
        return {modifierId: ident(m.modifierId), ingredientProductId: ident(m.ingredientProductId), quantity: amount(m.quantity, 0), unit: measure(m.unit)};});
      if (!contents.length && !recipes.length && !modifiers.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const now = await storeCall(grant, ctx, storeId, {method: 'GET', path: path(storeId)});
      if (!now.ok) return refused(now);
      const body = {version: now.data.version, contents, recipes, modifiers};
      const p = await storeCall(grant, ctx, storeId, {method: 'POST', path: path(storeId), body: {...body, preview: true}});
      if (!p.ok) return refused(p);
      return {ok: true, action: 'Συνταγές ροφημάτων και κάρτες αγοράς', storeId, contents: p.data.contents.map(contentText),
        count: p.data.changes.length, recipes: p.data.changes.map(c => ({name: c.name, before: text(c.before), after: text(c.after)})),
        ...(modifiers.length ? {modifiers: p.data.modifiers.map(m => ({name: m.name, before: text(m.before) || 'δεν ξόδευε τίποτα', after: text(m.after) || 'δεν ξοδεύει τίποτα'}))} : {}),
        effect: 'Από την επόμενη πώληση κάθε ρόφημα αφαιρεί αυτές τις δόσεις από τις κάρτες αγοράς. Όπου η συνταγή βγαίνει πλήρης, το κόστος της κάρτας γίνεται το κόστος των υλικών. Απόθεμα, τιμές πώλησης και παλιές πωλήσεις δεν αλλάζουν.',
        ...ctx.confirmations.create(grant, {action: 'COFFEE_RECIPES', storeId, payload: {body}})};
    }},
];
export const coffeeRecipeConfirm = {
  async COFFEE_RECIPES(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: path(item.storeId), body: item.payload.body});
    return r.ok ? {ok: true, done: 'COFFEE_RECIPES', recipes: r.data.changes.length, contents: r.data.contents.length, modifiers: r.data.modifiers.length} : refused(r);
  },
};
