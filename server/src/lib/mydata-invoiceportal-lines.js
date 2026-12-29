// 27/12/2026: printed rows of the invoiceportal.gr one-page invoice (e.g. DELI TERRA, bakery goods).
// The myDATA XML lines carry quantity, unit, net and VAT but no description or code. The PDF
// contributes only the description; quantity, unit, net and VAT stay those of the XML line at the
// same position. The PDF is accepted only when every printed row agrees with its XML line:
//   description tokens · unit (Τεμάχια/Κιλά/Λίτρα) · qty · unit price · net · VAT% · line total
// - same number of rows as XML lines; printed unit = XML measurementUnit (1/2/3);
// - printed qty = XML quantity, printed net = XML net, VAT% = XML category, total = XML net + VAT;
// - qty × unit price within one cent of the net;
// - footer «Ποσότητα» = Σ quantities, «Καθαρή Αξία» / «Αξία Φ.Π.Α» / «ΣΥΝΟΛΟ» = myDATA totals.
const HEADER = ['ΠΕΡΙΓΡΑΦΗ', 'MM', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ', 'ΜΟΝ', '.', 'ΚΑΘΑΡΗ', 'ΑΞΙΑ', 'ΦΠΑ', '%', 'ΣΥΝΟΛΙΚΗ', 'ΑΞΙΑ'];
const SUMMARY = ['ΦΠΑ', '%', 'ΑΞΙΑ', 'ΦΠΑ'];
const UNITS = new Map([['Τεμάχια', 1], ['Κιλά', 2], ['Λίτρα', 3]]);
const VAT = new Map([[1, 24], [2, 13], [3, 6], [4, 17], [5, 9], [6, 4], [7, 0], [8, 0]]);

// Dot-decimal amount (up to `places` decimals, optional « EUR») as integer units; null otherwise.
function amount(token, places, eur = false) {
  const match = new RegExp(`^(\\d{1,9})(?:\\.(\\d{1,${places}}))?${eur ? ' EUR' : ''}$`).exec(token ?? '');
  if (!match) return null;
  return Number(match[1]) * 10 ** places + Number((match[2] ?? '').padEnd(places, '0'));
}
const units = (value, places) => Math.round(Number(value) * 10 ** places);
const at = (tokens, sequence, from = 0) => {
  for (let i = from; i <= tokens.length - sequence.length; i++) if (sequence.every((name, n) => tokens[i + n] === name)) return i;
  return -1;
};
// pdf.js splits a description at every punctuation mark: «ΧΡΙΣ», «.», «ΣΟΚ» → «ΧΡΙΣ.ΣΟΚ».
export function joinInvoiceportalDescription(parts) {
  return parts.join(' ').replace(/\s*([.\-/,])\s*/g, '$1').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
    .replace(/(\(\d+)\s+/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

export function parseInvoiceportalLines(text, pageCount, {xmlLines, totalNet, totalVat, totalGross}) {
  if (pageCount !== 1 || typeof text !== 'string' || !Array.isArray(xmlLines) || !xmlLines.length || xmlLines.length > 200) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  if (!tokens.includes('https://invoiceportal.gr')) return null;
  const start = at(tokens, HEADER), end = at(tokens, SUMMARY, start + HEADER.length);
  if (start < 0 || end < 0 || at(tokens, HEADER, start + 1) >= 0) return null;
  const lines = [];
  let i = start + HEADER.length, quantitySum = 0;
  while (i < end) {
    const xml = xmlLines[lines.length];
    if (!xml) return null;
    const description = [];
    while (i < end && !UNITS.has(tokens[i]) && description.length < 40) description.push(tokens[i++]);
    const unit = UNITS.get(tokens[i++]);
    if (!description.length || !unit || i + 5 > end) return null;
    const quantity = amount(tokens[i++], 3), price = amount(tokens[i++], 4), net = amount(tokens[i++], 2);
    const rate = /^(\d{1,2})%$/.exec(tokens[i++])?.[1], total = amount(tokens[i++], 2);
    if (quantity === null || price === null || net === null || rate === undefined || total === null || quantity <= 0) return null;
    // Every printed figure must equal the XML line at the same position.
    if (unit !== Number(xml.measurementUnit) || quantity !== units(xml.quantity, 3) || net !== units(xml.netValue, 2)
      || Number(rate) !== VAT.get(Number(xml.vatCategory)) || total !== units(xml.netValue, 2) + units(xml.vatAmount, 2)) return null;
    if (Math.abs(Math.round(quantity * price / 10 ** 5) - net) > 1) return null;
    const text = joinInvoiceportalDescription(description);
    if (!text || text.length > 250) return null;
    lines.push({description: text, quantity: quantity / 1000, unit: tokens[i - 6]});
    quantitySum += quantity;
  }
  if (lines.length !== xmlLines.length) return null;
  // Footer: «Ποσότητα» Σ · «Καθαρή Αξία» · «Αξία Φ.Π.Α» · «ΣΥΝΟΛΟ».
  const qtyAt = at(tokens, ['Σύνολα', 'Ποσότητα'], end), netAt = at(tokens, ['Καθαρή', 'Αξία'], end);
  const vatAt = at(tokens, ['Αξία', 'Φ', '.', 'Π', '.', 'Α'], end), grossAt = tokens.indexOf('ΣΥΝΟΛΟ', end);
  if (qtyAt < 0 || netAt < 0 || vatAt < 0 || grossAt < 0) return null;
  if (amount(tokens[qtyAt + 2], 3) !== quantitySum || amount(tokens[netAt + 2], 2, true) !== units(totalNet, 2)
    || amount(tokens[vatAt + 6], 2, true) !== units(totalVat, 2) || amount(tokens[grossAt + 1], 2, true) !== units(totalGross, 2)) return null;
  return {lines};
}
