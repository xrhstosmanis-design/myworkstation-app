import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {correctionPath} from '../src/integrations/claude-workstation/purchase-fix-tools.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});
const line = (id, extra = {}) => ({id, description: 'Νερό ' + id, productId: 'p' + id, productName: 'Νερό', quantity: 10, unitCost: 0.2, vatRate: 13,
  netAmount: 2, vatAmount: 0.26, grossAmount: 2.26, invoiceUnit: 'PIECE', stockUnitsPerInvoiceUnit: 1, ...extra});
const orders = {
  a: {order: {id: 'a', status: 'FINAL', awaitingInvoice: false, reopenVersion: 0, supplierId: 's1', supplierName: 'ΛΕΥΚΑΔΙΤΗΣ', invoiceNumber: 'ΤΔΠΤΛ 1'}, lines: [line('1')], totals: {net: 2, vat: 0.26, gross: 2.26}},
  b: {order: {id: 'b', status: 'FINAL', awaitingInvoice: true, reopenVersion: 1, supplierId: 's1', invoiceNumber: 'Χ 2'}, lines: [line('2')], totals: {gross: 2.26}},
  c: {order: {id: 'c', status: 'FINAL', awaitingInvoice: false, reopenVersion: 0, supplierId: null, invoiceNumber: '21-ΤΔΑ 3'}, lines: [line('3')], totals: {gross: 2.26}},
  d: {order: {id: 'd', status: 'INVOICED', supplierId: 's1', invoiceNumber: 'Υ 4'}, lines: [line('4')], totals: {gross: 2.26}},
  e: {order: {id: 'e', status: 'FINAL', awaitingInvoice: false, reopenVersion: 0, supplierId: 's1', invoiceNumber: '14239'}, lines: [line('5'), line('6')], totals: {gross: 4.52}},
};

function stub({reopenNegative = false, rejectPatch = new Set(), rejectLine = false} = {}) {
  const calls = [];
  const native = async (g, r) => {
    calls.push(r);
    const m = r.path.match(/^\/api\/purchase-orders\/([^/]+)(\/.*)?$/);
    const oid = m?.[1], rest = m?.[2] || '';
    if (r.method === 'GET' && rest === '/detail') {
      assert.deepEqual(r.query, {marginCheck: 'true', storeId: 'st1'});
      return orders[oid] ? {ok: true, status: 200, data: orders[oid]} : {ok: false, status: 404};
    }
    if (r.method === 'GET' && rest === '/reopen-preview') return {ok: true, status: 200, data: {version: 'v'.repeat(64),
      stockChanges: [{productId: 'p5', name: 'Νερό', delta: -10, after: reopenNegative ? -3 : 7}]}};
    if (r.method === 'GET' && rest === '/supplier-correction-preview') return {ok: true, status: 200, data: {version: 'w'.repeat(64), beforeSupplier: null, targetSupplier: {name: 'ΑΛΦΑ'}, payment: null}};
    if (r.method === 'PATCH' && rest === '') return rejectPatch.has(oid + ':' + r.body.status) ? {ok: false, status: 409, message: 'Το σύνολο δεν συμφωνεί.'} : {ok: true, status: 200, data: {ok: true, status: r.body.status}};
    if (r.method === 'POST' && rest === '/reopen') return {ok: true, status: 200, data: {status: 'NEW', reopenVersion: 1}};
    if (r.method === 'POST' && rest === '/supplier-correction') return {ok: true, status: 200, data: {ok: true}};
    if (rest.startsWith('/lines')) return rejectLine ? {ok: false, status: 400, message: 'Μη έγκυρη γραμμή.'} : {ok: true, status: 200, data: {}};
    return {ok: false, status: 404};
  };
  return {calls, ctx: {native, confirmations: createConfirmations()}};
}
const writes = calls => calls.filter(c => c.method !== 'GET');

test('detail reads only the read-only native path and lists lineIds and warnings', async () => {
  const {calls, ctx} = stub();
  const d = await callClaudeTool(grant(), 'mws_purchase_invoice_detail', {storeId: 'st1', orderId: 'c'}, ctx);
  assert.equal(d.lines[0].lineId, '3'); assert.deepEqual(d.warnings, ['Χωρίς προμηθευτή.']);
  assert.equal(writes(calls).length, 0);
});

