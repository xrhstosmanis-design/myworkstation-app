import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const products = [{id: 'p1', name: 'ΕΙΣΙΤΗΡΙΟ 1 ΔΙΑΔΡΟΜΗΣ', salePrice: 1.2}, {id: 'p2', name: 'ΕΙΣΙΤΗΡΙΟ 90 ΛΕΠΤΩΝ ΜΕΙΩΜΕΝΟ', salePrice: 0.5}, {id: 'p3', name: 'ΚΑΡΤΑ 30 ΗΜΕΡΩΝ ΜΕΙΩΜΕΝΗ', salePrice: 13.5}];
function stub(categories, {version = 7} = {}) {
  const calls = [], state = {version, layout: {title: 'POS', quickKeys: [{id: 'quick-1', label: 'ΝΕΡΟ'}], categories, audienceSettings: {x: 1}}};
  const native = async (g, r) => {calls.push(r);
    if (r.method === 'GET' && r.path === '/api/store-pos/stores/st1') return {ok: true, status: 200, data: {layout: structuredClone(state.layout), layoutVersion: state.version, products}};
    if (r.method === 'PUT' && r.path === '/api/store-pos/stores/st1/layout') {
      if (r.body.expectedVersion !== state.version) return {ok: false, status: 409};
      state.version += 1; state.layout = r.body.layout; return {ok: true, status: 200, data: {version: state.version}};
    }
    return {ok: false, status: 404};};
  return {calls, state, ctx: {native, confirmations: createConfirmations()}};
}
const args = {storeId: 'st1', label: 'ΕΙΣΙΤΗΡΙΑ', children: [{label: 'ΟΛΟΚΛΗΡΑ', productIds: ['p1']}, {label: 'ΜΕΙΩΜΕΝΑ', productIds: ['p2', 'p3']}]};

test('POS category buttons: preview writes nothing, confirm fills the first empty slot with children in editor format', async () => {
  const cats = [{id: 'category-1', label: 'ΑΝΑΨΥΚΤΙΚΑ', categoryName: 'ΑΝΑΨΥΚΤΙΚΑ', productCodes: ['x'], color: '#111111'}, {id: 'category-2', label: 'ΚΕΝΟ', emptySlot: true, productCodes: [], children: []}];
  const {calls, state, ctx} = stub(cats);
  const p = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', args, ctx);
  assert.equal(p.ok, true); assert.equal(p.position, 2); assert.equal(p.replaces, null); assert.equal(p.children[1].count, 2);
  assert.equal(p.children[1].products[1].name, 'ΚΑΡΤΑ 30 ΗΜΕΡΩΝ ΜΕΙΩΜΕΝΗ');
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true); assert.equal(done.layoutVersion, 8);
  const put = calls.find(c => c.method === 'PUT');
  assert.equal(put.body.expectedVersion, 7); assert.equal(put.body.layout.audienceSettings, undefined);
  const b = state.layout.categories[1];
  assert.equal(b.id, 'category-2'); assert.equal(b.label, 'ΕΙΣΙΤΗΡΙΑ'); assert.deepEqual(b.productCodes, []);
  assert.deepEqual(b.children.map(c => [c.label, c.productCodes]), [['ΟΛΟΚΛΗΡΑ', ['p1']], ['ΜΕΙΩΜΕΝΑ', ['p2', 'p3']]]);
  assert.ok(b.categoryName.startsWith('ΕΙΣΙΤΗΡΙΑ::MWSCHILD::'));
  assert.deepEqual(JSON.parse(decodeURIComponent(b.categoryName.split('::MWSCHILD::')[1])).map(c => c.label), ['ΟΛΟΚΛΗΡΑ', 'ΜΕΙΩΜΕΝΑ']);
  assert.deepEqual(state.layout.categories[0], cats[0]); assert.deepEqual(state.layout.quickKeys, [{id: 'quick-1', label: 'ΝΕΡΟ'}]);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 1);
});

