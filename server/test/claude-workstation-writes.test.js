import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool, listClaudeTools} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';

const grant = (kind = 'OWNER', userId = 'u1') => ({kind, displayName: 'Δ', identity: {userId, companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});

function nativeStub() {
  const calls = [];
  let order = 0;
  const native = async (g, request) => {
    calls.push(request);
    if (request.method === 'POST' && request.path === '/api/purchase-orders') return {ok: true, status: 201, data: {id: 'po' + (++order), status: 'NEW'}};
    if (request.method === 'POST' && request.path.endsWith('/lines')) {
      return request.body.description === 'ΑΠΟΡΡΙΠΤΕΤΑΙ' ? {ok: false, status: 400, message: 'Μη έγκυρη γραμμή.'} : {ok: true, status: 201, data: {}};
    }
    if (request.path.endsWith('/supplier-settlements')) return {ok: true, status: 201, data: {id: 'set1'}};
    if (request.path === '/api/commerce/vat-lookup') return {ok: true, status: 200, data: {existingSupplier: {id: 'sup1', name: 'ΑΛΦΑ ΑΕ', taxId: '099999999'}}};
    if (request.path === '/api/inventory-archive') return {ok: true, status: 200, data: {total: 1, items: [{productId: 'p1', name: 'Νερό 500ml', sku: '100', vatRate: 13, extra: 'x'}]}};
    return {ok: false, status: 404};
  };
  return {calls, native};
}

const invoice = {storeId: 'st1', supplierId: 'sup1', invoiceNumber: 'Α-123', invoiceDate: '2026-12-18', printedTotal: 11.3,
  lines: [{productId: 'p1', description: 'Νερό 500ml', quantity: 20, unitCost: 0.5, vatRate: 13}]};

test('purchase draft: prepare writes nothing, confirm creates exactly one draft, replay does not duplicate', async () => {
  const {calls, native} = nativeStub();
  const ctx = {native, confirmations: createConfirmations()};
  const prepared = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', invoice, ctx);
  assert.equal(calls.length, 0);
  assert.deepEqual(prepared.totals, {net: 10, vat: 1.3, gross: 11.3});
  assert.equal(prepared.difference, 0);
  assert.match(prepared.confirmationId, /^mwsc_cf_/);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx);
  assert.equal(done.orderId, 'po1'); assert.equal(done.linesAdded, 1); assert.equal(done.status, 'NEW');
  assert.deepEqual(calls[0].body, {storeId: 'st1', supplierId: 'sup1', invoiceNumber: 'Α-123', description: 'Από Claude · ημ/νία 2026-12-18'});
  const replay = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx);
  assert.equal(replay.replay, true); assert.equal(replay.orderId, 'po1');
  assert.equal(calls.filter(c => c.path === '/api/purchase-orders').length, 1);
});

test('purchase draft: printed total mismatch is shown, failed lines are reported', async () => {
  const {native} = nativeStub();
  const ctx = {native, confirmations: createConfirmations()};
  const prepared = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', {...invoice, printedTotal: 15,
    lines: [...invoice.lines, {description: 'ΑΠΟΡΡΙΠΤΕΤΑΙ', quantity: 1, unitCost: 1}]}, ctx);
  assert.match(prepared.warning, /δεν συμφωνούν/); assert.equal(prepared.unmatchedLines, 1);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx);
  assert.equal(done.linesAdded, 1); assert.equal(done.failedLines.length, 1);
});

test('staff draft requires matched products; confirmation is bound to the same user', async () => {
  const {native} = nativeStub();
  const ctx = {native, confirmations: createConfirmations()};
  const refused = await callClaudeTool(grant('STAFF'), 'mws_prepare_purchase_invoice_draft', {...invoice, lines: [{description: 'Χ', quantity: 1, unitCost: 1}]}, ctx);
  assert.equal(refused.ok, false);
  const prepared = await callClaudeTool(grant('OWNER', 'u1'), 'mws_prepare_purchase_invoice_draft', invoice, ctx);
  await assert.rejects(callClaudeTool(grant('OWNER', 'u2'), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx), {code: 'MWS_CONFIRMATION_NOT_FOUND'});
  await assert.rejects(callClaudeTool(grant(), 'mws_confirm', {confirmationId: 'mwsc_cf_' + 'x'.repeat(24)}, ctx), {code: 'MWS_CONFIRMATION_NOT_FOUND'});
});

