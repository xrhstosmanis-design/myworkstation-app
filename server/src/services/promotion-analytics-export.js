import XLSX from '../lib/xlsx.js';
import PDFDocument from 'pdfkit';
import {fileURLToPath} from 'node:url';

const title = 'Προηγμένες αναλύσεις προσφορών';
const font = fileURLToPath(new URL('../../assets/fonts/DejaVuSans.ttf', import.meta.url));
const metrics = [
  ['salesCount', 'Πωλήσεις'],
  ['soldQuantity', 'Τεμάχια'],
  ['salesAmount', 'Αξία πωλήσεων (€)'],
  ['discountAmount', 'Εκπτώσεις (€)'],
  ['returnedQuantity', 'Επιστραφέντα τεμάχια'],
  ['returnedAmount', 'Αξία επιστροφών (€)'],
];

function promotionLabel(row) {
  const type = row.promotionType === 'GIFT' ? 'Δώρο' : 'Προσφορά';
  return row.promotionName ? `${row.promotionName} (${type})` : type;
}

function supplierLabel(row) {
  return row.supplierName || (row.supplierStatus === 'AMBIGUOUS' ? 'Πολλαπλές αντιστοιχίσεις' : 'Χωρίς αντιστοίχιση');
}

async function makePdf(report, period) {
  const doc = new PDFDocument({size: 'A4', margin: 42, info: {Title: title}});
  const chunks = [];
  const output = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.once('end', () => resolve(Buffer.concat(chunks)));
    doc.once('error', reject);
  });
  const metricText = row => metrics.map(([key, label]) => `${label}: ${row[key] ?? 0}`).join(' · ');
  doc.font(font).fontSize(17).text(title);
  doc.fontSize(11).text(report.storeName).text(period).moveDown();
  if (report.note) doc.fontSize(9).text(report.note).moveDown();
  doc.fontSize(10).text('Σύνολα').text(metricText(report.totals)).moveDown();
  for (const row of report.items) {
    const label = `${row.productName} · ${supplierLabel(row)} · ${promotionLabel(row)}`;
    const detail = metricText(row);
    doc.fontSize(9);
    const height = doc.heightOfString(label) + doc.heightOfString(detail) + 10;
    if (doc.y + height > doc.page.height - doc.page.margins.bottom) doc.addPage();
    doc.text(label).text(detail).moveDown(0.7);
  }
  doc.end();
  return output;
}

export async function exportPromotionAnalytics(report, format) {
  if (!['xlsx', 'pdf'].includes(format)) throw new TypeError('Unsupported report format');
  if (report.truncated) throw Object.assign(new Error('Περιορίστε την περίοδο για πλήρη εξαγωγή.'), {status: 413});
  const period = `${report.from} – ${report.to} · Ώρα Ελλάδας`;
  let buffer;
  let mimeType;
  if (format === 'xlsx') {
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      [title], ['Κατάστημα', report.storeName], ['Περίοδος', period], [report.note],
      ['Προϊόν', 'Προμηθευτής', 'Προσφορά', ...metrics.map(([, label]) => label)],
      ...report.items.map(row => [row.productName, supplierLabel(row), promotionLabel(row), ...metrics.map(([key]) => Number(row[key] ?? 0))]),
      ['Σύνολα', '', '', ...metrics.map(([key]) => Number(report.totals[key] ?? 0))],
    ]);
    sheet['!cols'] = [{wch: 40}, {wch: 32}, {wch: 30}, ...metrics.map(() => ({wch: 23}))];
    XLSX.utils.book_append_sheet(workbook, sheet, 'Ανάλυση Προσφορών');
    buffer = XLSX.write(workbook, {type: 'buffer', bookType: 'xlsx'});
    mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  } else {
    buffer = await makePdf(report, period);
    mimeType = 'application/pdf';
  }
  return {
    filename: `promotion-analysis-${report.from}-${report.to}.${format}`,
    mimeType,
    dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
  };
}