test('POS category buttons: same-name button is replaced in place, keeping its id and color', async () => {
  const cats = [{id: 'category-1', label: 'εισιτηρια', categoryName: 'εισιτηρια', productCodes: ['p1'], color: '#aa0000'}, {id: 'category-2', label: 'ΚΕΝΟ', emptySlot: true}];
  const {state, ctx} = stub(cats);
  const p = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', args, ctx);
  assert.equal(p.position, 1); assert.equal(p.replaces.label, 'εισιτηρια');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(state.layout.categories[0].id, 'category-1'); assert.equal(state.layout.categories[0].color, '#aa0000');
  assert.equal(state.layout.categories[1].label, 'ΚΕΝΟ');
});

test('POS category buttons: unknown products, staff, and a layout changed after preview are refused', async () => {
  const {calls, state, ctx} = stub([{id: 'category-1', label: 'ΚΕΝΟ', emptySlot: true}]);
  const bad = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', {...args, children: [{label: 'Α', productIds: ['p9']}]}, ctx);
  assert.equal(bad.ok, false); assert.deepEqual(bad.missingProductIds, ['p9']);
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_pos_category_buttons', args, {...ctx, moduleGate: {enabled: async () => new Set()}}).catch(() => ({ok: false}));
  assert.equal(staff.ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', {...args, children: Array.from({length: 13}, (_, i) => ({label: `Χ${i}`, productIds: ['p1']}))}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
  const p = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', args, ctx);
  state.version = 9;
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, false); assert.match(done.reason, /άλλαξε/);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
});

test('POS category buttons: replaceLabel renames another button in place and keeps id/color', async () => {
  const cats = [{id: 'category-15', label: 'ΚΑΡΤΕΣ', categoryName: 'ΚΑΡΤΕΣ', productCodes: ['p3'], color: '#00aa00'}];
  const {state, ctx} = stub(cats);
  const p = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', {...args, replaceLabel: 'καρτες'}, ctx);
  assert.equal(p.ok, true); assert.equal(p.position, 1); assert.match(p.mode, /μετονομάζει/); assert.equal(p.replaces.label, 'ΚΑΡΤΕΣ');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const b = state.layout.categories[0];
  assert.equal(b.id, 'category-15'); assert.equal(b.color, '#00aa00'); assert.equal(b.label, 'ΕΙΣΙΤΗΡΙΑ');
  const missing = await callClaudeTool(grant(), 'mws_prepare_pos_category_buttons', {...args, replaceLabel: 'ΑΝΥΠΑΡΚΤΟ'}, ctx);
  assert.equal(missing.ok, false);
});

