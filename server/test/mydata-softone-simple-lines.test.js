import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSoftoneSimpleLines} from '../src/lib/mydata-softone-simple-lines.js';

// Synthetic rows in the Softone simple layout through s1ecos (e.g. ΚΩΣΤΑΡΟΓΛΟΥ).
const header = 'Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 Τιμή Μονάδας Καθαρή Αξία Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
const rows = [
  '1000001 330 ΚΟΥΤΙ ΔΟΚΙΜΗΣ ΛΕΜΟΝΙ 6,00 ΤΕΜ 0,00 0,93 5,58 13 0,73 6,31',
  // An unprinted promotion: 7 × 0,89 = 6,23 but the printed net is 4,98.
  '1000002 330 ΧΥΜΟΣ ΔΟΚΙΜΗΣ 7,00 ΤΕΜ 0,00 0,89 4,98 13 0,65 5,63',
  // A free row.
  '1000003 500 ΤΣΑΪ ΔΟΚΙΜΗΣ 3,00 ΤΕΜ 0,00 1,26 0,00 13 0,00 0,00',
];
const footer = 'Ανάλυση ΦΠΑ ΦΠΑ % Καθαρό Ποσό ανά % ΦΠΑ Ποσό ΦΠΑ 13,00% 10,56 1,38 Στοιχεία Πληρωμής Ανάλυση Συγκεντρωτικών Ποσών Νόμισμα EUR '
  + 'Σύνολο Εκπτώσεων 0,00 Σύνολο Καθαρού Ποσού 10,56 Σύνολο Φ . Π . Α 1,38 Συνολική Αξία 11,94';
const text = [header, ...rows, footer].join('\n');
const totals = {netAmount: 10.56, vatAmount: 1.38, grossAmount: 11.94};

test('softone simple rows: printed net and VAT, unprinted promotions and free rows', () => {
  assert.deepEqual(parseSoftoneSimpleLines(text, 1, totals)?.lines.map(l => [l.itemCode, l.description, l.quantity, l.netAmount, l.vatAmount]), [
    ['1000001', '330 ΚΟΥΤΙ ΔΟΚΙΜΗΣ ΛΕΜΟΝΙ', 6, 5.58, 0.73],
    ['1000002', '330 ΧΥΜΟΣ ΔΟΚΙΜΗΣ', 7, 4.98, 0.65],
    ['1000003', '500 ΤΣΑΪ ΔΟΚΙΜΗΣ', 3, 0, 0],
  ]);
});

test('softone simple rows: anything that does not reconcile leaves the draft untouched', () => {
  const bad = {
    'net above qty × price': text.replace('6,00 ΤΕΜ 0,00 0,93 5,58', '6,00 ΤΕΜ 0,00 0,90 5,58'),
    'row VAT': text.replace('4,98 13 0,65 5,63', '4,98 13 0,75 5,73'),
    'row total': text.replace('4,98 13 0,65 5,63', '4,98 13 0,65 5,73'),
    'VAT analysis': text.replace('13,00% 10,56 1,38', '13,00% 10,56 1,39'),
    'printed discounts': text.replace('Σύνολο Εκπτώσεων 0,00', 'Σύνολο Εκπτώσεων 1,00'),
    'unknown unit': text.replace('7,00 ΤΕΜ', '7,00 ΛΙΤΡΑ'),
  };
  for (const [name, variant] of Object.entries(bad)) assert.equal(parseSoftoneSimpleLines(variant, 1, totals), null, name);
  assert.equal(parseSoftoneSimpleLines(text, 1, {...totals, netAmount: 10.57}), null, 'myDATA net');
  assert.equal(parseSoftoneSimpleLines(text, 3, totals), null, 'pages');
});
