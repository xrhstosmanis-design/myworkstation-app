// 27/12/2026: Softone (ENTERSOFTONE) originals through einvoice.s1ecos.gr whose rows are sold in a
// sales unit (e.g. Κιβώτια) and also state the pieces (e.g. PREMIUM BRANDS ΤΙΜ 7523). myDATA has one
// aggregate per VAT category; the rows come only from the stored, checksummed original:
//   code · description · qty sales unit · pieces Τεμάχια · price · disc% · disc · net · total disc · VAT% · VAT · total
// A row is accepted only when qty × price − disc = net, disc = qty × price × disc% and the total
// discount, VAT = net × VAT%, printed total = net + VAT (±1 cent). The lines are returned in pieces with the printed net.
const header = 'Κωδικός Περιγραφή Ποσότητα Πωλ ΜΜ πωλ . Ποσότητα M.M. Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό'.split(' ');
const end = ['Εκπτώσεις', '/', 'Χρεώσεις'];
const salesUnits = new Set(['Κιβώτια', 'Τεμάχια', 'Συσκευασίες']);
const vatRates = new Set([0, 4, 6, 9, 13, 17, 24]);
const moneyPattern = /^(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const amount = value => moneyPattern.test(value || '') ? Number(value.replaceAll('.', '').replace(',', '')) : NaN;
const cents = value => Math.round(Number(value) * 100);
const at = (tokens, offset, pattern) => pattern.every((value, index) => tokens[offset + index] === value);
const near = (a, b) => Math.abs(a - b) <= 1;

export function parseSoftoneCartonLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 200000 || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20) return null;
  const tokens = text.trim().split(/\s+/);
  const headers = tokens.flatMap((_, index) => at(tokens, index, header) ? [index] : []);
  if (headers.length !== pageCount) return null;
  const lastEnd = tokens.findIndex((_, index) => index > headers.at(-1) && at(tokens, index, end));
  if (lastEnd < 0) return null;
  const lines = [];
  let salesQuantity = 0, discountSum = 0;
  for (const [page, start] of headers.entries()) {
    const stop = headers[page + 1] ?? lastEnd;
    let offset = start + header.length;
    const before = lines.length;
    while (offset < stop) {
      const code = tokens[offset++];
      if (!/^[0-9A-Z][0-9A-Z.\-]{1,24}$/.test(code) || !/\d/.test(code) || lines.length >= 250) return null;
      const description = [];
      while (offset < stop && !(moneyPattern.test(tokens[offset]) && salesUnits.has(tokens[offset + 1])
        && moneyPattern.test(tokens[offset + 2]) && tokens[offset + 3] === 'Τεμάχια')) {
        description.push(tokens[offset++]);
        if (description.length > 40) return null;
      }
      const [qty, unit, pcs, , price, pct, disc, net, totalDisc, rate, vat, gross] = tokens.slice(offset, offset + 12);
      offset += 12;
      const [quantity, pieces, unitPrice, percent, discount, netCents, totalDiscount, vatCents, grossCents] =
        [qty, pcs, price, pct, disc, net, totalDisc, vat, gross].map(amount);
      const text = description.join(' ').replace(/\s+([.,])/g, '$1').replace(/\s*’\s*/g, '’').trim();
      if (offset > stop || !text || text.length > 250 || !salesUnits.has(unit) || !/^\d{1,2}$/.test(rate || '') || !vatRates.has(Number(rate))
        || !(quantity > 0 && pieces > 0 && unitPrice >= 0 && percent >= 0 && percent <= 10000 && discount >= 0 && netCents >= 0 && vatCents >= 0)
        || (unit === 'Τεμάχια' && pieces !== quantity)
        || discount !== totalDiscount || !near(Math.round(quantity * unitPrice / 100) - discount, netCents)
        || !near(Math.round(quantity * unitPrice / 100 * percent / 10000), discount)
        || !near(Math.round(netCents * Number(rate) / 100), vatCents) || !near(grossCents, netCents + vatCents)) return null;
      salesQuantity += quantity; discountSum += discount;
      lines.push({lineNumber: lines.length + 1, itemCode: code, description: text, quantity: pieces / 100, unit: 'τεμ.',
        salesQuantity: quantity / 100, salesUnit: unit, netAmount: netCents / 100, vatRate: Number(rate), vatAmount: vatCents / 100,
        // The printed line total adds the unrounded VAT (50,74 + 6,59 → 57,34); keep net + VAT.
        grossAmount: (netCents + vatCents) / 100});
    }
    if (lines.length === before) return null;
  }
  const label = (sequence) => {
    const index = tokens.findIndex((_, i) => i > lastEnd && at(tokens, i, sequence));
    return index < 0 ? NaN : amount(tokens[index + sequence.length]);
  };
  const printedNet = label(['Σύνολο', 'Καθαρού', 'Ποσού']), printedVat = label(['Σύνολο', 'Φ', '.', 'Π', '.', 'Α']);
  const printedGross = label(['Συνολική', 'Αξία']), printedDiscount = label(['Σύνολο', 'Εκπτώσεων']);
  const sum = key => lines.reduce((total, line) => total + cents(line[key]), 0);
  if (printedNet !== cents(totals.netAmount) || printedVat !== cents(totals.vatAmount) || printedGross !== cents(totals.grossAmount)
    || sum('netAmount') !== printedNet || sum('vatAmount') !== printedVat || sum('grossAmount') !== printedGross) return null;
  // Printed cross-checks when present: «Σύνολο Εκπτώσεων» and «Σύνολο Τεμαχίων» (= sum of the sales quantities).
  const pieceLabel = tokens.findIndex((_, i) => i > lastEnd && at(tokens, i, ['Σύνολο', 'Τεμαχίων']));
  if (pieceLabel >= 0 && /^\d+$/.test(tokens[pieceLabel + 2] || '') && Number(tokens[pieceLabel + 2]) * 100 !== salesQuantity) return null;
  if (!Number.isNaN(printedDiscount) && printedDiscount !== discountSum) return null;
  return {source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount)};
}
