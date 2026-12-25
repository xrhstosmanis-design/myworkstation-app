import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sameNumber, matchDocuments, reconcileMonth, monthRange} from '../src/services/supplier-reconciliation.js';

test('26/12: invoice numbers match across series/prefix differences', () => {
  assert.equal(sameNumber('ΤΔΑ1565510', 'ΤΔΑ15 65510'), true);
  assert.equal(sameNumber('00ΤΔΓ 16295', '16295'), true);
  assert.equal(sameNumber('0 38467223709564', '38467223709564'), true);
  assert.equal(sameNumber('Α 004547', '4547'), true);
  assert.equal(sameNumber('21-ΤΔΑ 8664', '8665'), false);
  assert.equal(sameNumber('12', '112'), false);
});

const D = s => new Date(s + 'T10:00:00Z');
test('26/12: matching by link, then number, then amount+date; credits count negative', () => {
  const mydata = [
    {id: 'm1', vat: '1', number: 'A 100', date: D('2026-12-03'), gross: 50, linkedDocumentId: 'd9'},
    {id: 'm2', vat: '1', number: 'A 101', date: D('2026-12-05'), gross: 20},
    {id: 'm3', vat: '2', number: 'X 7', date: D('2026-12-10'), gross: 75.18},
    {id: 'm4', vat: '1', number: 'A 102', date: D('2026-12-12'), gross: 30},
    {id: 'm5', vat: '3', number: 'K 5', date: D('2026-12-15'), gross: 39.86, credit: true},
  ];
  const mws = [
    {id: 'd9', vat: '1', number: 'zzz', date: D('2026-12-20'), gross: 50},
    {id: 'd2', vat: '1', number: '101', date: D('2026-12-05'), gross: 21},
    {id: 'd3', vat: null, number: '0 1549196122026', date: D('2026-12-16'), gross: 75.18},
    {id: 'd4', vat: '1', number: '555', date: D('2026-12-28'), gross: 12},
    {id: 'dOld', vat: '1', number: '90', date: D('2026-12-24'), gross: 60},
  ];
  const old = [{id: 'mOld', vat: '1', number: 'A 90', date: D('2026-10-06'), gross: 60}];
  const mm = matchDocuments([...mydata, ...old], mws);
  assert.deepEqual(mm.pairs.map(p => `${p.m.id}-${p.d.id}-${p.how}`).sort(), ['m1-d9-LINK', 'm2-d2-NUMBER', 'm3-d3-AMOUNT_DATE', 'mOld-dOld-NUMBER'].sort());
  const {from, to} = monthRange('2026-12');
  const r = reconcileMonth({mydata: [...mydata, ...old], mws, from, to, suppliers: [{id: 's1', name: 'ΑΛΦΑ', vat: '1'}, {id: 's3', name: 'LOVE', vat: '3'}]});
  const alfa = r.items.find(i => i.vat === '1');
  assert.deepEqual(alfa.missingInMws.map(x => x.number), ['A 102']);
  assert.deepEqual(alfa.notInMydata.map(x => x.number), ['555']);   // το παλιό τιμολόγιο Οκτωβρίου δεν φαίνεται ως λάθος
  assert.deepEqual(alfa.amountDiffs, [{number: '101', mydataGross: 20, mwsGross: 21, difference: 1}]);
  const love = r.items.find(i => i.vat === '3');
  assert.equal(love.mydataGross, -39.86);
  assert.equal(love.missingInMws.length, 1);
  assert.equal(r.withIssues, 2);
});

test('26/12: month range is Athens local time', () => {
  const {from, to} = monthRange('2026-12');
  assert.equal(from.toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(to.toISOString(), '2026-12-31T22:00:00.000Z');
  assert.equal(monthRange('2026-07').from.toISOString(), '2026-06-30T21:00:00.000Z');
  assert.throws(() => monthRange('2026-13'));
});

test('26/12: supplier reconciliation wired (owner-only route, read-only Claude tool)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/supplier-reconciliation",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createSupplierReconciliationHandler\(\)\)/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/tools.js', import.meta.url), 'utf8'), /\.\.\.supplierReconciliationTools[,\]]/);
});

import {emailsFromText, pickSupplierEmails} from '../src/services/supplier-reconciliation.js';
test('26/12: supplier email candidates come from invoice text; shared provider emails are excluded', () => {
  assert.deepEqual(emailsFromText('Τηλ 210 e-mail: Lianoschr1@Gmail.com. noreply@epsilon.gr ΑΦΜ'), ['lianoschr1@gmail.com']);
  const rows = [
    {supplierId: 's1', supplierName: 'Α', rawText: 'orders@alfa.gr info@edps.gr'},
    {supplierId: 's1', supplierName: 'Α', rawText: 'orders@alfa.gr'},
    {supplierId: 's2', supplierName: 'Β', rawText: 'info@edps.gr'},
  ];
  assert.deepEqual(pickSupplierEmails(rows), [{supplierId: 's1', supplierName: 'Α', candidates: [{email: 'orders@alfa.gr', invoices: 2}]}]);
});

test('26/12: supplier emails tools: read candidates, prepare + confirm (never overwrite)', () => {
  const src = readFileSync(new URL('../src/integrations/claude-workstation/supplier-reconciliation-tools.js', import.meta.url), 'utf8');
  assert.match(src, /name: 'mws_supplier_email_candidates'/);
  assert.match(src, /name: 'mws_prepare_supplier_emails'/);
  assert.match(src, /action: 'SET_SUPPLIER_EMAILS'/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/write-tools.js', import.meta.url), 'utf8'), /supplierReconciliationConfirm\[item\.action\]/);
  assert.match(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), /"\/api\/commerce\/supplier-email-candidates",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createSupplierEmailCandidatesHandler\(\)/);
});
