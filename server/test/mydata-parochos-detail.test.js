import test from 'node:test';
import assert from 'node:assert/strict';
import {parochosDetailUrl, parseParochosDetailXml} from '../src/lib/mydata-parochos-detail.js';
import {prefillEmptyDraftsFromParochosDetail} from '../src/routes/commerce-mydata-inbox.js';

const KEY = '0123456789abcdef0123456789abcdef';
const stored = `<invoice><downloadingInvoiceUrl>https://srv2.parochos.gr/fd/${KEY}:2</downloadingInvoiceUrl><invoiceDetails><lineNumber>1</lineNumber><netValue>15.00</netValue><vatCategory>2</vatCategory><vatAmount>1.95</vatAmount></invoiceDetails></invoice>`;
const row = {mark: '400000000000001', issuerVat: '111111111', counterpartVat: '222222222', series: 'Κ', documentNumber: '10',
  invoiceType: '1.1', issueDate: '2026-12-11', totalNet: '15.00', totalVat: '1.95', totalGross: '16.95', rawPayload: {xml: stored}};
const line = (n, descr, qty, net, vat) => `<invoiceDetails><lineNumber>${n}</lineNumber><quantity>${qty}</quantity><measurementUnit>1</measurementUnit><itemDescr>${descr}</itemDescr><netValue>${net}</netValue><vatCategory>2</vatCategory><vatAmount>${vat}</vatAmount></invoiceDetails>`;
const detail = (over = {}) => {
  const v = {mark: row.mark, aa: '10', date: '2026-12-11', type: '1.1', net: '15.00', vat: '1.95', gross: '16.95', counterpart: '222222222',
    lines: line(1, 'ΠΙΤΑ ΔΟΚΙΜΗΣ', 4, '10.00', '1.30') + line(2, 'ΚΕΙΚ ΔΟΚΙΜΗΣ', 2, '5.00', '0.65'), ...over};
  return `\uFEFF<?xml version="1.0"?><InvoicesDoc xmlns="http://www.aade.gr/myDATA/invoice/v1.0"><invoice><mark>${v.mark}</mark><transmissionFailure>1</transmissionFailure>
<issuer><vatNumber>111111111</vatNumber></issuer><counterpart><vatNumber>${v.counterpart}</vatNumber></counterpart>
<invoiceHeader><series>Κ</series><aa>${v.aa}</aa><issueDate>${v.date}</issueDate><invoiceType>${v.type}</invoiceType><currency>EUR</currency></invoiceHeader>
${v.lines}<invoiceSummary><totalNetValue>${v.net}</totalNetValue><totalVatAmount>${v.vat}</totalVatAmount><totalGrossValue>${v.gross}</totalGrossValue></invoiceSummary></invoice></InvoicesDoc>`;
};

test('parochos: detailed XML URL only from a srv2.parochos.gr /fd/ link', () => {
  assert.equal(parochosDetailUrl(stored), 'https://srv2.parochos.gr/filedocument/GetInvoiceDocDetailed/01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(parochosDetailUrl(stored.replace('srv2.parochos.gr', 'srv2.parochos.gr.example.com')), null);
  assert.equal(parochosDetailUrl(stored.replace(':2<', '?x=1<')), null);
});

test('parochos: rows of the same invoice replace the aggregate', () => {
  const lines = parseParochosDetailXml(detail(), row);
  assert.deepEqual(lines.map(l => [l.description, l.quantity, l.netValue, l.vatAmount]), [['ΠΙΤΑ ΔΟΚΙΜΗΣ', 4, 10, 1.3], ['ΚΕΙΚ ΔΟΚΙΜΗΣ', 2, 5, 0.65]]);
});

test('parochos: anything different from the stored myDATA invoice is refused', () => {
  const variants = {
    mark: {mark: '400000000000002'}, number: {aa: '11'}, date: {date: '2026-12-12'}, type: {type: '5.2'}, counterpart: {counterpart: '333333333'},
    gross: {gross: '16.96'}, 'row sum': {lines: line(1, 'ΠΙΤΑ', 4, '10.00', '1.30') + line(2, 'ΚΕΙΚ', 2, '5.01', '0.64')},
    'no description': {lines: line(1, '', 4, '10.00', '1.30') + line(2, 'ΚΕΙΚ', 2, '5.00', '0.65')},
    'kg unit': {lines: line(1, 'ΠΙΤΑ', 4, '10.00', '1.30') + line(2, 'ΚΕΙΚ', 2, '5.00', '0.65').replace('<measurementUnit>1<', '<measurementUnit>2<')},
  };
  for (const [name, over] of Object.entries(variants)) assert.equal(parseParochosDetailXml(detail(over), row), null, name);
  assert.equal(parseParochosDetailXml(detail(), {...row, rawPayload: {xml: stored.replace('<vatCategory>2<', '<vatCategory>1<')}}), null, 'VAT category');
  assert.equal(parseParochosDetailXml('<html>viewer</html>', row), null, 'not XML');
  assert.equal(parseParochosDetailXml(detail().replace('</InvoicesDoc>', '<invoice></invoice></InvoicesDoc>'), row), null, 'two invoices');
});

test('parochos sweep: once per draft, up to 3 tries while the provider does not answer', async () => {
  const updates = [];
  const db = {
    $queryRaw: async () => [{inboxId: 'a', orderId: 'o1', attempts: 0}, {inboxId: 'b', orderId: 'o2', attempts: 2}, {inboxId: 'c', orderId: 'o3', attempts: 0}, {inboxId: 'd', orderId: 'o4', attempts: 0}],
    $executeRaw: async (strings, ...values) => {updates.push(values)},
  };
  const results = {o1: {lineCount: 24}, o2: {lineCount: 0, transient: true}, o3: {lineCount: 0, transient: true}};
  const prefill = async (_db, {orderId}) => {if (orderId === 'o4') throw Object.assign(new Error('lock'), {status: 500}); return results[orderId]};
  const req = {license: {activeModules: ['INVENTORY']}, user: {companyId: 'c', id: 'u'}};
  assert.equal(await prefillEmptyDraftsFromParochosDetail(db, req, 's', {prefill}), 1);
  // [attempts, done, companyId, storeId, inboxId]; a database error (o4) leaves the draft untouched.
  assert.deepEqual(updates.map(v => [v[4], v[0], v[1]]), [['a', 1, true], ['b', 3, true], ['c', 1, false]]);
  assert.equal(await prefillEmptyDraftsFromParochosDetail(db, {...req, license: {activeModules: []}}, 's', {prefill}), 0);
});