test('confirmation expires', async () => {
  let time = 1_000_000;
  const {native, calls} = nativeStub();
  const ctx = {native, confirmations: createConfirmations({now: () => time})};
  const prepared = await callClaudeTool(grant(), 'mws_prepare_purchase_invoice_draft', invoice, ctx);
  time += 31 * 60_000; // 30-minute window (owner list 21/12)
  await assert.rejects(callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx), {code: 'MWS_CONFIRMATION_NOT_FOUND'});
  assert.equal(calls.length, 0);
});

test('supplier payment: needs explicit no-document acknowledgement, uses native idempotency key once', async () => {
  const {calls, native} = nativeStub();
  const ctx = {native, confirmations: createConfirmations()};
  const base = {storeId: 'st1', supplierId: 'sup1', paymentMethod: 'BANK_TRANSFER', paidAt: '2026-12-19', allocations: [{purchaseDocumentId: 'd1', amount: 120.5}]};
  const refused = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, noDocumentAcknowledged: false}, ctx);
  assert.equal(refused.ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, noDocumentAcknowledged: true, allocations: [{purchaseDocumentId: 'd1', amount: 1.005}]}, ctx));
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, noDocumentAcknowledged: true, allocations: [{purchaseDocumentId: 'd1', amount: 1}, {purchaseDocumentId: 'd1', amount: 2}]}, ctx));
  const prepared = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, noDocumentAcknowledged: true}, ctx);
  assert.equal(prepared.total, 120.5); assert.equal(calls.length, 0);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: prepared.confirmationId}, ctx);
  const posts = calls.filter(c => c.path.endsWith('/supplier-settlements'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, '/api/transactions/stores/st1/supplier-settlements');
  assert.equal(posts[0].body.evidenceMode, 'NO_DOCUMENT'); assert.equal(posts[0].body.noDocumentAcknowledged, true);
  assert.match(posts[0].body.idempotencyKey, /^claude-[0-9a-f]{40}$/);
  assert.equal(posts[0].storeId, 'st1');
});

test('lookups map native results; only mws_confirm is a non read-only tool', async () => {
  const {native} = nativeStub();
  const ctx = {native, confirmations: createConfirmations()};
  const s = await callClaudeTool(grant(), 'mws_find_supplier', {storeId: 'st1', taxId: '099999999'}, ctx);
  assert.deepEqual(s.supplier, {supplierId: 'sup1', name: 'ΑΛΦΑ ΑΕ', taxId: '099999999'});
  await assert.rejects(callClaudeTool(grant(), 'mws_find_supplier', {storeId: 'st1', taxId: '12'}, ctx));
  const p = await callClaudeTool(grant(), 'mws_find_products', {storeId: 'st1', q: 'νερό'}, ctx);
  assert.equal(p.items[0].productId, 'p1'); assert.equal(p.items[0].extra, undefined);
  const writers = listClaudeTools().filter(t => !t.annotations.readOnlyHint).map(t => t.name);
  assert.deepEqual(writers, ['mws_confirm']);
  assert.equal(listClaudeTools().find(t => t.name === 'mws_confirm').annotations.destructiveHint, true);
});

