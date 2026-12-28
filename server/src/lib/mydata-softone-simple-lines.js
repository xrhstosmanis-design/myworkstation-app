// 28/12/2026: Softone (ENTERSOFTONE) originals through einvoice.s1ecos.gr with the simple row layout
// (e.g. ΚΩΣΤΑΡΟΓΛΟΥ, Coca-Cola products):
//   code · description · qty · unit · qty 2 · unit price · net · VAT% · VAT · total
// myDATA has one aggregate per VAT category; the rows come only from the stored, checksummed original.
// The printed unit price is a list price: some rows carry an unprinted promotional discount, so the
// net is never more than qty × price. A row is accepted only when VAT = net × VAT% and total = net + VAT
// (±1 cent); free rows print 0,00. The printed totals (no discounts), the VAT analysis and myDATA must
// equal the rows. Lines carry the printed net and VAT.
const header = 'Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 Τιμή Μονάδας Καθαρή Αξία Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό'.split(' ');
const end = ['Ανάλυση', 'ΦΠΑ', 'ΦΠΑ', '%', 'Καθαρό', 'Ποσό', 'ανά', '%', 'ΦΠΑ', 'Ποσό', 'ΦΠΑ'];
const footer = ['Σύνολο', 'Εκπτώσεων', '0,00', 'Σύνολο', 'Καθαρού', 'Ποσού'];
const units = new Set(['ΤΕΜ', 'ΚΙΒ', 'ΣΥΣ', 'ΠΑΚ', 'ΚΙΛ', 'ΛΙΤ']);
const vatRates = new Set([0, 4, 6, 9, 13, 17, 24]);
const moneyPattern = /^(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const amount = value => moneyPattern.test(value || '') ? Number(value.replaceAll('.', '').replace(',', '')) : NaN;
const cents = value => Math.round(Number(value) * 100);
const at = (tokens, offset, pattern) => pattern.every((value, index) => tokens[offset + index] === value);
const near = (a, b) => Math.abs(a - b) <= 1;

export function parseSoftoneSimpleLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 200000 || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20) return null;
  const tokens = text.trim().split(/\s+/);
  const headers = tokens.flatMap((_, index) => at(tokens, index, header) ? [index] : []);
  if (!headers.length || headers.length > pageCount || headers.length < pageCount - 1) return null;
  const ends = tokens.flatMap((_, index) => at(tokens, index, end) ? [index] : []);
  if (ends.length !== 1 || ends[0] < headers.at(-1)) return null;
  const lines = [];
  for (const [page, start] of headers.entries()) {
    const stop = headers[page + 1] ?? ends[0];
    let offset = start + header.length;
    const before = lines.length;
    while (offset < stop) {
      const code = tokens[offset++];
      if (!/^\d{3,15}$/.test(code) || lines.length >= 250) return null;
      const description = [];
      while (offset < stop && !(moneyPattern.test(tokens[offset]) && units.has(tokens[offset + 1]) && moneyPattern.test(tokens[offset + 2]))) {
        description.push(tokens[offset++]);
        if (description.length > 30) return null;
      }
      const [qty, unit, secondQty, price, net, rate, vat, gross] = tokens.slice(offset, offset + 8);
      offset += 8;
      const [quantity, second, unitPrice, netCents, vatCents, grossCents] = [qty, secondQty, price, net, vat, gross].map(amount);
      const vatRate = /^\d{1,2}$/.test(rate || '') ? Number(rate) : NaN;
      if (offset > stop || !description.length || description.join(' ').length > 250 || !units.has(unit)
        || !(quantity > 0 && second >= 0 && unitPrice >= 0 && netCents >= 0 && vatCents >= 0 && grossCents >= 0)
        || !vatRates.has(vatRate) || !near(Math.round(netCents * vatRate / 100), vatCents) || !near(netCents + vatCents, grossCents)
        // An unprinted promotion may lower the net, never raise it.
        || netCents > Math.round(quantity * unitPrice / 100) + 1) return null;
      lines.push({lineNumber: lines.length + 1, itemCode: code, description: description.join(' '),
        quantity: quantity / 100, unit: 'τεμ.', netAmount: netCents / 100, vatRate, vatAmount: vatCents / 100,
        grossAmount: (netCents + vatCents) / 100});
    }
    if (lines.length === before) return null;
  }
  // «ΦΠΑ % Καθαρό Ποσό ανά % ΦΠΑ Ποσό ΦΠΑ» rate% · net · VAT triples.
  const byRate = new Map();
  for (const line of lines) {
    const group = byRate.get(line.vatRate) || {net: 0, vat: 0};
    group.net += cents(line.netAmount); group.vat += cents(line.vatAmount);
    byRate.set(line.vatRate, group);
  }
  let index = ends[0] + end.length;
  const printed = new Map();
  while (/^\d{1,2},00%$/.test(tokens[index] || '')) {
    const groupRate = Number(tokens[index].slice(0, -4));
    if (printed.has(groupRate)) return null;
    printed.set(groupRate, {net: amount(tokens[index + 1]), vat: amount(tokens[index + 2])});
    index += 3;
  }
  if (printed.size !== byRate.size) return null;
  for (const [groupRate, group] of byRate) {
    const shown = printed.get(groupRate);
    if (!shown || shown.net !== group.net || shown.vat !== group.vat) return null;
  }
  const summary = tokens.findIndex((_, i) => i > ends[0] && at(tokens, i, footer));
  if (summary < 0 || !at(tokens, summary + 7, ['Σύνολο', 'Φ', '.', 'Π', '.', 'Α']) || !at(tokens, summary + 14, ['Συνολική', 'Αξία'])) return null;
  const sums = {netAmount: 0, vatAmount: 0, grossAmount: 0};
  for (const line of lines) for (const key of Object.keys(sums)) sums[key] += cents(line[key]);
  for (const [key, printedValue] of [['netAmount', tokens[summary + 6]], ['vatAmount', tokens[summary + 13]], ['grossAmount', tokens[summary + 16]]]) {
    if (amount(printedValue) !== cents(totals[key]) || amount(printedValue) !== sums[key]) return null;
  }
  return {source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount)};
}
