// 30/12/2026: lines from the eskap.gr invoice page (www.eskap.gr/invoice/<token>), e.g. BAZAAR
// EXPRESS / ΜΑΡΗΣ 046938415. The provider gives no PDF; its myDATA XML has one invoiceDetails row
// per printed row (quantity, net, VAT) without description. The page prints, per row:
//   code · description · unit · quantity («16.40») · unit price («13.06€») · net («13,06€») · VAT % («13.00%») · VAT («1,70€») · total («14,76€»)
// The printed unit price is not used (on this page it can equal the net value).
// Local and deterministic, no AI. Lines are returned only when the page names the same MARK,
// issuer and counterpart ΑΦΜ, series and number, its totals equal myDATA, and every printed row
// equals the XML row in the same position (net, VAT, VAT rate, quantity). Anything else → null.
import {impactViewerSegments} from './mydata-impact-viewer-lines.js';

export function eskapViewerUrl(xml) {
  const raw = String(xml || '').match(/<(?:\w+:)?downloadingInvoiceUrl\b[^>]*>([\s\S]*?)<\/(?:\w+:)?downloadingInvoiceUrl>/i)?.[1];
  if (!raw) return null;
  const decoded = raw.trim().replace(/&amp;/g, '&');
  if (/[\u0000-\u0020\u007f]/.test(decoded)) return null;
  let url;
  try { url = new URL(decoded); } catch { return null; }
  if (url.protocol !== 'https:' || url.hostname !== 'www.eskap.gr' || url.port || url.username || url.password || url.search || url.hash) return null;
  const token = url.pathname.match(/^\/invoice\/([A-Za-z0-9]{20,64})\/?$/)?.[1];
  return token ? `https://www.eskap.gr/invoice/${token}` : null;
}

const cents = value => Math.round(Number(value) * 100);
// «13,06€», «1.234,56€»
const money = value => {
  const match = /^(\d{1,3}(?:\.\d{3})*|\d+),(\d{2})€$/.exec(String(value ?? '').trim());
  return match ? Number(`${match[1].replace(/\./g, '')}${match[2]}`) : NaN;
};
// «13.06€» (unit price, dot decimals) — only its shape is checked.
const isDotMoney = value => /^\d{1,7}(?:\.\d{1,6})?€$/.test(String(value ?? '').trim());
const quantityOf = value => /^\d{1,7}(?:\.\d{1,3})?$/.test(String(value ?? '').trim()) ? Number(value) : NaN;
const rateOf = value => {
  const match = /^(\d{1,2})(?:\.00)?%$/.exec(String(value ?? '').trim());
  return match ? Number(match[1]) : NaN;
};
const HEADER = ['Κωδικός', 'Περιγραφή', 'Μ.Μ.', 'Ποσότητα', 'Τιμή Μονάδος', 'Καθαρή Αξία', '% Φ.Π.Α.', 'Αξία Φ.Π.Α.', 'Συνολική Αξία'];
const indexOfRun = (segments, run, from = 0) => {
  for (let index = from; index + run.length <= segments.length; index++) if (run.every((item, offset) => segments[index + offset] === item)) return index;
  return -1;
};