test('cash review: prepare writes nothing, confirm posts the native review once, rules enforced', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return {ok: true, status: 201, data: {id: 'rev1', decision: r.body.decision, amount: r.body.amount}};};
  const ctx = {native, confirmations: createConfirmations()};
  const bad = await callClaudeTool(grant(), 'mws_prepare_cash_review', {storeId: 'st1', sessionId: 'sess1', decision: 'COUNTING_ERROR', note: 'λάθος μέτρησης'}, ctx);
  assert.equal(bad.ok, false);
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_cash_review', {storeId: 'st1', sessionId: 'sess1', decision: 'ACCEPTED', note: 'εντάξει'}, ctx);
  assert.equal(staff.ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_cash_review', {storeId: 'st1', sessionId: 'sess1', decision: 'ACCEPTED', note: 'ok'}, ctx));
  const p = await callClaudeTool(grant(), 'mws_prepare_cash_review', {storeId: 'st1', sessionId: 'sess1', decision: 'CHARGE_OPERATOR', amount: 5.36, note: 'έλλειμμα Θεόφιλου 18/12', operator: 'Θεόφιλος'}, ctx);
  assert.equal(calls.length, 0); assert.equal(p.decision, 'Επιβεβαιωμένο έλλειμμα — χρέωση χειριστή');
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls.length, 1); assert.equal(done.reviewId, 'rev1');
  assert.equal(calls[0].path, '/api/cash/sessions/sess1/reviews');
  assert.deepEqual(calls[0].body, {decision: 'CONFIRMED_SHORTAGE', amount: 5.36, note: 'έλλειμμα Θεόφιλου 18/12 · Από Claude'});
  assert.equal(calls[0].storeId, 'st1');
});

test('report email: registered recipients only, preview sends nothing, one email per recipient, single execution', async () => {
  const sent = [];
  const reportMail = {
    scope: async (g, storeId) => ({companyId: 'c1', storeId, storeName: 'Αχαρνών 309'}),
    recipients: async () => [{email: 'logistis@example.com', verified: false}, {email: 'synergatis@example.com', verified: true}],
    pdf: async ({title, sections}) => Buffer.from(`%PDF ${title} ${sections.length}`),
    send: async m => {sent.push(m); return {accepted: [m.to], rejected: [], messageId: 'x'};},
  };
  const ctx = {native: async () => ({ok: true}), reportMail, confirmations: createConfirmations()};
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_report_email', {storeId: 'st1', subject: 'Ταμεία 18/12', title: 'Έλεγχος ταμείων', sections: [{text: 'x'}]}, ctx);
  assert.equal(staff.ok, false);
  const stranger = await callClaudeTool(grant(), 'mws_prepare_report_email', {storeId: 'st1', subject: 'Ταμεία', title: 'Τ', sections: [{text: 'x'}], only: ['ksenos@example.com']}, ctx);
  assert.equal(stranger.ok, false); assert.deepEqual(stranger.notRegistered, ['ksenos@example.com']);
  const p = await callClaudeTool(grant(), 'mws_prepare_report_email', {storeId: 'st1', subject: 'Ταμεία 18/12', title: 'Έλεγχος ταμείων 18/12', message: 'Καλημέρα', sections: [{heading: 'Αχαρνών', text: 'Θεόφιλος −5,36'}]}, ctx);
  assert.equal(sent.length, 0); assert.equal(p.recipients.length, 2); assert.equal(p.recipients[0].verified, false);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(sent.length, 2); assert.equal(done.sent, 2);
  assert.deepEqual(sent.map(m => m.to), ['logistis@example.com', 'synergatis@example.com']);
  assert.ok(sent.every(m => m.subject === 'Ταμεία 18/12' && m.filename.endsWith('.pdf') && m.companyId === 'c1'));
});

