import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {supplierInvoiceTotals} from '../src/lib/supplier-invoice-totals.js';
import {sameNumberReceiptForReview} from '../src/lib/invoice-common-draft.js';
import {creditNoteGaps} from '../src/services/missing-credit-notes.js';
import {readinessEmail, readinessFingerprint, cardChangeNeed} from '../src/services/invoice-readiness.js';
import {readSupplierCardChanges} from '../src/services/supplier-card-changes.js';
import {splitOffers} from '../src/services/cheaper-supplier.js';
import {sizeMismatch, unrelatedCard, betterCard, isOfferLine} from '../../shared/invoice-card-mismatch.mjs';
import {cardChangeWarningText} from '../../client/src/lib/invoice-margin-warnings.js';

test('26/12 #1: totals count approved documents once and subtract credit notes', () => {
  const row = (status, documentType, totalGross, extra = {}) => ({status, documentType, totalGross, totalNet: totalGross, totalVat: 0, ...extra});
  const t = supplierInvoiceTotals([row('APPROVED', 'INVOICE', 100), row('DRAFT', 'INVOICE', 100, {postedCopy: true}), row('APPROVED', 'CREDIT_NOTE', 30),
    row('APPROVED', 'CREDIT_NOTE', -5), row('CANCELLED', 'CREDIT_NOTE', 9), row('ARCHIVED', 'INVOICE', 9), row('MERGED', 'INVOICE', 9), row('DRAFT', 'INVOICE', 40), row('DRAFT', 'CREDIT_NOTE', 10)]);
  assert.deepEqual(t, {count: 9, net: 65, vat: 0, gross: 65, approvedCount: 3, pendingCount: 2, pendingGross: 30});
});

test('26/12 #2: myDATA credit notes missing or cancelled in the program', () => {
  const m = (documentNumber, totalGross, issueDate = '2026-11-17', issuerVat = '081565488') => ({documentNumber, totalGross, issueDate, issuerVat, series: '00ΠΔΓ', mark: 'm' + documentNumber});
  const d = (documentNumber, totalGross, status, supplierTaxId = '081565488', documentDate = '2026-11-17') => ({documentNumber, totalGross, status, supplierTaxId, documentDate});
  const gaps = creditNoteGaps([m('4436', 57.71), m('1242', 134.06), m('4980', 27.24), m('5161', 26.4), m('77', 12), m('88', 30), m('89', 30, '2026-11-19'), m('90', 15)],
    [d('1242', 134.06, 'CANCELLED'), d('4980', 27.24, 'APPROVED'), d('00ΠΔΓ 005161', 26.4, 'APPROVED', null), d(null, 12, 'APPROVED'), d('89', 30, 'APPROVED', '081565488', '2026-11-19'), d('90', 15, 'DRAFT')]);
  assert.deepEqual(gaps.map(g => [g.invoiceNumber, g.code]), [['00ΠΔΓ 4436', 'MISSING'], ['00ΠΔΓ 1242', 'CANCELLED'], ['00ΠΔΓ 88', 'MISSING']]);
  const r = {ready: [], needs: [], pending: [], credits: gaps, readyGross: 0, unmatchedCodes: []};
  const {text} = readinessEmail({storeName: 'ΔΙΑΔΟΧΟΥ', date: '26/12/2026', r});
  assert.match(text, /Πιστωτικά του myDATA που δεν μετρούν στο πρόγραμμα \(3 · 221,77 €\)/);
  assert.match(text, /00ΠΔΓ 1242 της 17\/11\/2026 \(134,06 €\) — ακυρωμένο στο πρόγραμμα/);
  assert.notEqual(readinessFingerprint(r), readinessFingerprint({ready: [], needs: []}));
  assert.equal(readinessFingerprint({ready: [], needs: [], credits: []}), readinessFingerprint({ready: [], needs: []}));
});

test('26/12 #4: same number, day, type and amount is reviewed across supplier cards and series readings', () => {
  const a = {documentNumber: 'ΤΛΔΑ 37599', documentDate: '2026-10-13', documentType: 'INVOICE', totalGross: 37.2};
  assert.equal(sameNumberReceiptForReview(a, {...a, documentNumber: '37599', totalGross: 37.24}), true);
  for (const patch of [{documentNumber: '37598'}, {documentDate: '2026-10-14'}, {documentType: 'CREDIT_NOTE'}, {totalGross: 37.3}, {totalGross: 0}])
    assert.equal(sameNumberReceiptForReview(a, {...a, ...patch}), false, JSON.stringify(patch));
  for (const [x, y] of [['ΤΛΔΑ0037599', 'ΤΛΑ 37599'], ['01 166478', '166478'], ['ΤΔΑ 6305', '6305']])
    assert.equal(sameNumberReceiptForReview({...a, documentNumber: x}, {...a, documentNumber: y}), true, x);
  assert.equal(sameNumberReceiptForReview({...a, documentNumber: '505 17113'}, {...a, documentNumber: '506 17113'}), false);
  assert.equal(sameNumberReceiptForReview({...a, documentNumber: 'Α 105'}, {...a, documentNumber: '105'}), false);
});

