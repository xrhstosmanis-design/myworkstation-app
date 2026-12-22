// Lines from the alphapsifiaki.gr printable invoice page (alphapsifiaki.gr/invoices/<40hex>/pdf),
// which answers text/html instead of a PDF. Its myDATA XML has one invoiceDetails row per
// printed row, with net/VAT but without a description. The page prints, per row:
// code, description, unit, quantity, unit price, [discount % — printed only when set], value, VAT %, VAT.
// Local and deterministic, no AI. Lines are returned only when the page names the same
// MARK, issuer ΑΦΜ, series and number and total, and every printed row matches the
// XML row in the same position exactly (net, VAT, VAT category). Anything else → null.
import {impactViewerSegments} from './mydata-impact-viewer-lines.js';

// The page uses dot decimals («140.30», «3.0»); optional comma thousands («1,234.56»).
const number = value => {
  const text = String(value ?? '').trim();
  if (!/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,6})?$/.test(text)) return NaN;
  return Number(text.replace(/,/g, ''));
};
const isNumber = value => Number.isFinite(number(value));
const cents = value => Math.round(Number(value) * 100);
const RATE = /^(\d{1,2})%$/;

export function parseAlphapsifiakiViewerLines(html, {mark, issuerVat, series, documentNumber, totalGross, xmlLines, vatRates}) {
  const segments = impactViewerSegments(html);
  if (!segments.length || !Array.isArray(xmlLines) || !xmlLines.length || xmlLines.length > 500) return null;
  if (!/^\d{15}$/.test(String(mark)) || !/^\d{9}$/.test(String(issuerVat))) return null;
  const unpad = value => String(value ?? '').replace(/^0+(?=\d)/, '');
  // Identity: «MARK <mark>», «Α.Φ.Μ. <issuer>», and after «<type> (1.1)» the series and number.
  const markAt = segments.indexOf('MARK');
  if (markAt < 0 || segments[markAt + 1] !== String(mark)) return null;
  if (!segments.includes(`Α.Φ.Μ. ${issuerVat}`)) return null;
  const typeAt = segments.findIndex(segment => /\((?:1\.[1-6]|2\.[1-4]|5\.[12])\)$/.test(segment));
  if (typeAt < 0) return null;
  if (series) {
    if (segments[typeAt + 1] !== String(series) || unpad(segments[typeAt + 2]) !== unpad(documentNumber)) return null;
  } else if (unpad(segments[typeAt + 1]) !== unpad(documentNumber)) return null;
  const totalAt = segments.indexOf('Συνολική Αξία');
  if (totalAt < 0 || cents(number(segments[totalAt + 1])) !== cents(totalGross)) return null;

  // Rows are found by their «NN%» VAT cell preceded by a number and followed by a number.
  const rows = [];
  let previousEnd = -1;
  for (let index = 1; index < segments.length - 1; index++) {
    const rate = segments[index].match(RATE);
    if (!rate || !isNumber(segments[index - 1]) || !isNumber(segments[index + 1])) continue;
    let unitAt = index - 1;
    while (unitAt > previousEnd && isNumber(segments[unitAt])) unitAt--;
    const values = segments.slice(unitAt + 1, index).map(number);
    // VAT-analysis cells («13% 10.00 1.30 24% …») have no unit/description before them: not a row.
    if (unitAt <= previousEnd || RATE.test(segments[unitAt]) || (values.length !== 3 && values.length !== 4)) continue;
    const [quantity, unitPrice] = values, netValue = values[values.length - 1];
    const discount = values.length === 4 ? values[2] : 0;
    const descriptionAt = unitAt - 1;
    if (descriptionAt <= previousEnd) continue;
    const description = segments[descriptionAt];
    const codeAt = descriptionAt - 1;
    const itemCode = codeAt > previousEnd && codeAt >= 0 && /^[A-Za-z0-9][A-Za-z0-9.\-/_]{0,59}$/.test(segments[codeAt])
      && !/^\d+\.\d{2}$/.test(segments[codeAt]) ? segments[codeAt] : null;
    rows.push({description, itemCode, quantity, unitPrice, discount, netValue, rate: Number(rate[1]), vatAmount: number(segments[index + 1])});
    previousEnd = index + 1;
    index++;
  }
  if (rows.length !== xmlLines.length) return null;
  const parsed = [];
  for (const [position, row] of rows.entries()) {
    const xml = xmlLines[position];
    if (!row.description || row.description.length > 250 || isNumber(row.description) || RATE.test(row.description)) return null;
    if (!(row.quantity > 0) || !(row.unitPrice >= 0) || !(row.discount >= 0 && row.discount < 100) || !(row.netValue >= 0) || !(row.vatAmount >= 0)) return null;
    if (Math.abs(Math.round(row.quantity * row.unitPrice * (1 - row.discount / 100) * 100) - cents(row.netValue)) > 1) return null;
    if (Math.abs(Math.round(cents(row.netValue) * row.rate / 100) - cents(row.vatAmount)) > 1) return null;
    if (!xml || xml.description || vatRates.get(xml.vatCategory) !== row.rate
      || cents(xml.netValue) !== cents(row.netValue) || cents(xml.vatAmount) !== cents(row.vatAmount)) return null;
    parsed.push({description: row.description, itemCode: row.itemCode, measurementUnit: 1, quantity: row.quantity,
      netValue: Number(xml.netValue), vatAmount: Number(xml.vatAmount), vatCategory: xml.vatCategory});
  }
  // «Συνολική Ποσότ.» must equal the sum of the printed quantities when present.
  const quantityAt = segments.indexOf('Συνολική Ποσότ.');
  if (quantityAt >= 0) {
    const printed = number(segments[quantityAt + 1]);
    if (!Number.isFinite(printed) || Math.round(printed * 1000) !== Math.round(parsed.reduce((sum, line) => sum + line.quantity, 0) * 1000)) return null;
  }
  return parsed;
}