// LAB 20/12/2026: CASH_SHIFT failed with «Η ενεργή βάρδια έχει κλείσει» because the native route
// looks up the OPEN shift by the request's POS (x-mws-terminal-pos, default MAIN).
test('supplier payment from shift cash: resolves the open shift POS, shows it, sends its terminal header', async () => {
  const calls = [];
  const sessions = [{id: 'o1', status: 'OPEN', terminalPos: 'LAB-POS-01', openedByName: 'Χειριστής 1', openedAt: new Date(Date.now() - 3600e3).toISOString()},
    {id: 'c1', status: 'CLOSED', terminalPos: 'LAB-POS-02', openedByName: 'Χ2', openedAt: '2026-12-19T06:00:00Z', closedAt: '2026-12-19T14:00:00Z'}];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/reporting-overview')) return {ok: true, status: 200, data: {openSessions: sessions.filter(x => x.status === 'OPEN')}};
    if (r.path.endsWith('/supplier-settlements')) return {ok: true, status: 200, data: {status: 'CONFIRMED'}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const base = {storeId: 'st1', supplierId: 'sp1', paymentMethod: 'CASH_SHIFT', paidAt: '2026-12-20', noDocumentAcknowledged: true, allocations: [{purchaseDocumentId: 'd1', amount: 1.13}]};
  const p = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', base, ctx);
  assert.equal(p.ok, true); assert.equal(p.shift.terminalPos, 'LAB-POS-01'); assert.equal(p.shift.operator, 'Χειριστής 1');
  await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  const post = calls.find(c => c.path.endsWith('/supplier-settlements'));
  assert.equal(post.terminalPos, 'LAB-POS-01');
  const wrong = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, terminalPos: 'LAB-POS-02'}, ctx);
  assert.equal(wrong.ok, false); assert.deepEqual(wrong.openShifts.map(x => x.terminalPos), ['LAB-POS-01']);
  sessions[0].status = 'CLOSED';
  const none = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', base, ctx);
  assert.equal(none.ok, false);
  const bank = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', {...base, paymentMethod: 'BANK_TRANSFER'}, ctx);
  assert.equal(bank.ok, true); assert.equal(bank.shift, undefined);
});

test('supplier payment from shift cash: finds a shift left open for days and warns', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/reporting-overview')) return {ok: true, status: 200, data: {openSessions: [{id: 'o', status: 'OPEN', terminalPos: 'LAB-POS-01', openedByName: 'Χ1', openedAt: new Date(Date.now() - 6 * 86400e3).toISOString()}]}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_supplier_payment', {storeId: 'st1', supplierId: 'sp1', paymentMethod: 'CASH_SHIFT', paidAt: '2026-12-20',
    noDocumentAcknowledged: true, allocations: [{purchaseDocumentId: 'd1', amount: 1.13}]}, ctx);
  assert.equal(p.ok, true); assert.match(p.shift.warning, /6 ημέρες/);
  assert.ok(calls.some(c => c.path.endsWith('/reporting-overview')));
});

// Owner list 21/12/2026 (bulk + mappings).
test('mws_confirm with several confirmationIds: one approval, each executed once, replay-safe', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return {ok: true, status: 201, data: {id: 'rv' + calls.length, decision: r.body?.decision}};};
  const ctx = {native, confirmations: createConfirmations()};
  const ids = [];
  for (const s of ['s1', 's2']) {
    const p = await callClaudeTool(grant(), 'mws_prepare_cash_review', {storeId: 'st1', sessionId: s, decision: 'ACCEPTED', note: 'έλεγχος ok'}, ctx);
    ids.push(p.confirmationId);
  }
  const r = await callClaudeTool(grant(), 'mws_confirm', {confirmationIds: ids}, ctx);
  assert.equal(r.done, 2); assert.equal(r.failed, 0);
  const again = await callClaudeTool(grant(), 'mws_confirm', {confirmationIds: ids}, ctx);
  assert.ok(again.results.every(x => x.replay === true));
  assert.equal(calls.filter(c => c.method === 'POST').length, 2);
  const bad = await callClaudeTool(grant(), 'mws_confirm', {confirmationIds: ['mwsc_cf_' + 'x'.repeat(24)]}, ctx);
  assert.equal(bad.failed, 1);
  await assert.rejects(callClaudeTool(grant(), 'mws_confirm', {}, ctx), {code: 'MWS_INVALID_ARGUMENTS'});
});

