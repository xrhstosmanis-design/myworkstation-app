import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createPaymentRecordingCore, parsePaymentRecording, PAYMENT_RECORDING_SCOPE} from '../src/integrations/chatgpt-workstation/payment-recording-core.js';
import {createPaymentRecordingRepository} from '../src/integrations/chatgpt-workstation/payment-recording-repository.js';

const copy = v => structuredClone(v);
const input = () => ({companyId: 'company-a', storeId: 'store-a', supplierId: 'supplier-a',
  paymentMethod: 'BANK_TRANSFER', paidAt: '2026-12-15T10:00:00.000Z', amountCents: 1650,
  allocations: [{purchaseDocumentId: 'invoice-b', amountCents: 650}, {purchaseDocumentId: 'invoice-a', amountCents: 1000}],
  paymentReference: 'LAB-BANK-REFERENCE-001', proofFileId: 'private-proof-a'});
function memoryRepository() {
  const rows = new Map();
  return {rows, async create(r) {rows.set(r.id, copy(r));}, async get(id) {return copy(rows.get(id));},
    async claim(id, digest, now) {const r = rows.get(id); if (!r || r.state !== 'PREPARED' || r.confirmationDigest !== digest || r.expiresAt <= now) return false; r.state = 'EXECUTING'; return true;},
    async finish(id, receipt) {const r = rows.get(id);r.receipt = copy(receipt);r.state = 'RECORDED';},
    async markUnknown(id) {const r = rows.get(id);if (r.state === 'EXECUTING') r.state = 'UNKNOWN';},
    async markStale(id) {const r = rows.get(id);if (r.state === 'PREPARED') r.state = 'STALE';}};
}
function fixture(repository = memoryRepository()) {
  const f = {time: Date.parse('2026-12-15T12:00:00.000Z'), allowed: true, version: 'a'.repeat(64), calls: 0,
    ledger: new Map(), grant: {actorKind: 'OWNER', actorId: 'owner-a', sessionId: 'session-a', sessionVersion: 1,
      grantId: 'write-grant-a', companyId: 'company-a', storeId: 'store-a', scope: PAYMENT_RECORDING_SCOPE,
      expiresAt: Date.parse('2026-12-15T13:00:00.000Z')}};
  f.repository = repository;
  f.native = {
    async verify() {if (!f.allowed) throw Error('Native grant revoked');},
    async prepare(g, i) {await this.verify();return {...i, version: f.version, nativeOperationAuthorized: true,
      proofDigest: 'b'.repeat(64), storeName: 'Synthetic LAB store', supplierName: 'Synthetic LAB supplier'};},
    async reconcile(g, row) {await this.verify();const receipt = f.ledger.get(row.idempotencyKey);if (receipt && receipt.inputDigest !== row.inputDigest) throw Error('Reference already used with different content');return copy(receipt);},
    async record(g, row) {await this.verify();f.calls++;const receipt = {transactionId: 'native-transaction-a', settlementId: 'native-settlement-a', idempotencyKey: row.idempotencyKey, inputDigest: row.inputDigest};f.ledger.set(row.idempotencyKey, receipt);return copy(receipt);},
  };
  const consumed = new Set();
  f.confirmations = {async verify(a) {if (a.receipt !== 'p'.repeat(43) || consumed.has(a.intentId)) throw Error('Explicit native confirmation required');},
    async consume(a) {await this.verify(a);consumed.add(a.intentId);}};
  f.newCore = () => createPaymentRecordingCore({repository, native: f.native, confirmations: f.confirmations, now: () => f.time, authorize: async () => copy(f.grant)});
  f.core = f.newCore();
  f.confirm = p => ({intentId: p.intentId, confirmationDigest: p.confirmationDigest, approvalReceipt: 'p'.repeat(43)});
  return f;
}
test('payment input uses exact cents, explicit store, proof and unique allocations; never transfers money', async () => {
  const parsed = parsePaymentRecording(input());
  assert.deepEqual(parsed.allocations.map(a => a.purchaseDocumentId), ['invoice-a', 'invoice-b']);
  for (const patch of [{amountCents: 16.5}, {amountCents: 0}, {amountCents: 1651}, {paymentMethod: 'WIRE_SEND'}, {paymentMethod: 'CASH_SHIFT'},
    {proofFileId: 'https://external.test/proof'}, {paidAt: '2026-02-30T10:00:00.000Z'}, {paidAt: '2026-12-15'},
    {paymentReference: '  bank-ref '}, {allocations: []}, {allocations: [input().allocations[0], input().allocations[0]]}, {role: 'OWNER'}]) {
    assert.throws(() => parsePaymentRecording({...input(), ...patch}));
  }
  const f = fixture(), preview = await f.core.prepare('write-token', input());
  assert.equal(preview.sendsMoney, false);assert.equal(f.calls, 0);assert.equal(f.ledger.size, 0);
  assert.equal(preview.amountCents, 1650);assert.equal(preview.supplierId, 'supplier-a');
});
test('read-only OAuth, implicit Partner profile, manager and foreign store never authorize a write intent', async () => {
  for (const patch of [{scope: 'mws:read'}, {scope: 'mws:read mws:payments:record'}, {actorKind: 'MANAGER'}, {actorKind: 'SUPER_ADMIN'},
    {storeId: 'foreign'}, {companyId: 'foreign'}, {sessionId: null}, {sessionVersion: -1}, {expiresAt: 0}]) {
    const f = fixture();Object.assign(f.grant, patch);await assert.rejects(f.core.prepare('token', input()));assert.equal(f.calls, 0);
  }
  const f = fixture();f.grant.actorKind = 'PARTNER';f.allowed = false;
  await assert.rejects(f.core.prepare('token', input()));assert.equal(f.repository.rows.size, 0);
});
test('exact explicit confirmation records once; retry and new process return persisted original receipt', async () => {
  const f = fixture(), p = await f.core.prepare('token', input());
  for (const patch of [{confirmed: true}, {approvalReceipt: 'forged'}, {approvalReceipt: 'x'.repeat(43)}, {confirmationDigest: 'c'.repeat(64)}, {amountCents: 1651}]) {
    await assert.rejects(f.core.confirm('token', {...f.confirm(p), ...patch}));assert.equal(f.calls, 0);
  }
  const first = await f.core.confirm('token', f.confirm(p));assert.equal(first.recorded, true);assert.equal(first.sendsMoney, false);
  assert.deepEqual(await f.newCore().confirm('token', f.confirm(p)), first);assert.equal(f.calls, 1);assert.equal(f.ledger.size, 1);
});
test('confirmed intent is bound to original actor, session, grant and role even under the same company/store', async () => {
  for (const patch of [{actorId: 'owner-b'}, {sessionId: 'new-session'}, {sessionVersion: 2}, {grantId: 'new-grant'}, {actorKind: 'PARTNER'}]) {
    const f = fixture(), p = await f.core.prepare('token', input());Object.assign(f.grant, patch);
    await assert.rejects(f.core.confirm('token', f.confirm(p)));assert.equal(f.calls, 0);
  }
});
test('changed native version, proof or permission invalidates preview without a financial effect', async () => {
  const f = fixture(), p = await f.core.prepare('token', input());f.version = 'c'.repeat(64);
  await assert.rejects(f.core.confirm('token', f.confirm(p)), {code: 'MWS_PAYMENT_PREVIEW_CHANGED'});assert.equal(f.calls, 0);
  assert.equal(f.repository.rows.get(p.intentId).state, 'STALE');
  const g = fixture(), q = await g.core.prepare('token', input());g.allowed = false;
  await assert.rejects(g.core.confirm('token', g.confirm(q)));assert.equal(g.calls, 0);
});
test('expiry is rechecked after native preparation and never extends original grant lifetime', async () => {
  const f = fixture();f.grant.expiresAt = f.time + 1000;const p = await f.core.prepare('token', input());assert.equal(p.expiresAt, f.time + 1000);
  f.time += 1001;await assert.rejects(f.core.confirm('token', f.confirm(p)));assert.equal(f.calls, 0);
  const g = fixture(), q = await g.core.prepare('token', input()), prepare = g.native.prepare;
  g.native.prepare = async (...a) => {const result = await prepare.apply(g.native, a);g.time += 300001;return result;};
  await assert.rejects(g.core.confirm('token', g.confirm(q)));assert.equal(g.calls, 0);
});
test('concurrent confirmations invoke the native writer at most once', async () => {
  const f = fixture(), p = await f.core.prepare('token', input());
  const results = await Promise.allSettled(Array.from({length: 12}, () => f.core.confirm('token', f.confirm(p))));
  assert.ok(results.some(r => r.status === 'fulfilled'));assert.equal(f.calls, 1);assert.equal(f.ledger.size, 1);
});
test('lost response after native commit reconciles receipt on retry without repeating payment', async () => {
  const f = fixture(), p = await f.core.prepare('token', input()), record = f.native.record;
  f.native.record = async (...a) => {await record.apply(f.native, a);throw Error('Network response lost');};
  await assert.rejects(f.core.confirm('token', f.confirm(p)), {code: 'MWS_PAYMENT_RECONCILIATION_REQUIRED'});
  assert.equal(f.repository.rows.get(p.intentId).state, 'UNKNOWN');assert.equal(f.calls, 1);
  const receipt = await f.newCore().confirm('token', f.confirm(p));assert.equal(receipt.recorded, true);assert.equal(f.calls, 1);
});
test('unknown outcome with no receipt never resubmits; same reference cannot acquire a fresh native key', async () => {
  const f = fixture(), p = await f.core.prepare('token', input());f.native.record = async () => {f.calls++;throw Error('Unknown');};
  await assert.rejects(f.core.confirm('token', f.confirm(p)));await assert.rejects(f.newCore().confirm('token', f.confirm(p)));assert.equal(f.calls, 1);
  const g = fixture(), q = await g.core.prepare('token', input());await g.core.confirm('token', g.confirm(q));
  const r = await g.newCore().prepare('token', input());await g.core.confirm('token', g.confirm(r));assert.equal(g.calls, 1);
  const changed = input();changed.amountCents = 1700;changed.allocations[0].amountCents += 50;
  const s = await g.core.prepare('token', changed);await assert.rejects(g.core.confirm('token', g.confirm(s)));assert.equal(g.calls, 1);
});
test('native adapter cannot add a hidden bearer or mutate the confirmed payment plan', async () => {
  const f = fixture(), prepare = f.native.prepare;
  f.native.prepare = async (...args) => ({...await prepare.apply(f.native, args), authorization: 'Bearer fixture-private'});
  await assert.rejects(f.core.prepare('token', input()));assert.equal(f.repository.rows.size, 0);
  const g = fixture(), original = g.native.prepare;
  g.native.prepare = async (...args) => ({...await original.apply(g.native, args), amountCents: 1});
  await assert.rejects(g.core.prepare('token', input()));assert.equal(g.calls, 0);
});
test('recorded receipts remain protected by native permission rechecks', async () => {
  const f = fixture(), p = await f.core.prepare('token', input());await f.core.confirm('token', f.confirm(p));f.allowed = false;
  await assert.rejects(f.core.confirm('token', f.confirm(p)));assert.equal(f.calls, 1);
});

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL);return process.env.NODE_ENV === 'test' &&
  ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
