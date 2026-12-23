// Entersoft ONE «simple» layout delivered through e-invoicing.gr (e.g. ΜΑΝΕΤΑΣ):
// invoices («Τιμολόγιο Πώλησης ‐ Δελτίο αποστολής») and credits («Πιστωτικό …»).
// myDATA carries one bare aggregate per VAT category; the printed original lists:
//   code · description · unit · qty · price · value · disc€ · net · VAT%
// followed by «Αξία προ έκπτωσης / Έκπτωση / Επιβάρυνση / Καθαρή Αξία / Φ.Π.Α /
// ΤΕΛΙΚΗ ΑΞΙΑ» and «ΑΝΑΛΥΣΗ ΦΠΑ» (rate · net · VAT). Lines are returned only when
// every row reconciles (qty × price = value, value − disc = net), every token of
// the item area is used, and all printed totals equal the rows and myDATA.
const HEADER = ['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'ΜΜ', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ ΜΟΝ.', 'ΑΞΙΑ ΠΡΟ ΕΚΠΤ.', 'ΕΚΠΤ.', 'ΚΑΘΑΡΗ ΑΞΙΑ', 'ΦΠΑ%'];
const TOTALS = ['Αξία προ έκπτωσης', 'Έκπτωση', 'Επιβάρυνση', 'Καθαρή Αξία', 'Φ.Π.Α', 'ΤΕΛΙΚΗ ΑΞΙΑ'];
const ANALYSIS = ['ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ%', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ'];
const RATES = new Set([0, 4, 6, 9, 13, 17, 24]);

// Printed Greek number at scale 2 (cents): «1.234,56» → 123456. Optional «EUR» suffix.
const cents = (token, suffix = false) => {
  const match = new RegExp(`^(\\d{1,3}(?:\\.\\d{3})*|\\d{1,9}),(\\d{2})${suffix ? 'EUR' : ''}$`).exec(token || '');
  return match ? Number(match[1].replaceAll('.', '') + match[2]) : NaN;
};
const rate = token => { const match = /^(\d{1,2})%$/.exec(token || ''); return match && RATES.has(Number(match[1])) ? Number(match[1]) : NaN; };
const isUnit = token => /^[A-Za-zΑ-Ωα-ω]{1,6}\.?$/.test(token || '');
const isCode = token => /^[0-9A-Za-z][0-9A-Za-z.\-/]{0,29}$/.test(token || '');
const at = (tokens, labels) => tokens.flatMap((_, index) => (labels.every((label, offset) => tokens[index + offset] === label) ? [index] : []));

export function parseEntersoftSimpleLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 400000 || pageCount !== 1) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  const headers = at(tokens, HEADER), footers = at(tokens, TOTALS.slice(0, 1)), analyses = at(tokens, ANALYSIS);
  if (headers.length !== 1 || footers.length !== 1 || analyses.length !== 1) return null;
  const start = headers[0] + HEADER.length, stop = footers[0];
  if (stop - start < 9 || stop - start > 12 * 400) return null;

  // Each row ends with its «NN%» cell; a long description may wrap over 2–4 tokens.
  const rows = [];
  let row = [];
  for (const token of tokens.slice(start, stop)) {
    row.push(token);
    if (Number.isFinite(rate(token))) { rows.push(row); row = []; }
  }
  if (row.length || !rows.length || rows.length > 400) return null;
  const lines = [];
  let valueSum = 0, discountSum = 0;
  for (const cells of rows) {
    if (cells.length < 9 || cells.length > 12) return null;
    const code = cells[0], words = cells.slice(1, -7), unit = cells.at(-7);
    const description = words.join(' ');
    const [quantity, price, value, discount, net] = cells.slice(-6, -1).map(token => cents(token));
    const vatRate = rate(cells.at(-1));
    if (!isCode(code) || !description || description.length > 250 || !isUnit(unit)
      || words.some(word => Number.isFinite(cents(word)) || Number.isFinite(rate(word)))
      || ![quantity, price, value, discount, net, vatRate].every(Number.isFinite)) return null;
    // qty (2 dp) × price (2 dp) = value (2 dp) within one cent; value − discount = net exactly.
    if (quantity <= 0 || price <= 0 || net <= 0 || Math.abs(quantity * price - value * 100) > 100 || value - discount !== net) return null;
    lines.push({ lineNumber: lines.length + 1, itemCode: code, description, quantity: quantity / 100, unit, netCents: net, vatRate });
    valueSum += value; discountSum += discount;
  }

  // «Αξία προ έκπτωσης / Έκπτωση / Επιβάρυνση / Καθαρή Αξία / Φ.Π.Α / ΤΕΛΙΚΗ ΑΞΙΑ», each followed by its amount.
  const footer = TOTALS.map((label, offset) => (tokens[stop + offset * 2] === label ? cents(tokens[stop + offset * 2 + 1], true) : NaN));
  const net = Math.round(Number(totals?.netAmount) * 100), vat = Math.round(Number(totals?.vatAmount) * 100);
  const gross = Math.round(Number(totals?.grossAmount) * 100);
  const lineNet = lines.reduce((sum, line) => sum + line.netCents, 0);
  if (net + vat !== gross || lineNet !== net || footer[0] !== valueSum || footer[1] !== discountSum || footer[2] !== 0
    || footer[3] !== net || footer[4] !== vat || footer[5] !== gross) return null;

  // «ΑΝΑΛΥΣΗ ΦΠΑ»: rate · net · VAT triples, one per rate used by the rows.
  const byRate = new Map();
  for (const line of lines) byRate.set(line.vatRate, (byRate.get(line.vatRate) || 0) + line.netCents);
  const printed = new Map();
  for (let index = analyses[0] + ANALYSIS.length; Number.isFinite(rate(tokens[index])); index += 3) {
    const groupRate = rate(tokens[index]), groupNet = cents(tokens[index + 1], true), groupVat = cents(tokens[index + 2], true);
    if (printed.has(groupRate) || !Number.isFinite(groupNet) || !Number.isFinite(groupVat)) return null;
    printed.set(groupRate, { net: groupNet, vat: groupVat });
  }
  if (printed.size !== byRate.size || [...printed.values()].reduce((sum, group) => sum + group.vat, 0) !== vat) return null;
  for (const [groupRate, groupNet] of byRate) if (printed.get(groupRate)?.net !== groupNet) return null;

  // Per-line VAT: rounded share, with the group's rounding cents on its largest line.
  const out = [];
  for (const [groupRate] of byRate) {
    const members = lines.filter(line => line.vatRate === groupRate);
    const target = printed.get(groupRate).vat;
    const shares = members.map(line => Math.round(line.netCents * groupRate / 100));
    const diff = target - shares.reduce((sum, share) => sum + share, 0);
    if (Math.abs(diff) > members.length || (groupRate === 0 && target !== 0)) return null;
    const largest = members.reduce((best, line, index) => (line.netCents > members[best].netCents ? index : best), 0);
    shares[largest] += diff;
    members.forEach((line, index) => out.push([line, shares[index]]));
  }
  out.sort(([a], [b]) => a.lineNumber - b.lineNumber);
  return {
    source: 'PROVIDER_PDF',
    lines: out.map(([line, vatCents]) => ({
      lineNumber: line.lineNumber, itemCode: line.itemCode, description: line.description, quantity: line.quantity, unit: line.unit,
      netAmount: line.netCents / 100, vatRate: line.vatRate, vatAmount: vatCents / 100, grossAmount: (line.netCents + vatCents) / 100,
    })),
    totalGross: gross / 100,
  };
}
