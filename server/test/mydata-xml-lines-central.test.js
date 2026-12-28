import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const xml = `<InvoicesDoc><invoice><invoiceDetails><lineNumber>1</lineNumber><itemCode>A1</itemCode><itemDescr>ΝΕΡΟ</itemDescr><quantity>6</quantity><netValue>3.00</netValue><vatCategory>2</vatCategory><vatAmount>0.39</vatAmount></invoiceDetails></invoice></InvoicesDoc>`;
const bare = `<InvoicesDoc><invoice><invoiceDetails><lineNumber>1</lineNumber><netValue>3.00</netValue></invoiceDetails></invoice></InvoicesDoc>`;
const fakeDb = rows => {const marks = []; return {marks, $queryRaw: async () => rows, $executeRaw: async (strings, ...v) => {marks.push(v[v.length - 1]); return 1}}};
const req = modules => ({user: {id: 'u1', companyId: 'c1'}, license: {activeModules: modules}});

test('22/12: central XML lines — fills empty drafts without PDF, once each, no AI', async () => {
  const {prefillEmptyDraftsFromXml} = await import('../src/routes/commerce-mydata-inbox.js');
  const db = fakeDb([{inboxId: 'i1', orderId: 'o1', xml}, {inboxId: 'i2', orderId: 'o2', xml: bare}, {inboxId: 'i3', orderId: 'o3', xml}, {inboxId: 'i4', orderId: 'o4', xml}]);
  const calls = [];
  const prefill = async (_db, p) => {calls.push(p.orderId);
    if (p.orderId === 'o3') return {lineCount: 0};
    if (p.orderId === 'o4') throw Object.assign(new Error('lock'), {status: 503});
    return {lineCount: 1, prefillSource: 'MYDATA_XML'}};
  const n = await prefillEmptyDraftsFromXml(db, req(['DOCUMENTS', 'INVENTORY']), 's1', {prefill});
  assert.equal(n, 1);
  assert.deepEqual(calls, ['o1', 'o3', 'o4']);
  // i1 filled, i2 no full lines, i3 totals mismatch → checked once; i4 transient → retried next sync.
  assert.deepEqual(db.marks, ['i1', 'i2', 'i3']);
  assert.equal(await prefillEmptyDraftsFromXml(fakeDb([{inboxId: 'i1', orderId: 'o1', xml}]), req(['DOCUMENTS']), 's1', {prefill}), 0);
});

test('22/12: central XML lines run inside every myDATA sync (also the 15′ sweep)', () => {
  const src = readFileSync(new URL('../src/routes/commerce-mydata-inbox.js', import.meta.url), 'utf8');
  const sync = src.slice(src.indexOf('export function syncMyDataStore'));
  assert.match(sync, /await prefillEmptyDraftsFromXml\(prisma,req,store\.id\)/);
  assert.match(sync, /xmlLinesPrefilled,/);
});

test('25/12: stored-PDF drafts without lines are retried once per reader version, automatically, no AI', async () => {
  const {prefillEmptyDraftsFromStoredPdf} = await import('../src/routes/commerce-mydata-inbox.js');
  const {LOCAL_PDF_READERS_VERSION} = await import('../src/mydata-original.js');
  const db = fakeDb([{inboxId: 'i1', orderId: 'o1'}, {inboxId: 'i2', orderId: 'o2'}, {inboxId: 'i3', orderId: 'o3'}, {inboxId: 'i4', orderId: 'o4'}]);
  const queries = [];
  const query = db.$queryRaw;
  db.$queryRaw = async (strings, ...values) => {queries.push(values); return query(strings, ...values)};
  const calls = [];
  const prefill = async (_db, p, verify) => {calls.push(p.orderId); await verify();
    if (p.orderId === 'o2') return {lineCount: 0, prefillReason: 'σύνολα'};
    if (p.orderId === 'o3') throw Object.assign(new Error('not one open draft'), {status: 409});
    if (p.orderId === 'o4') throw Object.assign(new Error('lock'), {status: 503});
    return {lineCount: 7, prefillSource: 'PROVIDER_PDF'}};
  assert.equal(await prefillEmptyDraftsFromStoredPdf(db, req(['DOCUMENTS', 'INVENTORY']), 's1', {prefill}), 1);
  assert.deepEqual(calls, ['o1', 'o2', 'o3', 'o4']);
  // Filled, refused and permanently ineligible drafts are stamped with this reader version; a transient error retries next sync.
  assert.deepEqual(db.marks, ['i1', 'i2', 'i3']);
  assert.ok(queries[0].includes(LOCAL_PDF_READERS_VERSION));
  assert.equal(await prefillEmptyDraftsFromStoredPdf(fakeDb([{inboxId: 'i1', orderId: 'o1'}]), req(['DOCUMENTS']), 's1', {prefill}), 0);
  const src = readFileSync(new URL('../src/routes/commerce-mydata-inbox.js', import.meta.url), 'utf8');
  const sync = src.slice(src.indexOf('export function syncMyDataStore'));
  assert.match(sync, /await prefillEmptyDraftsFromStoredPdf\(prisma,req,store\.id\)/);
  assert.match(sync, /pdfLinesPrefilled/);
  // 28/12/2026: newest drafts first, so a new reader version reaches recent invoices before old backlog.
  const sweep = src.slice(src.indexOf('export async function prefillEmptyDraftsFromStoredPdf'));
  assert.match(sweep.slice(0, sweep.indexOf('let filled')), /ORDER BY m\."issueDate" DESC,m\."fetchedAt" DESC,m\."id" LIMIT/);
});
