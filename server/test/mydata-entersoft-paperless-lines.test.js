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

// 28/12/2026: retail variant (JUMBO): Greek «ΜΜ», quantity 2 dp, price up to 5 dp, the totals follow the
// rows, singular labels and EUR-suffixed VAT analysis (synthetic rows).
const retailHeader = header.map(label => (label === 'MM' ? 'ΜΜ' : label));
const retailRows = [
  ['1000001', 'ΣΟΚΟΛΑΤΑΚΙ ΔΟΚΙΜΗΣ', 'X04.377', 'TEM', '120,00', '0,4336', '52,03', '0,00', '52,03', '13%'],
  ['1000002', 'ΣΤΟΛΙΔΙ ΔΟΚΙΜΗΣ', 'Y-21T', 'TEM', '2,00', '0,79845', '1,60', '0,00', '1,60', '24%'],
  ['1000003', 'ΠΕΡΙΒΑΛΛΟΝΤΙΚΟ ΤΕΛΟΣ', 'ECO-TAX.', 'TEM', '2,00', '0,07259', '0,15', '0,00', '0,15', '24%'],
];
const retailFooter = ['Αξία προ έκπτωσης', '53,78EUR', 'Έκπτωση', '0,00EUR', 'Επιβάρυνση', '0,00EUR', 'Καθαρή Αξία', '53,78EUR',
  'Φ.Π.Α', '7,18EUR', 'ΤΕΛΙΚΗ ΑΞΙΑ', '60,96EUR', 'ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ%', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ',
  '24%', '1,75EUR', '0,42EUR', '13%', '52,03EUR', '6,76EUR', 'ΣΤΟΙΧΕΙΑ ΠΛΗΡΩΜΗΣ'];
const retail = ['ΠΑΡΑΤΗΡΗΣΕΙΣ', ...retailHeader, ...retailRows.flat(), ...retailFooter].join('\n');
const retailTotals = {netAmount: 53.78, vatAmount: 7.18, grossAmount: 60.96};

test('entersoft retail: 5-decimal prices, two VAT groups and the fee row', () => {
  assert.deepEqual(parseEntersoftPaperlessLines(retail, 1, retailTotals)?.lines.map(l => [l.itemCode, l.quantity, l.netAmount, l.vatRate, l.vatAmount]), [
    ['1000001', 120, 52.03, 13, 6.76],
    ['1000002', 2, 1.6, 24, 0.38],
    ['1000003', 2, 0.15, 24, 0.04],
  ]);
  for (const variant of [retail.replace('0,79845', '0,81845'), retail.replace('\n13%\n52,03EUR\n6,76EUR', '\n13%\n52,03EUR\n6,77EUR'),
    retail.replace('\nΈκπτωση\n', '\nΈκπτωσεις/Κρατήσεις\n'), retail.replace('120,00', '120,0000')])
    assert.equal(parseEntersoftPaperlessLines(variant, 1, retailTotals), null);
});

test('entersoft fee lines (recType 2) fold into the one item aggregate of their VAT category only', async () => {
  const {entersoftLinesWithFees} = await import('../src/mydata-original.js');
  const detail = (n, net, cat, vat, extra = '') => `<invoiceDetails><lineNumber>${n}</lineNumber>${extra}<netValue>${net}</netValue><vatCategory>${cat}</vatCategory><vatAmount>${vat}</vatAmount></invoiceDetails>`;
  const xml = `<invoice>${detail(1, '52.33', 1, '12.55')}${detail(2, '61.2', 2, '7.96')}${detail(3, '0.15', 1, '0.04', '<recType>2</recType>')}</invoice>`;
  assert.deepEqual(entersoftLinesWithFees(xml).map(l => [l.lineNumber, l.netValue, l.vatCategory, l.vatAmount]), [[1, 52.48, 1, 12.59], [2, 61.2, 2, 7.96]]);
  const plain = `<invoice>${detail(1, '52.33', 1, '12.55')}${detail(2, '61.2', 2, '7.96')}</invoice>`;
  assert.equal(entersoftLinesWithFees(plain).length, 2);
  // A fee without its own item group, or another record type, leaves the XML lines unchanged.
  assert.equal(entersoftLinesWithFees(`<invoice>${detail(1, '61.2', 2, '7.96')}${detail(2, '0.15', 1, '0.04', '<recType>2</recType>')}</invoice>`).length, 2);
  assert.equal(entersoftLinesWithFees(`<invoice>${detail(1, '52.33', 1, '12.55')}${detail(2, '0.15', 1, '0.04', '<recType>3</recType>')}</invoice>`).length, 2);
});

// 28/12/2026: older originals leave the MM cell empty on every row (synthetic rows).
test('entersoft paperless: rows without a unit read as pieces; a row missing only its unit does not', () => {
  const unitless = [...header, ...rows.map(row => row.filter(cell => cell !== 'τεμάχιο')).flat(), ...footer].join('\n');
  assert.deepEqual(parseEntersoftPaperlessLines(unitless, 1, totals)?.lines.map(l => [l.itemCode, l.description, l.unit, l.quantity, l.netAmount]), [
    ['10000001', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 24x150ml', 'τεμ.', 24, 28.56],
    ['10000002', 'ΠΑΓΩΤΟ ΔΟΚΙΜΗΣ 6x750ml', 'τεμ.', 6, 36.45],
  ]);
  assert.equal(parseEntersoftPaperlessLines(unitless.replace('2,3800', '2,3900'), 1, totals), null, 'qty × price');
  const mixed = [...header, ...rows[0], ...rows[1].filter(cell => cell !== 'τεμάχιο'), ...footer].join('\n');
  assert.equal(parseEntersoftPaperlessLines(mixed, 1, totals), null, 'mixed rows');
});