test('bulk invoicing: prepare writes nothing, skips non-final and warnings, confirm invoices once', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_invoice_purchase_orders', {storeId: 'st1', orderIds: ['a', 'b', 'c', 'd', 'zz']}, ctx);
  assert.equal(writes(calls).length, 0);
  assert.deepEqual(p.ready.map(r => r.orderId), ['a', 'b']);
  assert.equal(p.postsStockCount, 1);
  assert.deepEqual(p.skipped.map(s => s.orderId).sort(), ['c', 'd', 'zz']);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.invoiced, 2);
  const patches = writes(calls);
  assert.deepEqual(patches.map(c => [c.path, c.body]), [
    ['/api/purchase-orders/a', {status: 'INVOICED'}], ['/api/purchase-orders/b', {status: 'INVOICED', expectedReopenVersion: 1}]]);
  const replay = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(replay.replay, true); assert.equal(writes(calls).length, 2);
});

test('bulk invoicing: a native refusal is reported per invoice, others continue', async () => {
  const {ctx} = stub({rejectPatch: new Set(['a:INVOICED'])});
  const p = await callClaudeTool(grant(), 'mws_prepare_invoice_purchase_orders', {storeId: 'st1', orderIds: ['a', 'b', 'c'], includeWithWarnings: true}, ctx);
  assert.equal(p.count, 3);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.invoiced, 2); assert.equal(done.failed, 1);
  assert.equal(done.results[0].nativeMessage, 'Το σύνολο δεν συμφωνεί.');
});

test('correction path depends on status', () => {
  assert.equal(correctionPath({status: 'NEW'}, {lines: true}), 'DRAFT');
  assert.equal(correctionPath({status: 'FINAL', awaitingInvoice: true}, {lines: true}), 'RETURN_TO_DRAFT');
  assert.equal(correctionPath({status: 'FINAL'}, {lines: true, supplier: true}), 'REOPEN');
  assert.equal(correctionPath({status: 'FINAL'}, {supplier: true}), 'SUPPLIER_ONLY');
  assert.equal(correctionPath({status: 'INVOICED'}, {lines: true}), 'REOPEN');
  assert.equal(correctionPath({status: 'INVOICED'}, {supplier: true}), 'SUPPLIER_ONLY');
  assert.equal(correctionPath({status: 'ARCHIVED'}, {lines: true}), 'LOCKED');
});

test('posted invoice: supplier correction, controlled reopen, line fixes and refinalize in order', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'e', reason: 'Λάθος ποσότητα',
    supplierId: 's2', updateLines: [{lineId: '5', quantity: 12}], deleteLineIds: ['6']}, ctx);
  assert.equal(writes(calls).length, 0);
  assert.equal(p.changes.updateLines[0].before.quantity, 10);
  assert.equal(p.stockReversal[0].delta, -10);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true);
  assert.deepEqual(writes(calls).map(c => `${c.method} ${c.path}`), [
    'POST /api/purchase-orders/e/supplier-correction', 'POST /api/purchase-orders/e/reopen',
    'DELETE /api/purchase-orders/e/lines/6', 'PATCH /api/purchase-orders/e/lines/5', 'PATCH /api/purchase-orders/e']);
  const w = writes(calls);
  assert.equal(w[0].body.version, 'w'.repeat(64)); assert.equal(w[1].body.version, 'v'.repeat(64));
  assert.deepEqual(w[3].body, {quantity: 12}); assert.deepEqual(w[4].body, {status: 'FINAL', expectedReopenVersion: 1});
});

test('reopen leaving negative stock needs explicit acceptance', async () => {
  const {ctx} = stub({reopenNegative: true});
  const args = {storeId: 'st1', orderId: 'e', reason: 'Λάθος τιμή', updateLines: [{lineId: '5', unitCost: 0.25}]};
  const refused = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', args, ctx);
  assert.equal(refused.ok, false); assert.equal(refused.needsAcceptance, 'acceptNegativeStock');
  const ok = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {...args, acceptNegativeStock: true}, ctx);
  assert.equal(ok.ok, true);
});

