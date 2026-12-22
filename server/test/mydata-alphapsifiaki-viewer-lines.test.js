import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAlphapsifiakiViewerLines} from '../src/lib/mydata-alphapsifiaki-viewer-lines.js';
import {alphapsifiakiViewerUrl} from '../src/mydata-original.js';
import {readFileSync} from 'node:fs';

const vatRates = new Map([[1, 24], [2, 13], [3, 6], [7, 0]]);
const td = values => `<tr>${values.map(v => `<td>${v}</td>`).join('')}</tr>`;
// Same layout as the real printable page: header, identity table, VAT analysis, totals, payment, then rows.
const page = ({mark = '400016388771476', vat = '027055219', series = 'Β', number = '6363', gross = '173.97', quantity = '29.0', analysis, rows}) => `<html><head><style>td{}</style></head><body>
<h1>Τιμολόγιο Πώλησης _ ${series} - ${number}</h1><div>ΔΟΚΙΜΑΣΤΙΚΟΣ ΕΚΔΟΤΗΣ</div><div>Α.Φ.Μ. ${vat}</div>
<table>${td(['ΕΙΔΟΣ ΠΑΡΑΣΤΑΤΙΚΟΥ', 'ΣΕΙΡΑ', 'ΑΡΙΘΜΟΣ', 'ΗΜΕΡΟΜΗΝΙΑ'])}${td(['Τιμολόγιο Πώλησης (1.1)', series, number, '15/12/2026'])}</table>
<div>MARK</div><div>${mark}</div><div>ΑΦΜ: 802462100</div>
<table>${td(['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'Μ.Μ', 'ΠΟΣΟΤ.', 'Τ. ΜΟΝ.', 'ΕΚΠΤ.(%)', 'ΑΞΙΑ', 'ΦΠΑ(%)', 'ΦΠΑ'])}</table>
<table>${td(['Ανάλυση ΦΠΑ', 'Συντ. %', 'Ποσό', 'Ποσό ΦΠΑ'])}${analysis.map(td).join('')}</table>
<div>Συνολική Ποσότ.</div><div>${quantity}</div><div>Συνολική Αξία</div><div>${gross}</div>
<table>${td(['Επί Πιστώσει', gross])}</table>
<table>${rows.map(td).join('')}</table></body></html>`;

const rows = [
  ['07.7796', 'ΠΟΤΗΡΙ ΧΑΡΤΙΝΟ 12OZ DW', 'Τεμάχια', '3.0', '24.0', '72.00', '24%', '17.28'],
  ['01.0017', 'ΠΟΤΗΡΙ ΧΑΡΤΙΝΟ 16ΟΖ DW', 'Τεμάχια', '1.0', '28.0', '28.00', '24%', '6.72'],
  ['01.0035', 'ΚΑΠΑΚΙ ΠΙΠΙΛΑ TUBE 90mm ΜΑΥΡΟ 100Τ', 'Τεμάχια', '10.0', '1.35', '13.50', '24%', '3.24'],
];
const xmlLines = [[72, 17.28], [28, 6.72], [13.5, 3.24]].map(([netValue, vatAmount], index) =>
  ({lineNumber: index + 1, netValue, vatAmount, vatCategory: 1, description: null, itemCode: null}));
const base = {mark: '400016388771476', issuerVat: '027055219', series: 'Β', documentNumber: '6363', totalGross: 140.74, xmlLines, vatRates};
const html = page({gross: '140.74', quantity: '14.0', analysis: [['24%', '113.50', '27.24']], rows});

test('reads every printed row and matches each XML row in order', () => {
  const lines = parseAlphapsifiakiViewerLines(html, base);
  assert.deepEqual(lines.map(line => [line.itemCode, line.description, line.quantity, line.netValue, line.vatAmount, line.vatCategory]), [
    ['07.7796', 'ΠΟΤΗΡΙ ΧΑΡΤΙΝΟ 12OZ DW', 3, 72, 17.28, 1],
    ['01.0017', 'ΠΟΤΗΡΙ ΧΑΡΤΙΝΟ 16ΟΖ DW', 1, 28, 6.72, 1],
    ['01.0035', 'ΚΑΠΑΚΙ ΠΙΠΙΛΑ TUBE 90mm ΜΑΥΡΟ 100Τ', 10, 13.5, 3.24, 1],
  ]);
  assert.ok(lines.every(line => line.measurementUnit === 1));
});

