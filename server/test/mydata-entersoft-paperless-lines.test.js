import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEntersoftPaperlessLines} from '../src/lib/mydata-entersoft-paperless-lines.js';

// pdf.js items, one per line (synthetic rows in the Entersoft «Paperless» layout).
const header = ['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'MM', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ ΜΟΝ.', 'ΑΞΙΑ ΠΡΟ ΕΚΠΤ.', 'ΕΚΠΤ.', 'ΚΑΘΑΡΗ ΑΞΙΑ', 'ΦΠΑ%'];
const rows = [
  ['10000001', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 24x150ml', 'τεμάχιο', '24,0000', '2,3800', '57,12', '28,56', '28,56', '13%'],
  ['10000002', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 6x750ml', 'τεμάχιο', '6,0000', '12,1500', '72,90', '36,45', '36,45', '13%'],
];
const footer = ['ΠΑΡΑΤΗΡΗΣΕΙΣ:', 'Αξία προ έκπτωσης', '130,02EUR', 'Έκπτωσεις/Κρατήσεις', '65,01EUR', 'Επιβάρυνσεις', '0,00EUR',
  'Καθαρή Αξία', '65,01EUR', 'Φ.Π.Α', '8,45EUR', 'ΤΕΛΙΚΗ ΑΞΙΑ', '73,46EUR',
  'ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ %', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ', '13%', '65,01', '8,45', '0%', '0,00', '0,00', 'ΣΤΟΙΧΕΙΑ ΠΛΗΡΩΜΗΣ'];
const text = [...header, ...rows.flat(), ...footer].join('\n');
const totals = {netAmount: 65.01, vatAmount: 8.45, grossAmount: 73.46};

test('entersoft paperless: rows with 4-decimal quantity and price, VAT per printed group', () => {
  assert.deepEqual(parseEntersoftPaperlessLines(text, 1, totals)?.lines.map(l => [l.itemCode, l.description, l.quantity, l.netAmount, l.vatAmount]), [
    ['10000001', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 24x150ml', 24, 28.56, 3.71],
    ['10000002', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 6x750ml', 6, 36.45, 4.74],
  ]);
});

test('entersoft paperless: anything that does not reconcile leaves the draft untouched', () => {
  const bad = {
    'qty × price': text.replace('2,3800', '2,3900'),
    'value − discount': text.replace('\n28,56\n28,56\n', '\n28,56\n28,57\n'),
    'printed discount': text.replace('65,01EUR\nΕπιβάρυνσεις', '65,02EUR\nΕπιβάρυνσεις'),
    'VAT analysis': text.replace('\n13%\n65,01\n8,45', '\n13%\n65,01\n8,46'),
    'other header': text.replace('\nMM\n', '\nΜΜ\n'),
  };
  for (const [name, variant] of Object.entries(bad)) assert.equal(parseEntersoftPaperlessLines(variant, 1, totals), null, name);
  assert.equal(parseEntersoftPaperlessLines(text, 1, {...totals, grossAmount: 73.47}), null, 'myDATA total');
  assert.equal(parseEntersoftPaperlessLines(text, 2, totals), null, 'more pages');
});