test('awaiting-invoice correction returns to draft, and a failed line stops with the exact state', async () => {
  const {calls, ctx} = stub({rejectLine: true});
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'b', reason: 'Λάθος γραμμή',
    updateLines: [{lineId: '2', unitCost: 0.3}]}, ctx);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, false);
  assert.match(done.state, /πρόχειρο/);
  assert.deepEqual(writes(calls).map(c => c.body?.status ?? c.method), ['NEW', 'PATCH']);
  assert.equal(writes(calls)[0].body.returnForCorrection, true);
});

test('supplier-only correction on posted invoice touches no lines or stock', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'c', reason: 'Λείπει ο προμηθευτής', supplierId: 's9'}, ctx);
  assert.equal(p.refinalize, false);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.deepEqual(writes(calls).map(c => c.path), ['/api/purchase-orders/c/supplier-correction']);
});

test('unknown line ids, and invoiced orders without refinalize, are refused before any write', async () => {
  const {calls, ctx} = stub();
  const bad = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'a', reason: 'δοκιμή', deleteLineIds: ['999']}, ctx);
  assert.equal(bad.ok, false);
  const noRefinalize = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'd', reason: 'δοκιμή', updateLines: [{lineId: '4', quantity: 12}], refinalize: false}, ctx);
  assert.equal(noRefinalize.ok, false);
  assert.equal(writes(calls).length, 0);
});

// Owner request 20/12/2026: invoiced (τιμολογημένα) purchases must be correctable through Claude too.
test('invoiced invoice: controlled reopen, line fix, refinalize, then back to INVOICED', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'd', reason: 'Λάθος ποσότητα', updateLines: [{lineId: '4', quantity: 12}]}, ctx);
  assert.equal(p.ok, true); assert.match(p.how, /Τιμολογημένο/); assert.equal(writes(calls).length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.ok, true);
  assert.deepEqual(writes(calls).map(c => `${c.method} ${c.path} ${c.body?.status || ''}`.trim()), [
    'POST /api/purchase-orders/d/reopen', 'PATCH /api/purchase-orders/d/lines/4', 'PATCH /api/purchase-orders/d FINAL', 'PATCH /api/purchase-orders/d INVOICED']);
  assert.equal(writes(calls)[3].body.expectedReopenVersion, 1);
});

test('open for review: awaiting-invoice returns to draft only, no line writes, no refinalize', async () => {
  const {calls, ctx} = stub();
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'b', reason: 'Έλεγχος γραμμών', openForReview: true}, ctx);
  assert.equal(p.refinalize, false); assert.match(p.note, /χωρίς απόθεμα/);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.match(done.state, /για έλεγχο/);
  assert.deepEqual(writes(calls).map(c => c.body?.status), ['NEW']);
  const mixed = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'b', reason: 'Έλεγχος', openForReview: true, deleteLineIds: ['2']}, ctx);
  assert.equal(mixed.ok, false);
});

test('originals: images come back as image content; assistant runs only after confirm and applies nothing', async () => {
  const calls = [];
  const draft = {order: {id: 'n', status: 'NEW', reopenVersion: 0, supplierId: 's1', invoiceNumber: '00ΤΔΓ 17341'}, lines: [line('9')], totals: {gross: 2.26}};
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const native = async (g, r) => {
    calls.push(r);
    if (r.path.endsWith('/detail')) return {ok: true, status: 200, data: draft};
    if (r.path.endsWith('/invoice-assistant/source')) return {ok: true, status: 200, data: {document: {documentNumber: '00ΤΔΓ 17341', totalGross: 326.38},
      pages: [{index: 1, filename: 'p1.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,' + png}]}};
    if (r.path.endsWith('/invoice-assistant/preview')) return {ok: true, status: 200, data: {assistantMessage: 'ok', pagesComplete: true, printedTotal: '326.38',
      corrections: [{lineId: '9', field: 'quantity', value: '12', reason: 'Τυπωμένο 12'}], printedLines: [{description: 'Νερό', quantity: 12, nested: {x: 1}}]}};
    return {ok: false, status: 404};
  };
  const ctx = {native, confirmations: createConfirmations()};
  const o = await callClaudeTool(grant(), 'mws_invoice_originals', {storeId: 'st1', orderId: 'n'}, ctx);
  assert.equal(o.printedTotal, 326.38); assert.equal(o.pages.length, 1);
  const p = await callClaudeTool(grant(), 'mws_prepare_invoice_assistant', {storeId: 'st1', orderId: 'n'}, ctx);
  assert.equal(calls.filter(c => c.path.endsWith('/preview')).length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.corrections[0].value, '12'); assert.equal(done.printedLines[0].nested, undefined);
  assert.equal(calls.filter(c => c.method !== 'GET' && !c.path.endsWith('/preview')).length, 0);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.filter(c => c.path.endsWith('/preview')).length, 1);
});