test('find products: pagination, and supplier code lookup through the saved mapping', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path === '/api/inventory-archive') return {ok: true, status: 200, data: {total: 60, items: [{productId: 'p1', name: 'A'}]}};
    if (r.path === '/api/commerce/supplier-item-mappings/resolve') return {ok: true, status: 200, data: {results: [{match: {productId: 'p7', productName: 'VEEV', sku: '7', unitsPerPackage: '10', matchType: 'SUPPLIER_CODE'}}]}};
    if (r.path === '/api/commerce/supplier-item-mappings') return {ok: true, status: 200, data: [{supplierItemCode: '014', productId: 'p7', productName: 'VEEV', unitsPerPackage: '10', usageCount: 3}]};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_find_products', {storeId: 'st1', q: 'νερ', page: 2, pageSize: 25}, ctx);
  assert.equal(p.hasMore, true); assert.equal(calls[0].query.page, '2');
  const m = await callClaudeTool(grant(), 'mws_find_products', {storeId: 'st1', supplierId: 'sp1', supplierCode: '014'}, ctx);
  assert.equal(m.matched, true); assert.equal(m.item.unitsPerPackage, 10); assert.equal(m.via, 'SUPPLIER_CODE');
  const list = await callClaudeTool(grant(), 'mws_supplier_mappings', {storeId: 'st1', supplierId: 'sp1', q: 'veev'}, ctx);
  assert.equal(list.total, 1); assert.equal(list.items[0].supplierCode, '014');
});

// 21/12/2026: πληρωμή της ίδιας μέρας παίρνει την πραγματική ώρα (όχι 12:00).
test('payment time: today → actual time, other day → noon Athens', async () => {
  const {paymentTime} = await import('../src/integrations/claude-workstation/write-tools.js');
  const now = new Date('2026-12-21T04:18:43.000Z');
  assert.equal(paymentTime('2026-12-21T12:00:00+02:00', now), '2026-12-21T04:18:43.000Z');
  assert.equal(paymentTime('2026-12-19T12:00:00+02:00', now), '2026-12-19T12:00:00+02:00');
  assert.equal(paymentTime('2026-12-20T12:00:00+02:00', new Date('2026-12-20T22:30:00Z')), '2026-12-20T12:00:00+02:00'); // 00:30 21/12 Ελλάδας
});

test('§9: printed ΤΜΧ/ΚΙΒ map to invoice units; line total gap > 0.05 warns; check fields never reach MyWorkStation', async () => {
  const {unitFromPrinted} = await import('../src/integrations/claude-workstation/write-tools.js');
  assert.equal(unitFromPrinted('ΤΜΧ'), 'PIECE'); assert.equal(unitFromPrinted('τεμ.'), 'PIECE'); assert.equal(unitFromPrinted('ΚΙΒ'), 'PACKAGE'); assert.equal(unitFromPrinted('ΛΙΤ'), null);
  const {createConfirmations} = await import('../src/integrations/claude-workstation/confirmations.js');
  const {callClaudeTool} = await import('../src/integrations/claude-workstation/tools.js');
  const ctx = {native: async () => ({ok: true, status: 200, data: {}}), confirmations: createConfirmations()};
  const g = {kind: 'OWNER', displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind: 'OWNER', authorization: 'Bearer n'}};
  const p = await callClaudeTool(g, 'mws_prepare_purchase_invoice_draft', {storeId: 'st1', lines: [
    {description: 'Νερό', quantity: 6, unitCost: 0.2, printedUnit: 'ΤΜΧ', printedLineTotal: 1.2},
    {description: 'Αναψυκτικό', quantity: 2, unitCost: 5, printedUnit: 'ΚΙΒ', printedLineTotal: 100},
    {description: 'Λάδι', quantity: 1, unitCost: 3, printedUnit: 'ΔΟΧ'}]}, ctx);
  assert.equal(p.lines[0].invoiceUnit, 'PIECE'); assert.equal(p.lines[0].quantityWarning, undefined);
  assert.equal(p.lines[1].invoiceUnit, 'PACKAGE'); assert.match(p.lines[1].quantityWarning, /90/);
  assert.match(p.lines[2].unitWarning, /ΔΟΧ/); assert.deepEqual(p.lineWarnings, [2, 3]);
  const stored = JSON.stringify(ctx.confirmations.get ? ctx.confirmations.get(g, p.confirmationId) : {});
  assert.ok(!stored.includes('printedLineTotal'));
});