test('actual isolated PostgreSQL persists claim/receipt across coordinators; no native business table is touched', {skip: !isolated()}, async () => {
  const {PrismaClient} = await import('@prisma/client');const db = new PrismaClient();
  try {
    const sql = readFileSync(new URL('../prisma/chatgpt-payment-intents.proposed.sql', import.meta.url), 'utf8');
    assert.doesNotMatch(sql, /\b(?:ALTER|DROP|TRUNCATE|UPDATE|DELETE)\b/i);
    for (const statement of sql.split(';').map(s => s.trim()).filter(Boolean)) await db.$executeRawUnsafe(statement);
    const repository = createPaymentRecordingRepository(db), f = fixture(repository), p = await f.core.prepare('token', input());
    const results = await Promise.allSettled(Array.from({length: 10}, () => f.newCore().confirm('token', f.confirm(p))));
    assert.ok(results.some(r => r.status === 'fulfilled'));assert.equal(f.calls, 1);
    const original = results.find(r => r.status === 'fulfilled').value;
    assert.deepEqual(await f.newCore().confirm('token', f.confirm(p)), original);
    const stored = await repository.get(p.intentId);assert.equal(stored.state, 'RECORDED');
    await repository.markUnknown(p.intentId);assert.equal((await repository.get(p.intentId)).state, 'RECORDED');
    const g = fixture(repository), q = await g.core.prepare('token', input());
    assert.equal(await repository.claim(q.intentId, q.confirmationDigest, g.time), true);
    await assert.rejects(g.newCore().confirm('token', g.confirm(q)), {code: 'MWS_PAYMENT_RECONCILIATION_REQUIRED'});assert.equal(g.calls, 0);
    const h = fixture(repository), r = await h.core.prepare('token', input());
    assert.equal(await repository.claim(r.intentId, r.confirmationDigest, h.time + 300001), false);
  } finally {await db.$disconnect();}
});
