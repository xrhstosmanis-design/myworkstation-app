import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {createHash} from 'node:crypto';
import {createInvoicePassRouter, batchInput, invoicePassRelease, invoicePassStores} from '../src/routes/invoice-pass.js';

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' && ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
const invoice = (Number = '101', extra = {}) => ({Afm: '123456789', Label: 'ΠΡΟΜΗΘΕΥΤΗΣ ΔΟΚΙΜΗΣ', Number, Date: '01/12/2026', Net: 10.3, Vat: 1.34, Gross: 11.64,
  Lines: [{Name: 'ΕΙΔΟΣ Α', Barcodes: ['5200000000001'], Qty: 2, Total: 10.1, Code: 'A1', VatRate: 13}, {Name: 'ΕΙΔΟΣ Β', Barcodes: ['5200000000002'], Qty: 1, Total: 0.2, NoSale: true}], ...extra});

test('batch rules: totals, dates, duplicates and unknown fields are refused; only ΚΑΤ by default', () => {
  assert.equal(batchInput.safeParse({invoices: [invoice()]}).success, true);
  for (const bad of [invoice('1', {Net: 10}), invoice('1', {Gross: 12}), invoice('1', {Date: '31/02/2026'}), invoice('1', {Pay: true}), invoice('1', {Lines: []}), invoice('Α1')])
    assert.equal(batchInput.safeParse({invoices: [bad]}).success, false);
  assert.equal(batchInput.safeParse({invoices: [invoice(), invoice()]}).success, false);
  assert.deepEqual([...invoicePassStores(undefined)], ['kat-store']); assert.equal(invoicePassStores('').size, 0);
});

test('release: the three program files of this server revision, Windows encoding, matching hashes', () => {
  const {version, files} = invoicePassRelease();
  assert.match(version, /^\d+\.\d+$/); assert.deepEqual(files.map(f => f.name), ['InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1']);
  for (const f of files) {
    const bytes = Buffer.from(f.content, 'base64'), text = bytes.toString('utf8');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256);
    assert.equal(text.lastIndexOf('\ufeff'), 0); assert.doesNotMatch(text, /[^\r]\n/);
  }
  assert.match(Buffer.from(files[2].content, 'base64').toString('utf8'), new RegExp(`IpVersion = '${version}'`));
});

