import PDFDocument from 'pdfkit';
import XLSX from '../lib/xlsx.js';
import JSZip from 'jszip';
import {fileURLToPath} from 'node:url';
import {greeceDateInput} from '../../../shared/greece-time.mjs';

const title = 'Συγκεντρωτική αποτίμηση απογραφών';
const font = fileURLToPath(new URL('../../assets/fonts/DejaVuSans.ttf', import.meta.url));
const headers = ['SKU', 'Προϊόν', 'Ποσότητα', 'Λιανική αξία (€)', 'Γνωστό κόστος (€)', 'Κατάσταση κόστους'];
const formatNumber = new Intl.NumberFormat('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const money = value => value == null ? '—' : formatNumber.format(Number(value)) + ' €';
const date = value => value ? greeceDateInput(value).split('-').reverse().join('/') : '—';
const asNumber = value => value == null ? null : Number(value);
const htmlEscape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const missing = item => item.unitCost == null;

export function valuationPresentation(report) {
  const from = date(report.startedAt);
  const until = date(report.completedAt ?? report.stocktakes.at(-1).startedAt);
  const period = from === until ? from : from + ' έως ' + until;
  const store = String(report.storeName).replace(/[\r\n]+/g, ' ');
  const stage = report.completedAt ? 'Τελική αποτίμηση' : 'Προσωρινή αποτίμηση';
  const summary = [
    ['Κατάστημα', store],
    ['Ημερομηνία απογραφής', period],
    ['Κατάσταση', stage],
    ['Απογραφές', report.stocktakes.length],
    ['Είδη', report.items.length],
    ['Συνολική γνωστή λιανική αξία', Number(report.retailTotal)],
    ['Συνολικό γνωστό κόστος', Number(report.costTotal)],
    ['Είδη χωρίς κόστος', report.items.filter(missing).length],
    ['Είδη χωρίς λιανική αξία', report.missingRetail],
  ];
  return {subject: title + ' · ' + store + ' · ' + period, summary};
}

const rows = report => report.items.map(item => [
  String(item.sku ?? ''), String(item.name ?? ''), asNumber(item.quantity),
  asNumber(item.retailValue), asNumber(item.costValue),
  missing(item) ? 'Χωρίς κόστος' : 'Καταγεγραμμένο',
]);
const displayRow = ([sku, name, quantity, retail, cost, status]) => [sku, name, String(quantity ?? '—'), money(retail), money(cost), status];
const summaryText = ([label, value], i) => label + ': ' + ([5, 6].includes(i) ? money(value) : value);

export function valuationEmail(report) {
  const {subject, summary} = valuationPresentation(report);
  const details = rows(report);
  return {
    subject,
    text: [subject, ...summary.map(summaryText), '', 'Η αναλυτική κατάσταση περιλαμβάνεται στο συνημμένο.'].join('\n'),
    html: '<h2>' + htmlEscape(title) + '</h2><ul>' + summary.map((row, i) => '<li>' + htmlEscape(summaryText(row, i)) + '</li>').join('') +
      '</ul><p>Η πλήρης κατάσταση είναι στο συνημμένο.</p>' +
      (details.length > 100 ? '' : '<table><thead><tr>' + headers.map(h => '<th scope="col">' + h + '</th>').join('') +
      '</tr></thead><tbody>' + details.map((row, i) => '<tr' + (missing(report.items[i]) ? ' style="color:#a32121;background-color:#fff0f0"' : '') + '>' +
        displayRow(row).map(c => '<td>' + htmlEscape(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table>'),
  };
}

async function valuationExcel(report) {
  const workbook = XLSX.utils.book_new();
  const info = XLSX.utils.aoa_to_sheet([[title], ...valuationPresentation(report).summary]);
  info['!cols'] = [{wch:36}, {wch:40}];
  XLSX.utils.book_append_sheet(workbook, info, 'Σύνοψη');
  const products = XLSX.utils.aoa_to_sheet([headers, ...rows(report)]);
  products['!cols'] = [18, 44, 15, 20, 21, 22].map(wch => ({wch}));
  XLSX.utils.book_append_sheet(workbook, products, 'Είδη');
  const bytes = XLSX.write(workbook, {type:'buffer', bookType:'xlsx'});
  const missingRows = new Set(report.items.flatMap((item, index) => missing(item) ? [index + 2] : []));
  if (!missingRows.size) return bytes;
  // SheetJS writes values but not custom fills. Add one fill to its generated
  // OOXML and style existing cells only, leaving unknown numeric cells empty.
  const zip = await JSZip.loadAsync(bytes);
  const stylesPath = 'xl/styles.xml';
  const sheetPath = 'xl/worksheets/sheet2.xml';
  let styles = await zip.file(stylesPath).async('string');
  const fillId = Number(styles.match(/<fills count="(\d+)">/)[1]);
  const styleId = Number(styles.match(/<cellXfs count="(\d+)">/)[1]);
  styles = styles.replace(/<fills count="\d+">/, '<fills count="' + (fillId + 1) + '">')
    .replace('</fills>', '<fill><patternFill patternType="solid"><fgColor rgb="FFFFC7CE"/><bgColor indexed="64"/></patternFill></fill></fills>')
    .replace(/<cellXfs count="\d+">/, '<cellXfs count="' + (styleId + 1) + '">')
    .replace('</cellXfs>', '<xf numFmtId="0" fontId="0" fillId="' + fillId + '" borderId="0" xfId="0" applyFill="1"/></cellXfs>');
  const sheet = (await zip.file(sheetPath).async('string')).replace(/<c r="([A-F])(\d+)"([^>]*)>/g,
    (full, column, row, attrs) => missingRows.has(Number(row)) ? '<c r="' + column + row + '"' + attrs.replace(/ s="\d+"/, '') + ' s="' + styleId + '">' : full);
  zip.file(stylesPath, styles);
  zip.file(sheetPath, sheet);
  return zip.generateAsync({type:'nodebuffer', compression:'DEFLATE'});
}

function valuationPdf(report) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({size:'A4', margin:32, info:{Title:title}});
    const chunks = [];
    document.on('data', chunk => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
    document.font(font).fontSize(16).fillColor('#172735').text(title);
    document.moveDown(.5).fontSize(9);
    valuationPresentation(report).summary.forEach((row, i) => document.text(summaryText(row, i)));
    document.moveDown();
    const widths = [58, 160, 57, 75, 92, 89];
    let y = document.y;
    function draw(cells, color, header = false) {
      document.fontSize(header ? 8 : 9);
      const height = Math.max(18, ...cells.map((cell, i) => Math.min(58, document.heightOfString(cell, {width:widths[i] - 8})) + 6));
      if (y + height > document.page.height - 32) {
        document.addPage();
        y = 32;
        draw(headers, '#e6edf3', true);
      }
      if (color) document.save().rect(32, y, 531, height).fill(color).restore();
      let x = 32;
      cells.forEach((cell, i) => {
        document.fillColor(color === '#fff0f0' ? '#8b2121' : '#172735')
          .text(cell, x + 4, y + 3, {width:widths[i] - 8, height:height - 5, ellipsis:true});
        x += widths[i];
      });
      y += height;
    }
    draw(headers, '#e6edf3', true);
    rows(report).forEach((row, i) => draw(displayRow(row), missing(report.items[i]) ? '#fff0f0' : null));
    document.end();
  });
}

export async function valuationAttachment(report, format) {
  const suffix = greeceDateInput(report.completedAt ?? report.stocktakes.at(-1).startedAt);
  const content = await (format === 'pdf' ? valuationPdf(report) : valuationExcel(report));
  return {
    filename:'apotimisi-apografon-' + suffix + '.' + format,
    content,
    contentType:format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
}