test('26/12 #5: wrong size or unrelated card is flagged, normal spellings are not', () => {
  assert.deepEqual(sizeMismatch('ΞΙΝΟ ΝΕΡΟ 12Χ0,75 OW', 'ΞΥΝΟ ΝΕΡΟ ΦΛΩΡΙΝΑΣ 250ml'), {invoice: 750, card: 250});
  assert.equal(sizeMismatch('ΞΙΝΟ ΝΕΡΟ 24Χ0,25 OW', 'ΞΥΝΟ ΝΕΡΟ ΦΛΩΡΙΝΑΣ 250ml'), null);
  assert.equal(sizeMismatch('COCA COLA 330ML', 'COCA COLA 33ML'), null);
  assert.equal(sizeMismatch('AMSTEL 0,5LTx4Pack', 'AMSTEL 500ML'), null);
  assert.equal(unrelatedCard('HEINEKEN 0,5LT MULTIPACK ΚΟΥΤΙ', 'HEINEKEN ΚΟΥΤΙ 500ML'), false);
  assert.equal(unrelatedCard('HEINEKEN 0,5LT MULTIPACK ΚΟΥΤΙ', 'ΑΛΦΑ ΚΟΥΤΙ 500ML'), true);
  assert.equal(betterCard('HEINEKEN 0,5LT MULTIPACK ΚΟΥΤΙ', {id: 'a', name: 'ΑΛΦΑ ΚΟΥΤΙ 500ML'}, [{id: 'f', name: 'FIX ΚΟΥΤΙ 500ML'}, {id: 'h', name: 'HEINEKEN KOYTI 500ML'}]).id, 'h');
});

test('26/12 #5: mismatches use the existing warning, stay quiet once accepted', async () => {
  const lines = [{id: 'l1', productId: 'alfa', supplierCode: 'H1', description: 'HEINEKEN 0,5LT MULTIPACK ΚΟΥΤΙ', productName: 'ΑΛΦΑ ΚΟΥΤΙ 500ML'},
    {id: 'l2', productId: 'xino', supplierCode: '', description: 'ΞΙΝΟ ΝΕΡΟ 12Χ0,75 OW', productName: 'ΞΥΝΟ ΝΕΡΟ ΦΛΩΡΙΝΑΣ 250ml'}, {id: 'l3', productId: 'fix', supplierCode: 'F', description: 'FIX 0,5LT', productName: 'FIX ΚΟΥΤΙ 500ML'}];
  const db = settled => ({async $queryRaw(strings) {
    const sql = strings.join('?');
    if (sql.includes('TRIM(l."supplierCode") AS "code"')) return [];
    if (sql.includes('LIKE ANY')) return [{id: 'h', name: 'HEINEKEN KOYTI 500ML'}, {id: 'alfa', name: 'ΑΛΦΑ ΚΟΥΤΙ 500ML'}];
    if (sql.includes('"StoreOperatorAudit" a')) return settled;
    throw Error(sql);
  }});
  const input = {companyId: 'c', supplierId: 's', orderId: 'o', lines};
  const found = await readSupplierCardChanges(db([]), input);
  assert.deepEqual(found.map(f => [f.lineId, f.kind]), [['l2', 'SIZE_MISMATCH'], ['l1', 'CARD_MISMATCH']]);
  assert.deepEqual((await readSupplierCardChanges(db([{code: 'h1', productId: 'alfa'}]), input)).map(f => f.lineId), ['l2']);
  assert.match(cardChangeWarningText(found), /γράφει 750 ml · καρτέλα: ΞΥΝΟ ΝΕΡΟ ΦΛΩΡΙΝΑΣ 250ml/);
  assert.match(cardChangeWarningText(found), /ΑΛΦΑ ΚΟΥΤΙ 500ML · μήπως: HEINEKEN KOYTI 500ML/);
  assert.match(cardChangeNeed(found.slice(1)).text, /μήπως HEINEKEN KOYTI 500ML/);
  assert.doesNotMatch(cardChangeNeed(found).text, /undefined/);
});

test('26/12 #7: a cheaper purchase that was an offer is shown apart and not counted', () => {
  for (const text of ['FISCHER 4PACK (3+1)', 'AMSTEL 6PACK (4+2)', 'FIX (6+2Δ)', '2+1 ΔΩΡΟ']) assert.equal(isOfferLine(text), true, text);
  for (const text of ['AMSTEL 0,5LTx4Pack', 'USB-C + CABLE', '01/11 - 15/11']) assert.equal(isOfferLine(text), false, text);
  const item = (productId, documentId) => ({productId, annualSaving: 50, cheaper: {documentId}});
  const {items, offers} = splitOffers([item('a', 'd1'), item('b', 'd1')], [{documentId: 'd1', productId: 'a', description: 'FISCHER (3+1)'}, {documentId: 'd1', productId: 'b', description: 'KAISER 330'}]);
  assert.deepEqual(items.map(i => i.productId), ['b']);
  assert.equal(offers[0].offer, true); assert.equal(Object.hasOwn(offers[0], 'annualSaving'), false);
});

test('26/12 #1: both report routes use the shared totals', () => {
  for (const path of ['../src/routes/supplier-global-reports.js', '../src/services/backoffice-staff-company-party-reports.js']) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.match(source, /supplierInvoiceTotals\(/); assert.match(source, /AS "postedCopy"/); assert.match(source, /'CREDIT_NOTE' THEN -ABS/);
  }
});