export function parseEskapViewerLines(html, {mark, issuerVat, counterpartVat, series, documentNumber, totalNet, totalVat, totalGross, xmlLines, vatRates}) {
  const segments = impactViewerSegments(html);
  if (!segments.length || !Array.isArray(xmlLines) || !xmlLines.length || xmlLines.length > 250) return null;
  if (!/^\d{15}$/.test(String(mark)) || !/^\d{9}$/.test(String(issuerVat))) return null;
  const unpad = value => String(value ?? '').replace(/^0+(?=\d)/, '');
  // Identity: MARK, issuer (first «Α.Φ.Μ.») and counterpart (second «Α.Φ.Μ.»), series and number.
  const markAt = segments.indexOf('Μοναδικός Αριθμός Καταχώρησης Παραστατικού');
  if (markAt < 0 || segments[markAt + 1] !== String(mark)) return null;
  const vats = segments.flatMap((segment, index) => segment === 'Α.Φ.Μ.' ? [segments[index + 1]] : []);
  if (vats[0] !== String(issuerVat) || (counterpartVat && vats[1] !== String(counterpartVat))) return null;
  const numberAt = segments.indexOf('Α/Α Παραστατικού');
  if (numberAt < 0) return null;
  if (series) {
    if (segments[numberAt + 4] !== String(series) || unpad(segments[numberAt + 5]) !== unpad(documentNumber)) return null;
  } else if (unpad(segments[numberAt + 4]) !== unpad(documentNumber)) return null;

  const start = indexOfRun(segments, HEADER);
  const end = segments.indexOf('Ανάλυση ΦΠΑ');
  if (start < 0 || end < start || indexOfRun(segments, HEADER, start + 1) >= 0) return null;
  const rows = [];
  let offset = start + HEADER.length;
  while (offset < end) {
    const itemCode = segments[offset];
    if (!/^[A-Za-z0-9][A-Za-z0-9.\-/]{0,29}$/.test(itemCode || '') || rows.length >= 250) return null;
    let rateAt = -1;
    for (let index = offset + 5; index < Math.min(end, offset + 30); index++) {
      if (Number.isFinite(rateOf(segments[index])) && Number.isFinite(money(segments[index - 1])) && isDotMoney(segments[index - 2])
        && Number.isFinite(quantityOf(segments[index - 3]))) { rateAt = index; break; }
    }
    if (rateAt < 0 || rateAt + 2 >= end + 1) return null;
    const unit = segments[rateAt - 4];
    const description = segments.slice(offset + 1, rateAt - 4).join(' ');
    if (!description || description.length > 250 || !/^[A-Za-zΑ-Ωα-ωΆ-Ώά-ώ.]{1,20}$/.test(unit || '')) return null;
    const net = money(segments[rateAt - 1]), vat = money(segments[rateAt + 1]), total = money(segments[rateAt + 2]);
    const rate = rateOf(segments[rateAt]), quantity = quantityOf(segments[rateAt - 3]);
    if (![net, vat, total].every(Number.isFinite) || !(net > 0) || !(quantity > 0) || net + vat !== total
      || Math.abs(Math.round(net * rate / 100) - vat) > 1) return null;
    rows.push({itemCode, description, quantity, net, vat, rate});
    offset = rateAt + 3;
  }
  if (offset !== end || rows.length !== xmlLines.length) return null;
  const parsed = [];
  for (const [position, row] of rows.entries()) {
    const xml = xmlLines[position];
    if (!xml || xml.description || xml.itemCode || xml.lineNumber !== position + 1 || vatRates.get(xml.vatCategory) !== row.rate
      || cents(xml.netValue) !== row.net || cents(xml.vatAmount) !== row.vat
      || (xml.quantity != null && Math.round(Number(xml.quantity) * 1000) !== Math.round(row.quantity * 1000))) return null;
    parsed.push({description: row.description, itemCode: row.itemCode, measurementUnit: 1, quantity: row.quantity,
      netValue: Number(xml.netValue), vatAmount: Number(xml.vatAmount), vatCategory: xml.vatCategory});
  }
  // «Σύνολα Παραστατικού … Πληρωτέο net VAT total payable» must equal myDATA.
  const payableAt = segments.indexOf('Πληρωτέο');
  if (payableAt < 0) return null;
  const [net, vat, gross] = segments.slice(payableAt + 1, payableAt + 4).map(money);
  if (net !== cents(totalNet) || vat !== cents(totalVat) || gross !== cents(totalGross) || net + vat !== gross) return null;
  if (rows.reduce((sum, row) => sum + row.net, 0) !== net || rows.reduce((sum, row) => sum + row.vat, 0) !== vat) return null;
  return parsed;
}
