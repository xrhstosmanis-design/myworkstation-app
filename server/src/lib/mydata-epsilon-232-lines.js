// 30/12/2026: Epsilon Digital format 232 (epsilondigital29.epsilonnet.gr/fd/<id>:232/pdf),
// e.g. ATHENS PRINTPACK O.E. 802908600 ΤΔΑ 662. myDATA has one aggregate per VAT rate; the PDF
// prints each row as
//   VAT% · unit price («3,10000») · net («20,46») · code · description… · unit · quantity («12,00») · discount % («45,00»)
// followed by «pre-discount discount [VAT% net VAT]… net VAT ΠΑΡΑΤΗΡΗΣΕΙΣ payable … Συνολική Ποσότητα : qty».
// Local and deterministic: every row must satisfy quantity × price × (1 − discount) = net (±1 cent),
// rows must follow each other, and the printed totals, total quantity and each myDATA VAT group
// must agree. VAT per line is the group VAT spread by net (rounding at most 1 cent per line).
const cents = value => Math.round(Number(value) * 100);
const money = token => {
  const match = /^(\d{1,3}(?:\.\d{3})+|\d{1,9}),(\d{2})$/.exec(token || '');
  return match ? Number(match[1].replaceAll('.', '') + match[2]) : NaN;
};
const PRICE = /^(\d{1,7}),(\d{5})$/;
const QUANTITY = /^(\d{1,7}),(\d{2})$/;
const RATES = new Set([0, 4, 6, 9, 13, 17, 24]);
const CODE = /^[A-Za-zΑ-Ωα-ω0-9][A-Za-zΑ-Ωα-ω0-9./_-]{0,39}$/;
const UNITS = new Map([['ΤΕΜ', 'τεμ.'], ['ΤΕΜ.', 'τεμ.'], ['ΤΜΧ', 'τεμ.'], ['ΚΙΛ', 'κιλά'], ['ΚΙΛ.', 'κιλά'], ['KG', 'κιλά']]);
const decimal = (match) => Number(`${match[1]}.${match[2]}`);

function rowAt(tokens, index) {
  const rate = /^\d{1,2}$/.test(tokens[index] || '') ? Number(tokens[index]) : NaN;
  const price = PRICE.exec(tokens[index + 1] || ''), net = money(tokens[index + 2]);
  if (!RATES.has(rate) || !price || !(net > 0) || !CODE.test(tokens[index + 3] || '')) return null;
  for (let unitAt = index + 5; unitAt < Math.min(tokens.length - 2, index + 70); unitAt++) {
    const unit = UNITS.get(tokens[unitAt]), quantity = QUANTITY.exec(tokens[unitAt + 1] || ''), discount = QUANTITY.exec(tokens[unitAt + 2] || '');
    if (!unit || !quantity || !discount) continue;
    const qty = decimal(quantity), pct = decimal(discount);
    if (!(qty > 0) || pct >= 100 || Math.abs(Math.round(qty * decimal(price) * (100 - pct)) - net) > 1) continue;
    if (unit === 'τεμ.' && !Number.isInteger(qty)) return null;
    const description = tokens.slice(index + 4, unitAt).join(' ');
    if (!description || description.length > 250) return null;
    return {next: unitAt + 3, line: {itemCode: tokens[index + 3], description, quantity: qty, unit,
      ...(unit === 'κιλά' ? {printedMeasureUnit: 'KG'} : {}), netAmount: net / 100, vatRate: rate, vatAmount: 0, grossAmount: 0}};
  }
  return null;
}

export function parseEpsilon232Lines(text, pageCount, totals, groups) {
  const tokens = typeof text === 'string' && text.length <= 200000 ? text.trim().split(/\s+/) : [];
  if (!tokens.length || pageCount !== 1 || !Array.isArray(groups) || !groups.length) return null;
  let start = -1;
  for (let index = 0; index < tokens.length && start < 0; index++) if (rowAt(tokens, index)) start = index;
  if (start < 0) return null;
  const lines = [];
  let offset = start;
  for (let row = rowAt(tokens, offset); row; row = rowAt(tokens, offset)) {
    if (lines.length >= 250) return null;
    lines.push({lineNumber: lines.length + 1, ...row.line});
    offset = row.next;
  }
  // No second row block elsewhere on the page.
  for (let index = offset; index < tokens.length; index++) if (rowAt(tokens, index)) return null;
  const net = lines.reduce((t, l) => t + cents(l.netAmount), 0);
  const remarks = tokens.indexOf('ΠΑΡΑΤΗΡΗΣΕΙΣ', offset);
  if (remarks < 2 || money(tokens[remarks - 2]) !== net || net !== cents(totals.netAmount)
    || money(tokens[remarks - 1]) !== cents(totals.vatAmount) || money(tokens[remarks + 1]) !== cents(totals.grossAmount)) return null;
  const quantityAt = tokens.indexOf('Ποσότητα', remarks);
  if (quantityAt < 0 || tokens[quantityAt - 1] !== 'Συνολική' || tokens[quantityAt + 1] !== ':') return null;
  const printedQuantity = QUANTITY.exec(tokens[quantityAt + 2] || '');
  if (!printedQuantity || Math.round(decimal(printedQuantity) * 100) !== Math.round(lines.reduce((t, l) => t + l.quantity, 0) * 100)) return null;
  for (const group of groups) {
    const members = lines.filter(line => line.vatRate === group.rate);
    if (!members.length || members.reduce((t, l) => t + cents(l.netAmount), 0) !== cents(group.net)) return null;
    const own = members.map(line => Math.round(cents(line.netAmount) * group.rate / 100));
    let diff = cents(group.vat) - own.reduce((a, b) => a + b, 0);
    if (Math.abs(diff) > members.length) return null;
    const order = members.map((line, i) => i).sort((a, b) => cents(members[b].netAmount) - cents(members[a].netAmount) || a - b);
    for (const i of order) { if (!diff) break; own[i] += Math.sign(diff); diff -= Math.sign(diff); }
    if (diff || own.some(value => value < 0)) return null;
    members.forEach((line, i) => { line.vatAmount = own[i] / 100; line.grossAmount = (cents(line.netAmount) + own[i]) / 100; });
  }
  if (lines.some(line => !groups.some(group => group.rate === line.vatRate))
    || lines.reduce((t, l) => t + cents(l.vatAmount), 0) !== cents(totals.vatAmount)) return null;
  return {source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount)};
}