test('InvoicePass over HTTP/PG: pairing once, own store only, one runner, repeatable result', {skip: !isolated()}, async () => {
  const {PrismaClient} = await import('@prisma/client'), admin = new PrismaClient(), schema = 'invoicepass_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('schema', schema);
  const db = new PrismaClient({datasources: {db: {url: url.href}}}); let server;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe(`CREATE TABLE "Company"("id" text PRIMARY KEY,"active" boolean)`);
    await db.$executeRawUnsafe(`CREATE TABLE "Store"("id" text PRIMARY KEY,"name" text,"companyId" text,"active" boolean)`);
    await db.$executeRaw`INSERT INTO "Company" VALUES ('a',true),('b',true)`;
    await db.$executeRaw`INSERT INTO "Store" VALUES ('kat','ΚΑΤ','a',true),('other','ΑΛΛΟ','a',true),('foreign','ΞΕΝΟ','b',true)`;
    const users = {owner: {id: 'u1', role: 'OWNER', companyId: 'a'}, foreign: {id: 'u2', role: 'OWNER', companyId: 'b'}, manager: {id: 'u3', role: 'MANAGER', companyId: 'a', storeId: 'kat'},
      staff: {id: 'u4', role: 'OWNER', companyId: 'a', staffAccess: true}, pos: {id: 'u5', role: 'OWNER', companyId: 'a', tokenType: 'STORE_OPERATOR'}, root: {id: 'u6', role: 'SUPER_ADMIN'}};
    const authenticate = (req, res, next) => {req.user = users[req.get('x-user')]; return req.user ? next() : res.sendStatus(401);};
    const names = {kat: 'ΚΑΤ', other: 'ΑΛΛΟ', foreign: 'ΞΕΝΟ'}, company = {kat: 'a', other: 'a', foreign: 'b'};
    const wrapped = new Proxy(db, {get: (t, k) => k === 'store' ? {findFirst: async ({where}) => names[where.id] ? {id: where.id, companyId: company[where.id], name: names[where.id]} : null,
      findUnique: async ({where}) => ({name: names[where.id]})} : typeof t[k] === 'function' ? t[k].bind(t) : t[k]});
    const app = express(); app.use(express.json()); app.use('/ip', createInvoicePassRouter({db: wrapped, authenticate, stores: () => new Set(['kat', 'foreign'])}));
    app.use((error, _req, res, _next) => res.status(500).json({error: error.message}));
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const call = async (method, path, {user, token, body} = {}) => {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/ip${path}`, {method, headers: {'content-type': 'application/json', ...(user ? {'x-user': user} : {}), ...(token ? {authorization: `Bearer ${token}`} : {})}, body: body ? JSON.stringify(body) : undefined});
      return {status: r.status, data: await r.json().catch(() => null)};
    };
    for (const user of ['manager', 'staff', 'pos']) assert.equal((await call('GET', '/stores/kat/overview', {user})).status, 403);
    assert.equal((await call('GET', '/stores/kat/overview')).status, 401);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'foreign'})).status, 404);
    assert.equal((await call('GET', '/stores/other/overview', {user: 'owner'})).status, 404);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'root'})).status, 200);

    const pair = async name => {
      const d = await call('POST', '/stores/kat/devices', {user: 'owner', body: {name}}); assert.equal(d.status, 201);
      const p = await call('POST', '/device/pair', {body: {code: d.data.pairingCode.toLowerCase()}}); assert.equal(p.status, 200); assert.equal(p.data.store, 'ΚΑΤ');
      assert.equal((await call('POST', '/device/pair', {body: {code: d.data.pairingCode}})).status, 410);
      return {id: d.data.deviceId, token: p.data.deviceToken};
    };
    const one = await pair('Laptop'), two = await pair('Γραφείο');
    assert.equal((await call('POST', '/device/next', {token: 'A'.repeat(43)})).status, 401);
    assert.equal((await call('POST', '/device/next', {token: one.token, body: {version: '1'}})).data.batch, null);

    assert.equal((await call('POST', '/device/update')).status, 401);
    const update = await call('POST', '/device/update', {token: one.token, body: {version: '1'}});
    assert.equal(update.status, 200); assert.deepEqual(update.data, invoicePassRelease());
    assert.equal((await call('POST', '/device/next', {token: one.token, body: {version: '1'}})).data.latest, update.data.version);

    // Διάβασμα από το Kiosk Manager: ένα κάθε φορά, δικό του κατάστημα, σελίδες και αναζήτηση
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'manager', body: {what: ['items']}})).status, 403);
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['payments']}})).status, 400);
    const ask = await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['items', 'history']}}); assert.equal(ask.status, 201); assert.deepEqual(ask.data.what, ['history', 'items']);
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['items']}})).status, 409);
    assert.deepEqual((await call('POST', '/device/next', {token: one.token})).data.read, {readId: ask.data.readId, status: 'READY', what: 'history,items'});
    const read = `/device/reads/${ask.data.readId}`, data = {items: {cols: ['ID', 'Περιγραφή'], rows: [['1', 'ΝΕΡΌ 500ML'], ['2', 'Κεφίρ φράουλα'], ['3', 'Κεφίρ']]}};
    assert.equal((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x', data}})).status, 409);
    assert.equal((await call('POST', read + '/start', {token: one.token})).status, 200);
    assert.equal((await call('POST', read + '/start', {token: two.token})).status, 409);
    assert.equal((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x', data: {items: {cols: ['ID'], rows: [['1', '2']]}}}})).status, 400);
    assert.deepEqual((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x\u0000', data}})).data, {ok: true, counts: {items: 3}});
    const page = async query => (await call('GET', `/stores/kat/reads/${ask.data.readId}?${new URLSearchParams(query)}`, {user: 'owner'})).data;
    assert.deepEqual((await page({set: 'items', q: 'ΚΕΦΙΡ φραουλα'})).rows, [['2', 'Κεφίρ φράουλα']]);
    const p2 = await page({set: 'items', offset: 1, limit: 1, cols: 'Περιγραφή|ΑΛΛΟ'}); assert.deepEqual([p2.total, p2.cols, p2.rows], [3, ['Περιγραφή'], [['Κεφίρ φράουλα']]]);
    assert.equal((await call('GET', `/stores/kat/reads/${ask.data.readId}?set=history`, {user: 'owner'})).status, 404);
    assert.equal((await call('GET', `/stores/foreign/reads/${ask.data.readId}`, {user: 'foreign'})).status, 404);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'owner'})).data.reads[0].status, 'DONE');
    assert.equal((await call('POST', '/device/next', {token: one.token})).data.read, null);

    const sent = await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice(), invoice('102')], fix: [{Name: 'Χ', Bad: '1 A1', Good: '1'}]}});
    assert.equal(sent.status, 201); assert.equal(sent.data.gross, 23.28);
    assert.equal((await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('102')]}})).status, 409);
    assert.equal((await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('103', {Net: 1})]}})).status, 400);
    const next = await call('POST', '/device/next', {token: one.token, body: {version: '1'}});
    assert.equal(next.data.batch.Invoices.length, 2); assert.equal(next.data.batch.Fix[0].Good, '1'); assert.equal(next.data.batch.status, 'READY');
    const path = `/device/batches/${sent.data.batchId}`;
    assert.equal((await call('POST', path + '/result', {token: one.token, body: {done: 2, log: 'x'}})).status, 409);
    const starts = await Promise.all([one, two].map(d => call('POST', path + '/start', {token: d.token})));
    assert.deepEqual(starts.map(s => s.status).sort(), [200, 409]);
    const [mine, theirs] = starts[0].status === 200 ? [one, two] : [two, one];
    assert.equal((await call('POST', path + '/start', {token: mine.token})).status, 200);
    assert.equal((await call('POST', '/device/next', {token: theirs.token})).data.batch, null);
    assert.equal((await call('POST', '/device/next', {token: mine.token})).data.batch.status, 'RUNNING');
    assert.equal((await call('POST', `/stores/kat/batches/${sent.data.batchId}/cancel`, {user: 'owner'})).status, 409);
    assert.equal((await call('POST', path + '/result', {token: theirs.token, body: {done: 2, log: 'x'}})).status, 409);
    assert.equal((await call('POST', path + '/result', {token: mine.token, body: {done: 1, log: 'ΣΤΗΝ ΑΚΡΗ: 1'}})).status, 200);
    assert.equal((await call('GET', `/stores/kat/batches/${sent.data.batchId}`, {user: 'owner'})).data.status, 'PARTIAL');
    assert.equal((await call('POST', path + '/result', {token: mine.token, body: {done: 2, log: 'όλα'}})).status, 200);
    const detail = await call('GET', `/stores/kat/batches/${sent.data.batchId}`, {user: 'owner'});
    assert.equal(detail.data.status, 'DONE'); assert.equal(detail.data.log, 'όλα'); assert.equal(detail.data.invoices[0].number, '101');
    assert.equal((await call('POST', path + '/start', {token: mine.token})).status, 409);

    const second = await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('104')]}});
    assert.equal((await call('POST', `/stores/kat/batches/${second.data.batchId}/cancel`, {user: 'owner'})).status, 200);
    assert.equal((await call('POST', '/device/next', {token: one.token})).data.batch, null);
    await call('POST', `/stores/kat/devices/${one.id}/revoke`, {user: 'owner'});
    assert.equal((await call('POST', '/device/next', {token: one.token})).status, 401);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'owner'})).data.devices.length, 1);
  } finally {
    server?.close(); await db.$disconnect(); await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.$disconnect();
  }
});