test('POS category follow: replaces every category button in order, keeps quick keys, refuses unknown and stale', async () => {
  const cats = [{id: 'category-fixed-1', label: 'ΠΟΤΑ', categoryName: 'ΠΟΤΑ', productCodes: [], color: '#111111', visible: true}, {id: 'quick-1', label: 'ΠΑΛΙΟ', color: 'red'}, {id: 'x', label: 'ΤΡΙΤΟ'}];
  const {calls, state, ctx} = stub(cats);
  const native = ctx.native;
  ctx.native = async (g, r) => {const out = await native(g, r); if (r.method === 'GET' && out.ok) out.data.products = [{id: 'a', categoryName: 'ΓΛΥΚΑ', subcategoryName: 'MOCHI'}, {id: 'b', categoryName: 'ΓΛΥΚΑ', subcategoryName: 'ΖΕΛΕ'}, {id: 'c', categoryName: 'ΠΑΓΩΤΑ', subcategoryName: null}, {id: 'd', categoryName: 'ΥΛΙΚΑ'}]; return out;};
  const follow = {storeId: 'st1', categories: ['παγωτα', 'ΓΛΥΚΑ']};
  assert.deepEqual((await callClaudeTool(grant(), 'mws_prepare_pos_category_follow', {...follow, categories: ['ΓΛΥΚΑ', 'ΛΑΘΟΣ']}, ctx)).unknownCategories, ['ΛΑΘΟΣ']);
  assert.equal((await callClaudeTool(grant(), 'mws_prepare_pos_category_follow', {...follow, categories: ['ΓΛΥΚΑ', 'γλυκα']}, ctx)).ok, false);
  const p = await callClaudeTool(grant(), 'mws_prepare_pos_category_follow', follow, ctx);
  assert.deepEqual(p.after, [{position: 1, label: 'ΠΑΓΩΤΑ', products: 1, subcategories: 1}, {position: 2, label: 'ΓΛΥΚΑ', products: 2, subcategories: 2}]);
  assert.deepEqual(p.categoriesWithoutButton, [{name: 'ΥΛΙΚΑ', products: 1}]);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true);
  assert.deepEqual(state.layout.quickKeys, [{id: 'quick-1', label: 'ΝΕΡΟ'}]);
  assert.deepEqual(state.layout.categories.map(b => [b.id, b.label, b.categoryName, b.color, b.groupBySubcategory, b.productCodes.length]), [['category-fixed-1', 'ΠΑΓΩΤΑ', 'ΠΑΓΩΤΑ', '#111111', true, 0], ['category-2', 'ΓΛΥΚΑ', 'ΓΛΥΚΑ', '#168ca0', true, 0]]);
  const again = await callClaudeTool(grant(), 'mws_prepare_pos_category_follow', follow, ctx);
  state.version = 50;
  assert.equal((await callClaudeTool(grant(), 'mws_confirm', {confirmationId: again.confirmationId}, ctx)).ok, false);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 1);
});

test('POS category move: shifts the others by one, changes no button content, refuses unknown, same place and stale', async () => {
  const cats = ['ΜΠΥΡΕΣ', 'ΑΝΑΨΥΚΤΙΚΑ', 'ΕΙΣΙΤΗΡΙΑ', 'ΚΑΦΕΣ'].map((l, i) => ({id: `category-${i + 1}`, label: l, categoryName: l, color: `#00000${i}`, productCodes: [`x${i}`], children: [{label: `${l} 1`, productCodes: [`y${i}`]}]}));
  const original = structuredClone(cats), {calls, state, ctx} = stub(cats);
  const prepare = (label, position) => callClaudeTool(grant(), 'mws_prepare_pos_category_move', {storeId: 'st1', label, position}, ctx);
  assert.equal((await prepare('ΛΑΘΟΣ', 1)).ok, false);
  assert.equal((await prepare('ΕΙΣΙΤΗΡΙΑ', 3)).ok, false);
  assert.equal((await prepare('ΕΙΣΙΤΗΡΙΑ', 5)).ok, false);
  await assert.rejects(prepare('ΕΙΣΙΤΗΡΙΑ', 0), {code: 'MWS_INVALID_ARGUMENTS'});
  const p = await prepare('εισιτηρια', 1);
  assert.deepEqual(p.after, ['1. ΕΙΣΙΤΗΡΙΑ', '2. ΜΠΥΡΕΣ', '3. ΑΝΑΨΥΚΤΙΚΑ', '4. ΚΑΦΕΣ']);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 0);
  assert.equal((await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx)).ok, true);
  assert.deepEqual(state.layout.categories, [original[2], original[0], original[1], original[3]]);
  assert.deepEqual(state.layout.quickKeys, [{id: 'quick-1', label: 'ΝΕΡΟ'}]);
  const down = await prepare('ΕΙΣΙΤΗΡΙΑ', 4);
  assert.deepEqual(down.after, ['1. ΜΠΥΡΕΣ', '2. ΑΝΑΨΥΚΤΙΚΑ', '3. ΚΑΦΕΣ', '4. ΕΙΣΙΤΗΡΙΑ']);
  state.version = 50;
  assert.equal((await callClaudeTool(grant(), 'mws_confirm', {confirmationId: down.confirmationId}, ctx)).ok, false);
  assert.equal(calls.filter(c => c.method === 'PUT').length, 1);
});
