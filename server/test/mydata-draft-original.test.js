import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {downloadDraftOriginal, originalCanBeDownloaded} from '../src/lib/mydata-draft-original.js';

const xml = '<downloadingInvoiceUrl>https://provider.example/fd/1</downloadingInvoiceUrl>', scope = {companyId: 'c', storeId: 's', orderId: 'o', actorId: 'u'};
const fake = rows => {const writes = [];return {writes, $queryRaw: async () => rows, $executeRaw: async (_, ...values) => {writes.push(values);return 1;}};};

test('only a draft without a PDF, with a provider link and fewer than 3 attempts can download', () => {
  assert.equal(originalCanBeDownloaded({hasOriginalPdf: false, attempts: null, xml}), true);
  assert.equal(originalCanBeDownloaded({hasOriginalPdf: true, attempts: null, xml}), false);
  assert.equal(originalCanBeDownloaded({hasOriginalPdf: false, attempts: '3', xml}), false);
  assert.equal(originalCanBeDownloaded({hasOriginalPdf: false, attempts: 0, xml: '<invoice/>'}), false);
});
test('the original of the empty draft is downloaded without an AI job', async () => {
  const db = fake([{inboxId: 'i', xml, attempts: null, hasOriginalPdf: false}]), calls = [];
  assert.deepEqual(await downloadDraftOriginal(db, scope, async (...a) => {calls.push(a.slice(1));return {downloaded: true};}), {downloaded: true});
  assert.deepEqual(calls, [['c', 's', 'i', 'u', false]]);
  assert.equal(db.writes.length, 0);
});
test('a failed download counts one attempt and keeps its stage', async () => {
  const db = fake([{inboxId: 'i', xml, attempts: '1', hasOriginalPdf: false}]);
  assert.deepEqual(await downloadDraftOriginal(db, scope, async () => {throw Object.assign(Error('x'), {originalStage: 'http'});}), {downloaded: false, stage: 'http'});
  assert.deepEqual(db.writes, [['http', 'i', 'c', 's']]);
});
test('a filled, finalized or unknown draft downloads nothing', async () => {
  assert.deepEqual(await downloadDraftOriginal(fake([]), scope, () => assert.fail('no download')), {downloaded: false});
});
test('the owner prefill route uses it before the provider viewer and reads the PDF locally', async () => {
  const source = await readFile(new URL('../src/routes/commerce-mydata-inbox.js', import.meta.url), 'utf8');
  const route = source.slice(source.indexOf('router.post("/documents/mydata/orders/:orderId/local-prefill"'));
  assert.ok(route.indexOf('connectorOwnerOnly(req)') < route.indexOf('downloadDraftOriginal(prisma,params,acquireOriginal)'));
  assert.ok(route.indexOf('downloadDraftOriginal(prisma,params,acquireOriginal)') < route.indexOf('prefillStoredMyDataDraft(prisma,params'));
});
