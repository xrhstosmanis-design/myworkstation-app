import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {loadPurchaseOriginals} from '../src/routes/purchase-order-originals.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Δ', identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization: 'Bearer n'}});

test('§10: originals of an INVOICED order come from the any-status route (photos + myDATA PDF)', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/invoice-assistant/source')) return {ok: false, status: 404, message: 'Δεν υπάρχει ενεργό πρόχειρο POS'};
    if (r.path.endsWith('/originals')) return {ok: true, status: 200, data: {status: 'INVOICED', invoiceNumber: '112.274', printedTotal: 342.88,
      pages: [{index: 0, kind: 'MYDATA_PDF', filename: 'a.pdf', mimeType: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg=='}]}};
    return {ok: false, status: 404};};
  const r = await callClaudeTool(grant(), 'mws_invoice_originals', {storeId: 'st1', orderId: 'o1'}, {native, confirmations: createConfirmations()});
  assert.equal(r.ok, true); assert.equal(r.orderStatus, 'INVOICED'); assert.equal(r.pages[0].kind, 'PDF myDATA'); assert.equal(r.documentNumber, '112.274');
  assert.ok(calls.some(c => c.path === '/api/purchase-orders/o1/originals' && c.query.storeId === 'st1'));
});

test('loadPurchaseOriginals: any status, photos first then myDATA PDF, scoped to store', async () => {
  const db = {$queryRaw: async strings => {const sql = strings.join('?');
    if (sql.includes('FROM "PurchaseOrder" o')) return [{id: 'o1', status: 'FINAL', invoiceNumber: 'Τ-1', sourceDocumentId: 'd1'}];
    if (sql.includes('FROM "AiReaderJob" j')) return [{id: 'a1', filename: 'p1.jpg', mimeType: 'image/jpeg', contentData: 'data:image/jpeg;base64,AA'}];
    if (sql.includes('FROM "MyDataInboundDocument" m')) return [{id: 'a2', filename: 'm.pdf', mimeType: 'application/pdf', contentData: 'data:application/pdf;base64,AA'}];
    if (sql.includes('FROM "PurchaseDocument"')) return [{documentNumber: 'Τ-1', totalGross: '10.5', status: 'DRAFT'}];
    return [];}};
  const r = await loadPurchaseOriginals(db, 'c1', 'o1', 'st1');
  assert.deepEqual(r.pages.map(p => p.kind), ['PHOTO', 'MYDATA_PDF']); assert.equal(r.printedTotal, 10.5); assert.equal(r.status, 'FINAL');
});

test('§8 / 21/12: local myDATA prefill (no AI) — preview per draft, one local call per eligible draft, totals reported', async () => {
  const calls = [];
  const pre = {e1: {invoiceNumber: 'ΠΤ 4182', supplierName: 'ΜΑΝΤΖΙΛΑΣ', mark: '400000000000001', totalGross: '24.8', lineCount: 0, hasOriginalPdf: true, eligible: true},
    f1: {invoiceNumber: 'Χ-2', lineCount: 3, hasOriginalPdf: true, eligible: false, why: 'Έχει ήδη 3 γραμμές.'}};
  const native = async (g, r) => {calls.push(r);
    let m = r.path.match(/^\/api\/commerce\/documents\/mydata\/orders\/([^/]+)\/local-prefill$/);
    if (m && r.method === 'GET') return {ok: true, status: 200, data: pre[m[1]]};
    if (m && r.method === 'POST') return {ok: true, status: 200, data: {lineCount: 4, prefillSource: 'PROVIDER_PDF'}};
    m = r.path.match(/^\/api\/purchase-orders\/([^/]+)\/detail$/);
    if (m) return {ok: true, status: 200, data: {order: {id: m[1], status: 'NEW', invoiceNumber: 'ΠΤ 4182', totalGross: 24.8}, lines: [{}, {}, {}, {}], totals: {gross: 24.8}}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_prefill', {storeId: 'st1', orderIds: ['e1', 'f1']}, ctx);
  assert.equal(p.drafts.length, 1); assert.equal(p.drafts[0].hasOriginalPdf, true); assert.equal(p.drafts[0].myDataGross, 24.8);
  assert.match(p.notAllowed[0].why, /γραμμές/); assert.match(p.charge, /Καμία χρέωση/);
  assert.equal(calls.filter(c => c.method === 'POST').length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.filled, 1); assert.equal(done.results[0].prefillSource, 'PROVIDER_PDF'); assert.equal(done.results[0].lineCount, 4);
  const posts = calls.filter(c => c.method === 'POST');
  assert.equal(posts.length, 1); assert.equal(posts[0].path, '/api/commerce/documents/mydata/orders/e1/local-prefill');
  assert.deepEqual(posts[0].body, {storeId: 'st1'});
  assert.ok(!calls.some(c => /\/prefill$/.test(c.path)), 'no AI-reader prefill route');
});

test('21/12: myDATA prefill limits — up to 50 drafts, staff refused', async () => {
  const ctx = {native: async () => ({ok: true, status: 200, data: {eligible: false, why: 'x'}}), confirmations: createConfirmations()};
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_mydata_prefill', {storeId: 'st1', orderIds: Array.from({length: 51}, (_, i) => 'o' + i)}, ctx));
  const staff = await callClaudeTool(grant('STAFF'), 'mws_prepare_mydata_prefill', {storeId: 'st1', orderIds: ['o1']}, ctx).catch(e => ({ok: false, reason: e.message}));
  assert.equal(staff.ok, false);
});

test('21/12: myDATA sync without AI — rounds stop when nothing is pending, per-document failure stage kept', async () => {
  const calls = []; let round = 0;
  const native = async (g, r) => {calls.push(r); round++;
    if (r.path !== '/api/commerce/documents/mydata/sync-originals') return {ok: false, status: 404};
    if (round === 1) return {ok: true, status: 200, data: {originalsDownloaded: 2, originalsFailed: 1, created: 0, documents: [
      {inboxId: 'i1', number: '00ΠΔΓ 5090', downloaded: true}, {inboxId: 'i2', number: '00ΠΔΓ 5223', downloaded: true},
      {inboxId: 'i3', number: '00ΠΕΓ 1331', downloaded: false, originalFailureStage: 'identity'}]}};
    return {ok: true, status: 200, data: {originalsDownloaded: 0, originalsFailed: 0, created: 0, documents: []}};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_sync', {storeId: 'st1', rounds: 4}, ctx);
  assert.equal(p.ok, true); assert.equal(p.maxOriginals, 12); assert.equal(calls.length, 0);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.rounds, 2); assert.equal(done.originalsDownloaded, 2); assert.equal(done.aiJobsCreated, 0);
  assert.equal(done.documents.find(d => d.inboxId === 'i3').originalFailureStage, 'identity');
  assert.ok(calls.every(c => c.method === 'POST' && c.body.rounds === 1 && c.body.storeId === 'st1'));
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_mydata_sync', {storeId: 'st1', rounds: 6}, ctx));
});

test('21/12: myDATA sync without AI — a round that downloads nothing ends the run (no burning of attempts)', async () => {
  let calls = 0;
  const native = async () => {calls++; return {ok: true, status: 200, data: {originalsDownloaded: 0, originalsFailed: 1, created: 0,
    documents: [{inboxId: 'i9', number: '00ΤΔΓ 17701', downloaded: false, originalFailureStage: 'other'}]}};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_sync', {storeId: 'st1', rounds: 3}, ctx);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(calls, 1); assert.equal(done.rounds, 1); assert.equal(done.originalsFailed, 1);
});

test('22/12: mws_mydata_coverage — read-only, owner only, passes store and dates', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return {ok: true, status: 200, data: {total: 10, withLines: 8, missing: 1, notNeeded: 1, archived: 0, coveragePercent: 88.9,
    byProvider: [{host: 'einvoice.impact.gr', documents: 6, withLines: 5, missing: 1}], documents: [{orderId: 'o1', reason: 'x', action: 'y'}]}};};
  const ctx = {native, confirmations: createConfirmations()};
  const r = await callClaudeTool(grant(), 'mws_mydata_coverage', {storeId: 'st1', from: '2026-12-01', to: '2026-12-21'}, ctx);
  assert.equal(r.ok, true); assert.equal(r.coveragePercent, 88.9);
  assert.deepEqual(calls[0], {method: 'GET', path: '/api/commerce/documents/mydata/coverage', query: {storeId: 'st1', from: '2026-12-01', to: '2026-12-21'}, timeout: 60_000, storeId: 'st1'});
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_mydata_coverage', {storeId: 'st1', from: '2026-12-01', to: '2026-12-21'}, ctx)).ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_mydata_coverage', {storeId: 'st1', from: '2026-12-21', to: '2026-12-01'}, ctx));
});

const coverageDocs = [
  {inboxId: 'a1', orderId: null, number: '00ΤΔΓ 14714', issuerVat: '081565488', issueDate: '2026-10-23', invoiceType: '1.1', totalGross: 1028.93, mark: '4001', xmlItemLines: true, reason: 'x'},
  {inboxId: 'a2', orderId: null, number: 'Χ1 727', invoiceType: '1.1', totalGross: 21.46, possiblePurchase: {orderId: 'p9', status: 'INVOICED', invoiceNumber: '727'}, reason: 'Φαίνεται ήδη περασμένο: 727 (INVOICED).'},
  {inboxId: 'a3', orderId: 'o3', number: '5', invoiceType: '1.1', totalGross: 3},
  {inboxId: 'a4', orderId: null, number: '00ΠΔΓ 4436', invoiceType: '5.2', totalGross: 57.71, xmlItemLines: false},
  {inboxId: 'a5', orderId: null, number: '9', invoiceType: '1.1', totalGross: 9}];
const xmlArgs = {storeId: 'st1', from: '2026-10-01', to: '2026-11-30', inboxIds: ['a1', 'a2', 'a3', 'a4', 'a5', 'zz']};

test('26/12: drafts from stored myDATA — preview writes nothing and leaves out what is already entered', async () => {
  const calls = [];
  const native = async (g, r) => {calls.push(r); return {ok: true, status: 200, data: {documents: coverageDocs}};};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_xml_drafts', xmlArgs, {native, confirmations: createConfirmations()});
  assert.deepEqual(p.drafts.map(d => d.inboxId), ['a1', 'a4', 'a5']); assert.equal(p.gross, 1095.64);
  assert.deepEqual(p.notAllowed.map(d => d.inboxId), ['a2', 'a3', 'zz']); assert.match(p.notAllowed[0].why, /ήδη περασμένο/);
  assert.ok(calls.every(c => c.method === 'GET'));
  assert.equal((await callClaudeTool(grant('STAFF'), 'mws_prepare_mydata_xml_drafts', xmlArgs, {native, confirmations: createConfirmations()})).ok, false);
  await assert.rejects(callClaudeTool(grant(), 'mws_prepare_mydata_xml_drafts', {...xmlArgs, inboxIds: Array.from({length: 21}, (_, i) => 'i' + i)}, {native, confirmations: createConfirmations()}));
});

test('26/12: drafts from stored myDATA — confirm rechecks, creates through the native action and reports each line count', async () => {
  const calls = []; let docs = coverageDocs;
  const native = async (g, r) => {calls.push(r);
    if (r.path.endsWith('/coverage')) return {ok: true, status: 200, data: {documents: docs}};
    if (r.path === '/api/commerce/documents/inbox/a1/original') return {ok: true, status: 200, data: {purchaseOrderId: 'n1', xmlReviewDraft: true}};
    if (r.path === '/api/commerce/documents/inbox/a4/original') return {ok: true, status: 200, data: {reconciliationRequired: true}};
    if (r.path.endsWith('/orders/n1/local-prefill')) return r.method === 'GET' ? {ok: true, status: 200, data: {lineCount: 0, eligible: true}} : {ok: true, status: 200, data: {lineCount: 52}};
    return {ok: false, status: 404};};
  const ctx = {native, confirmations: createConfirmations()};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_xml_drafts', xmlArgs, ctx);
  docs = coverageDocs.map(d => d.inboxId === 'a5' ? {...d, possiblePurchase: {status: 'NEW'}, reason: 'Φαίνεται ήδη περασμένο'} : d);
  const done = await callClaudeTool(grant(), 'mws_confirm', {confirmationId: p.confirmationId}, ctx);
  assert.equal(done.created, 1);
  const by = Object.fromEntries(done.results.map(r => [r.inboxId, r]));
  assert.equal(by.a1.orderId, 'n1'); assert.equal(by.a1.lineCount, 52);
  assert.equal(by.a4.ok, false); assert.equal(by.a5.ok, false);
  const posts = calls.filter(c => c.method === 'POST');
  assert.deepEqual(posts.map(c => c.path.split('/').slice(-2).join('/')), ['a1/original', 'n1/local-prefill', 'a4/original']);
  assert.deepEqual(posts[0].body, {storeId: 'st1', storedXmlReview: true, ownerDraft: true}); assert.equal(posts[2].body.includeCredits, true);
});

test('30/12: ["ALL"] takes every document of the period without a draft and never what looks already entered', async () => {
  const calls = []; const native = async (g, r) => {calls.push(r); return {ok: true, status: 200, data: {documents: coverageDocs}};};
  const p = await callClaudeTool(grant(), 'mws_prepare_mydata_xml_drafts', {...xmlArgs, inboxIds: ['ALL']}, {native, confirmations: createConfirmations()});
  assert.deepEqual(p.drafts.map(d => d.inboxId), ['a1', 'a4', 'a5']); assert.deepEqual(p.notAllowed.map(d => d.inboxId), ['a2']);
  assert.equal(calls[0].query.undrafted, '1');
});
