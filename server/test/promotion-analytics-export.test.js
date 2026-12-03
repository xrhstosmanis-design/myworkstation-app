import test from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import {exportPromotionAnalytics} from '../src/services/promotion-analytics-export.js';

const row = {
  productName: '=1+1',
  supplierStatus: 'AMBIGUOUS',
  salesCount: 2,
  soldQuantity: 3,
  salesAmount: 12.5,
  discountAmount: 1.25,
  returnedQuantity: 1,
  returnedAmount: 4.5,
};
const report = {
  storeName: 'Εργαστήριο Δοκιμών',
  from: '2026-11-01',
  to: '2026-11-30',
  note: 'Αντιστοίχιση καταλόγου',
  items: [row],
  totals: row,
};
const decode = file => Buffer.from(file.dataUrl.split(',')[1], 'base64');

test('exports promotion amounts as numbers and product names as literal text', async () => {
  const file = await exportPromotionAnalytics(report, 'xlsx');
  const book = XLSX.read(decode(file));
  const sheet = book.Sheets[book.SheetNames[0]];
  assert.match(file.filename, /2026-11-01-2026-11-30\.xlsx$/);
  assert.equal(sheet.A6.v, row.productName);
  assert.equal(sheet.A6.f, undefined);
  assert.equal(sheet.B6.v, 'Πολλαπλές αντιστοιχίσεις');
  assert.equal(sheet.I6.v, 4.5);
  assert.equal(sheet.I7.v, 4.5);
});

test('generates a paginated Greek PDF and rejects incomplete exports', async () => {
  const file = await exportPromotionAnalytics({...report, items: Array(90).fill(row)}, 'pdf');
  const pdf = decode(file).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-'));
  assert.ok((pdf.match(/\/Type \/Page\b/g) || []).length > 1);
  await assert.rejects(exportPromotionAnalytics({...report, truncated: true}, 'xlsx'), {status: 413});
});