test('assistant refuses a final invoice before any AI call', async () => {
  const {calls, ctx} = stub();
  const r = await callClaudeTool(grant(), 'mws_prepare_invoice_assistant', {storeId: 'st1', orderId: 'a'}, ctx);
  assert.equal(r.ok, false); assert.equal(calls.filter(c => c.path.includes('assistant')).length, 0);
});

test('finalizeOnly: a checked draft is finalized with no line writes; refused for non-drafts or with changes', async () => {
  const calls = [];
  const draft = {order: {id: 'n', status: 'NEW', reopenVersion: 0, supplierId: 's1', invoiceNumber: 'Δ 1'}, lines: [line('9')], totals: {net: 2, vat: 0.26, gross: 2.26}};
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/detail')) return {ok: true, status: 200, data: r.path.includes('/n/') ? draft : orders.a};
    return {ok: true, status: 200, data: {}};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'n', reason: 'Ελέγχθηκε', finalizeOnly: true}, ctx);
  assert.equal(p.ok, true); assert.equal(p.refinalize, true);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.deepEqual(calls.filter(c => c.method !== 'GET').map(c => [c.method, c.body]), [['PATCH', {status: 'FINAL'}]]);
  const notDraft = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'a', reason: 'Ελέγχθηκε', finalizeOnly: true}, ctx);
  assert.equal(notDraft.ok, false);
  const mixed = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_correction', {storeId: 'st1', orderId: 'n', reason: 'Ελέγχθηκε', finalizeOnly: true, deleteLineIds: ['9']}, ctx);
  assert.equal(mixed.ok, false);
});

test('bulk finalize: prepare writes nothing, skips non-drafts and warnings; confirm finalizes once each, refusals per invoice', async () => {
  const calls = [];
  const d = (id, extra = {}) => ({order: {id, status: 'NEW', reopenVersion: 0, supplierId: 's1', invoiceNumber: 'Τ ' + id, ...extra.order}, lines: extra.lines || [line(id)], totals: {gross: 2.26}});
  const data = {n1: d('n1'), n2: d('n2', {order: {reopenVersion: 2}}), n3: d('n3', {order: {supplierId: null}}), n4: d('n4', {lines: [line('x', {productId: null})]}), f: orders.a};
  const native = async (g, r) => {calls.push(r);
    const oid = r.path.split('/')[3];
    if (r.method === 'GET') return data[oid] ? {ok: true, status: 200, data: data[oid]} : {ok: false, status: 404};
    return oid === 'n2' ? {ok: false, status: 409, message: 'Διπλό τιμολόγιο.'} : {ok: true, status: 200, data: {status: 'FINAL', awaitingInvoice: true}};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_finalize_purchase_drafts', {storeId: 'st1', orderIds: ['n1', 'n2', 'n3', 'n4', 'f']}, ctx);
  assert.equal(calls.filter(c => c.method !== 'GET').length, 0);
  assert.deepEqual(p.ready.map(r => r.orderId), ['n1', 'n2']);
  assert.deepEqual(p.skipped.map(r => r.orderId).sort(), ['a', 'n3', 'n4']);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.finalized, 1); assert.equal(done.failed, 1); assert.equal(done.results[1].nativeMessage, 'Διπλό τιμολόγιο.');
  assert.deepEqual(calls.filter(c => c.method !== 'GET').map(c => c.body), [{status: 'FINAL'}, {status: 'FINAL', expectedReopenVersion: 2}]);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.filter(c => c.method !== 'GET').length, 2);
});
