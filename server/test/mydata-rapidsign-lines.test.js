import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRapidsignLines} from '../src/lib/mydata-rapidsign-lines.js';
import {isBareAmountXml} from '../src/mydata-original.js';

// Same token order as the real rapidsign.gr PDF text layer; values print truncated to whole euros.
const HEADER = ['Κωδικός', 'είδους', 'Περιγραφή', 'είδους', 'Μ/Μ', 'Ποσότητα', 'Τιμή', 'μονάδος', 'Έκπτωση', 'Αξία μετά την', 'έκπτωση', 'ΦΠΑ %', 'Αξία', 'ΦΠΑ'];
const rows = [
  ['1001', 'ΣΥΝΘΕΤΙΚΗ ΚΑΡΤΑ 15 EURO', 'Τεμ', '22,000', '14,82 €', '-', '326,00 €', ',00', '0,00 €'],
  // Description wrapped over two tokens.
  ['1002', 'ΣΥΝΘΕΤΙΚΗ ΚΑΡΤΑ Q -TEST 15', 'EURO', 'Τεμ', '1,000', '15,00 €', '-', '14,00 €', ',00', '0,00 €'],
  ['1003', 'ΣΥΝΘΕΤΙΚΟΣ ΚΩΔΙΚΟΣ 50 EURO', 'Τεμ', '28,000', '48,64 €', '-', '1.361,00 €', ',00', '0,00 €'],
];
const doc = ({body = rows, qty = '51', partial = '1.701,00 €', net = '1.703,32 €', gross = '1.703,32 €'} = {}) => ['Κωδικός', ':', 'Α.Φ.Μ', ':', '099999999',
  ...HEADER, ...body.flat(), 'Ανάλυση φόρων', 'Περιγραφή', 'Αξία', 'Σύνολο ποσότητας:', qty, 'Μερικό σύνολο:', partial, 'Έκπτωση:',
  'Καθαρή αξία:', net, 'ΦΠΑ:', '0,00 €', 'Σύνολο:', gross, 'Πληρωτέο', gross].join('\n \n');
const xmlLines = [326.24, 14.88, 1362.2].map((netValue, index) => ({lineNumber: index + 1, netValue, vatCategory: 7, vatAmount: 0}));
const totals = {xmlLines, totalNet: 1703.32, totalVat: 0, totalGross: 1703.32};

test('rapidsign rows take code, description and quantity from the PDF and the exact amounts from the XML', () => {
  const result = parseRapidsignLines(doc(), 1, totals);
  assert.deepEqual(result.lines.map(line => [line.itemCode, line.description, line.quantity, line.netAmount, line.vatRate]), [
    ['1001', 'ΣΥΝΘΕΤΙΚΗ ΚΑΡΤΑ 15 EURO', 22, 326.24, 0],
    ['1002', 'ΣΥΝΘΕΤΙΚΗ ΚΑΡΤΑ Q -TEST 15 EURO', 1, 14.88, 0],
    ['1003', 'ΣΥΝΘΕΤΙΚΟΣ ΚΩΔΙΚΟΣ 50 EURO', 28, 1362.2, 0],
  ]);
  assert.equal(result.totalGross, 1703.32);
});

test('rapidsign rows are refused when any row, count or total disagrees', () => {
  assert.equal(parseRapidsignLines(doc(), 2, totals), null);
  assert.equal(parseRapidsignLines(doc(), 1, {...totals, xmlLines: xmlLines.slice(0, 2)}), null);
  assert.equal(parseRapidsignLines(doc(), 1, {...totals, xmlLines: [xmlLines[1], xmlLines[0], xmlLines[2]]}), null);
  assert.equal(parseRapidsignLines(doc(), 1, {...totals, xmlLines: xmlLines.map((line, i) => i ? line : {...line, vatCategory: 1})}), null);
  // Printed value too far from the XML net, and quantity × price that does not fit it.
  assert.equal(parseRapidsignLines(doc({body: [[...rows[0].slice(0, 6), '323,00 €', ...rows[0].slice(7)], ...rows.slice(1)]}), 1, totals), null);
  assert.equal(parseRapidsignLines(doc({body: [[...rows[0].slice(0, 3), '20,000', ...rows[0].slice(4)], ...rows.slice(1)]}), 1, totals), null);
  assert.equal(parseRapidsignLines(doc({qty: '52'}), 1, totals), null);
  assert.equal(parseRapidsignLines(doc({partial: '1.702,00 €'}), 1, totals), null);
  assert.equal(parseRapidsignLines(doc({net: '1.703,33 €'}), 1, totals), null);
  assert.equal(parseRapidsignLines(doc(), 1, {...totals, totalNet: 1703.31, totalGross: 1703.31}), null);
});

test('only amount-only XML lines that add up to myDATA qualify', () => {
  assert.equal(isBareAmountXml(xmlLines, 1703.32, 0), true);
  assert.equal(isBareAmountXml(xmlLines, 1703.31, 0), false);
  assert.equal(isBareAmountXml([{...xmlLines[0], description: 'X'}, ...xmlLines.slice(1)], 1703.32, 0), false);
  assert.equal(isBareAmountXml([], 0, 0), false);
});
