import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEntersoftSimpleLines} from '../src/lib/mydata-entersoft-simple-lines.js';

// Same token order as the real e-invoicing.gr Entersoft ONE «simple» PDF text layer (one token per line).
const HEADER = ['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'ΜΜ', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ ΜΟΝ.', 'ΑΞΙΑ ΠΡΟ ΕΚΠΤ.', 'ΕΚΠΤ.', 'ΚΑΘΑΡΗ ΑΞΙΑ', 'ΦΠΑ%'];
const doc = ({rows, footer, analysis}) => ['ΠΑΡΑΤΗΡΗΣΕΙΣ', 'Τιμολόγιο Πώλησης ‐ Δελτίο αποστολής', 'Αρ. Παραστατικού: ΤΔΑ‐26505‐03347',
  'ΣΤΟΙΧΕΙΑ ΠΕΛΑΤΗ', 'ΑΦΜ:', ' ', '802462100', ...HEADER, ...rows.flat(),
  'Αξία προ έκπτωσης', footer[0], 'Έκπτωση', footer[1], 'Επιβάρυνση', footer[2], 'Καθαρή Αξία', footer[3], 'Φ.Π.Α', footer[4], 'ΤΕΛΙΚΗ ΑΞΙΑ', footer[5],
  'ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ%', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ', ...analysis.flat(), 'ΣΤΟΙΧΕΙΑ ΠΛΗΡΩΜΗΣ', 'Μετρητά'].join('\n \n');

const rows = [
  ['1000012', 'ΟΛΥ ΓΑΛΑ ΖΩΗΣ 3,7% 1lt PET', 'ΤΕΜ', '2,00', '1,88', '3,76', '0,45', '3,31', '13%'],
  // A long description wraps over two tokens.
  ['1005256', 'ΡΟΔ ΕΠΙΔ ΖΕΛΕ ΧΩΡΙΣ ΖΑΧΑΡΗ ΚΕΡΑΣΙ', '160g', 'ΤΕΜ', '4,00', '0,98', '3,92', '0,20', '3,72', '13%'],
  ['1004626', 'ΟΛΥ ΚΡΕΜΑ 35% 3x200ml TBA', 'ΣΕΤ', '2,00', '5,03', '10,06', '1,21', '8,85', '13%'],
];
// net 15,88 · VAT 13% → 2,06 · gross 17,94 · before discount 17,74 · discount 1,86
const good = {rows, footer: ['17,74EUR', '1,86EUR', '0,00EUR', '15,88EUR', '2,06EUR', '17,94EUR'], analysis: [['13%', '15,88EUR', '2,06EUR']]};
const totals = {netAmount: 15.88, vatAmount: 2.06, grossAmount: 17.94};

test('reads every row, joins a wrapped description and spreads VAT to the cent', () => {
  const result = parseEntersoftSimpleLines(doc(good), 1, totals);
  assert.deepEqual(result.lines.map(line => [line.itemCode, line.description, line.quantity, line.unit, line.netAmount, line.vatRate]), [
    ['1000012', 'ΟΛΥ ΓΑΛΑ ΖΩΗΣ 3,7% 1lt PET', 2, 'ΤΕΜ', 3.31, 13],
    ['1005256', 'ΡΟΔ ΕΠΙΔ ΖΕΛΕ ΧΩΡΙΣ ΖΑΧΑΡΗ ΚΕΡΑΣΙ 160g', 4, 'ΤΕΜ', 3.72, 13],
    ['1004626', 'ΟΛΥ ΚΡΕΜΑ 35% 3x200ml TBA', 2, 'ΣΕΤ', 8.85, 13],
  ]);
  assert.equal(Math.round(result.lines.reduce((sum, line) => sum + line.vatAmount, 0) * 100), 206);
  assert.equal(result.totalGross, 17.94);
});

test('reads two VAT rates from the analysis block', () => {
  const two = {rows: [rows[0], ['2000001', 'ΝΕΡΟ 500ml', 'ΤΕΜ', '1,00', '1,00', '1,00', '0,00', '1,00', '24%']],
    footer: ['4,76EUR', '0,45EUR', '0,00EUR', '4,31EUR', '0,67EUR', '4,98EUR'], analysis: [['13%', '3,31EUR', '0,43EUR'], ['24%', '1,00EUR', '0,24EUR']]};
  const result = parseEntersoftSimpleLines(doc(two), 1, {netAmount: 4.31, vatAmount: 0.67, grossAmount: 4.98});
  assert.deepEqual(result.lines.map(line => [line.vatRate, line.vatAmount]), [[13, 0.43], [24, 0.24]]);
});

test('refuses rows or totals that do not reconcile', () => {
  const variant = change => doc({...good, ...change});
  assert.equal(parseEntersoftSimpleLines(doc(good), 1, {...totals, netAmount: 15.87, grossAmount: 17.93}), null);
  assert.equal(parseEntersoftSimpleLines(doc(good), 2, totals), null);
  // qty × price ≠ value
  assert.equal(parseEntersoftSimpleLines(variant({rows: [['1000012', 'ΟΛΥ ΓΑΛΑ', 'ΤΕΜ', '2,00', '1,90', '3,76', '0,45', '3,31', '13%'], ...rows.slice(1)]}), 1, totals), null);
  // value − discount ≠ net
  assert.equal(parseEntersoftSimpleLines(variant({rows: [['1000012', 'ΟΛΥ ΓΑΛΑ', 'ΤΕΜ', '2,00', '1,88', '3,76', '0,44', '3,31', '13%'], ...rows.slice(1)]}), 1, totals), null);
  // A stray number between rows is not silently skipped.
  assert.equal(parseEntersoftSimpleLines(variant({rows: [rows[0], ['9,99'], ...rows.slice(1)]}), 1, totals), null);
  // Printed footer or VAT analysis that disagree.
  assert.equal(parseEntersoftSimpleLines(variant({footer: ['17,74EUR', '1,85EUR', '0,00EUR', '15,88EUR', '2,06EUR', '17,94EUR']}), 1, totals), null);
  assert.equal(parseEntersoftSimpleLines(variant({footer: ['17,74EUR', '1,86EUR', '0,10EUR', '15,88EUR', '2,06EUR', '17,94EUR']}), 1, totals), null);
  assert.equal(parseEntersoftSimpleLines(variant({analysis: [['13%', '15,88EUR', '2,07EUR']]}), 1, totals), null);
  assert.equal(parseEntersoftSimpleLines(variant({analysis: [['24%', '15,88EUR', '2,06EUR']]}), 1, totals), null);
  assert.equal(parseEntersoftSimpleLines('', 1, totals), null);
});