test('reads a discount cell and skips a two-rate VAT analysis', () => {
  const discounted = [['A-1', 'ΧΑΡΤΟΠΕΤΣΕΤΑ', 'Τεμάχια', '2.0', '10.0', '10.0', '18.00', '24%', '4.32'], ['B-2', 'ΝΕΡΟ 500ML', 'Τεμάχια', '6.0', '0.5', '3.00', '13%', '0.39']];
  const lines = parseAlphapsifiakiViewerLines(page({gross: '25.71', quantity: '8.0', analysis: [['13%', '3.00', '0.39'], ['24%', '18.00', '4.32']], rows: discounted}), {
    ...base, totalGross: 25.71,
    xmlLines: [{lineNumber: 1, netValue: 18, vatAmount: 4.32, vatCategory: 1}, {lineNumber: 2, netValue: 3, vatAmount: 0.39, vatCategory: 2}],
  });
  assert.deepEqual(lines.map(line => [line.itemCode, line.quantity, line.netValue, line.vatCategory]), [['A-1', 2, 18, 1], ['B-2', 6, 3, 2]]);
});

test('refuses another document, issuer, total, row mismatch or extra row', () => {
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, mark: '400016388771477'}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, issuerVat: '027055218'}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, documentNumber: '6364'}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, series: 'Α'}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, totalGross: 140.75}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, xmlLines: xmlLines.slice(0, 2)}), null);
  const swapped = [xmlLines[1], xmlLines[0], xmlLines[2]];
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, xmlLines: swapped}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, xmlLines: xmlLines.map((line, i) => i ? line : {...line, vatCategory: 2})}), null);
  assert.equal(parseAlphapsifiakiViewerLines(html, {...base, xmlLines: xmlLines.map((line, i) => i ? line : {...line, description: 'ΑΠΟ XML'})}), null);
  // Printed value that does not equal quantity × price, or wrong total quantity.
  const badValue = page({gross: '140.74', quantity: '14.0', analysis: [['24%', '113.50', '27.24']], rows: rows.map((row, i) => i ? row : [...row.slice(0, 4), '25.0', ...row.slice(5)])});
  assert.equal(parseAlphapsifiakiViewerLines(badValue, base), null);
  assert.equal(parseAlphapsifiakiViewerLines(page({gross: '140.74', quantity: '15.0', analysis: [['24%', '113.50', '27.24']], rows}), base), null);
  assert.equal(parseAlphapsifiakiViewerLines('<html></html>', base), null);
});

test('viewer URL accepts only the exact alphapsifiaki invoice shape', () => {
  const H = 'A'.repeat(40);
  const xml = url => `<invoice><downloadingInvoiceUrl>${url}</downloadingInvoiceUrl></invoice>`;
  assert.equal(alphapsifiakiViewerUrl(xml(`https://alphapsifiaki.gr/invoices/${H}`)), `https://alphapsifiaki.gr/invoices/${H}/pdf`);
  assert.equal(alphapsifiakiViewerUrl(xml(`https://alphapsifiaki.gr/invoices/${H}/pdf`)), `https://alphapsifiaki.gr/invoices/${H}/pdf`);
  for (const bad of [`http://alphapsifiaki.gr/invoices/${H}`, `https://alphapsifiaki.gr.evil.example/invoices/${H}`, `https://www.alphapsifiaki.gr/invoices/${H}`,
    `https://alphapsifiaki.gr/invoices/${H}?x=1`, `https://alphapsifiaki.gr:8443/invoices/${H}`, `https://alphapsifiaki.gr/invoices/${H.slice(1)}`,
    `https://alphapsifiaki.gr/other/${H}`, `https://user@alphapsifiaki.gr/invoices/${H}`])
    assert.equal(alphapsifiakiViewerUrl(xml(bad)), null, bad);
  assert.equal(alphapsifiakiViewerUrl('<invoice/>'), null);
});

test('local prefill preparation offers the alphapsifiaki page for drafts without a PDF', () => {
  const route = readFileSync(new URL('../src/routes/commerce-mydata-inbox.js', import.meta.url), 'utf8');
  assert.ok(route.includes(`https://(?:einvoice[.](?:impact|s1ecos)[.]gr/p/|alphapsifiaki[.]gr/invoices/[[:xdigit:]]{40})') AS "viewerFallback"`));
});
