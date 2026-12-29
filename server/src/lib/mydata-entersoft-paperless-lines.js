// 28/12/2026: Entersoft «Paperless e-Invoicing» layout through e-invoicing.gr (e.g. ΚΑΡΑΔΗΜΑΣ, 1.4 for
// Froneri). myDATA carries one bare aggregate per VAT category; the one-page original lists:
//   code · description · unit · qty (4 dp) · price (4 dp) · value · discount € · net · VAT%
// then «ΠΑΡΑΤΗΡΗΣΕΙΣ:», «Αξία προ έκπτωσης / Έκπτωσεις/Κρατήσεις / Επιβάρυνσεις / Καθαρή Αξία / Φ.Π.Α /
// ΤΕΛΙΚΗ ΑΞΙΑ» and «ΑΝΑΛΥΣΗ ΦΠΑ» (rate · net · VAT, empty 0% slots). Lines are returned only when
// every row reconciles (qty × price = value within a cent, value − discount = net), every token of the
// item area is used, and all printed totals equal the rows and myDATA.
const HEADER = ['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'MM', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ ΜΟΝ.', 'ΑΞΙΑ ΠΡΟ ΕΚΠΤ.', 'ΕΚΠΤ.', 'ΚΑΘΑΡΗ ΑΞΙΑ', 'ΦΠΑ%'];
const TOTALS = ['Αξία προ έκπτωσης', 'Έκπτωσεις/Κρατήσεις', 'Επιβάρυνσεις', 'Καθαρή Αξία', 'Φ.Π.Α', 'ΤΕΛΙΚΗ ΑΞΙΑ'];
const ANALYSIS = ['ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ %', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ'];
// 28/12/2026: retail variant (JUMBO «Τιμολόγιο-Δελτίο Αποστολής (Ταμ.Μηχ.)»): Greek «ΜΜ», quantity 2 dp,
// unit price 2–5 dp, no «ΠΑΡΑΤΗΡΗΣΕΙΣ:» after the rows (the totals follow them directly), singular total
// labels and «ΦΠΑ%» / EUR-suffixed amounts in the analysis.
const RETAIL = {
  header: HEADER.map(label => (label === 'MM' ? 'ΜΜ' : label)),
  totals: ['Αξία προ έκπτωσης', 'Έκπτωση', 'Επιβάρυνση', 'Καθαρή Αξία', 'Φ.Π.Α', 'ΤΕΛΙΚΗ ΑΞΙΑ'],
  analysis: ['ΑΝΑΛΥΣΗ ΦΠΑ', 'ΦΠΑ%', 'ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ', 'ΑΞΙΑ ΦΠΑ'],
};
const RATES = new Set([0, 4, 6, 9, 13, 17, 24]);

const scaled = (token, decimals, suffix = '') => {
  const match = new RegExp(`^(\\d{1,3}(?:\\.\\d{3})*|\\d{1,9}),(\\d{${decimals}})${suffix}$`).exec(token || '');
  return match ? Number(match[1].replaceAll('.', '') + match[2]) : NaN;
};
const cents = (token, suffix = '') => scaled(token, 2, suffix);
const rate = token => { const match = /^(\d{1,2})%$/.exec(token || ''); return match && RATES.has(Number(match[1])) ? Number(match[1]) : NaN; };
const at = (tokens, labels) => tokens.flatMap((_, index) => (labels.every((label, offset) => tokens[index + offset] === label) ? [index] : []));

export function parseEntersoftPaperlessLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 400000 || pageCount !== 1) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  const paperless = at(tokens, HEADER), retail = at(tokens, RETAIL.header);
  if (paperless.length + retail.length !== 1) return null;
  const layout = retail.length ? RETAIL : {header: HEADER, totals: TOTALS, analysis: ANALYSIS};
  const headers = retail.length ? retail : paperless, analyses = at(tokens, layout.analysis);
  // Paperless: rows end at «ΠΑΡΑΤΗΡΗΣΕΙΣ:», then the totals. Retail: the totals follow the rows.
  const notes = retail.length ? at(tokens, [RETAIL.totals[0]]) : at(tokens, ['ΠΑΡΑΤΗΡΗΣΕΙΣ:']);
  if (notes.length !== 1 || analyses.length !== 1) return null;
  const start = headers[0] + layout.header.length, stop = notes[0], first = retail.length ? stop : stop + 1;
  const quantityDecimals = retail.length ? [2] : [4], priceDecimals = retail.length ? [2, 3, 4, 5] : [4];
  const decimal = (token, options) => {
    for (const places of options) { const value = scaled(token, places); if (Number.isFinite(value)) return {value, places}; }
    return null;
  };
  if (stop - start < 8 || stop - start > 11 * 250) return null;

  // Each row ends with its «NN%» cell; a description may wrap over up to 3 tokens.
  const rows = [];
  let row = [];
  for (const token of tokens.slice(start, stop)) {
    row.push(token);
    if (Number.isFinite(rate(token))) { rows.push(row); row = []; }
  }
  if (row.length || !rows.length || rows.length > 250) return null;
  // 28/12/2026: older originals leave the MM cell empty on every row (e.g. NIKOLOPOULOS 05–06/2026):
  // read with the unit first, else with no unit on every row.
  const readRows = withUnit => {
  const lines = [];
  let valueSum = 0, discountSum = 0;
  for (const cells of rows) {
    if (cells.length < (withUnit ? 9 : 8) || cells.length > (withUnit ? 11 : 10)) return null;
    const code = cells[0], words = cells.slice(1, withUnit ? -7 : -6), unit = withUnit ? cells.at(-7) : 'τεμ.';
    // Without a unit, a description must not end in a unit word (rows with and without units do not mix).
    if (!withUnit && /^(τεμάχι[οα]|τεμ\.?|κιβώτι[οα]|συσκευασία|κιλό|λίτρο)$/i.test(cells.at(-7))) return null;
    const description = words.join(' ');
    const quantityCell = decimal(cells.at(-6), quantityDecimals), priceCell = decimal(cells.at(-5), priceDecimals);
    // Quantity and price as exact multiples of 1/10000 and 1/100000.
    const quantity = quantityCell ? quantityCell.value * 10 ** (4 - quantityCell.places) : NaN;
    const price = priceCell ? priceCell.value * 10 ** (5 - priceCell.places) : NaN;
    const [value, discount, net] = cells.slice(-4, -1).map(token => cents(token));
    const vatRate = rate(cells.at(-1));
    if (!/^[0-9A-Za-z][0-9A-Za-z.\-/]{0,29}$/.test(code) || !description || description.length > 250
      || (withUnit && !/^[A-Za-zΑ-Ωα-ωάέήίόύώ]{1,10}\.?$/.test(unit))
      || words.some(word => Number.isFinite(cents(word)) || Number.isFinite(scaled(word, 4)) || Number.isFinite(rate(word)))
      || ![quantity, price, value, discount, net, vatRate].every(Number.isFinite)) return null;
    // qty × price = value (2 dp) within one cent; value − discount = net exactly.
    if (quantity <= 0 || price <= 0 || net <= 0 || Math.abs(quantity * price / 1e7 - value) > 1 || value - discount !== net) return null;
    lines.push({lineNumber: lines.length + 1, itemCode: code, description, quantity: quantity / 10000, unit, netCents: net, vatRate});
    valueSum += value; discountSum += discount;
  }
  return {lines, valueSum, discountSum};
  };
  const read = readRows(true) || readRows(false);
  if (!read) return null;
  const {lines, valueSum, discountSum} = read;

  // Footer labels, each followed by its amount in EUR.
  const footer = layout.totals.map((label, offset) => (tokens[first + offset * 2] === label ? cents(tokens[first + 1 + offset * 2], 'EUR') : NaN));
  const net = Math.round(Number(totals?.netAmount) * 100), vat = Math.round(Number(totals?.vatAmount) * 100);
  const gross = Math.round(Number(totals?.grossAmount) * 100);
  const lineNet = lines.reduce((sum, line) => sum + line.netCents, 0);
  if (net + vat !== gross || lineNet !== net || footer[0] !== valueSum || footer[1] !== discountSum || footer[2] !== 0
    || footer[3] !== net || footer[4] !== vat || footer[5] !== gross || analyses[0] !== first + 12) return null;

  // «ΑΝΑΛΥΣΗ ΦΠΑ»: rate · net · VAT triples; empty slots print «0% 0,00 0,00».
  const byRate = new Map();
  for (const line of lines) byRate.set(line.vatRate, (byRate.get(line.vatRate) || 0) + line.netCents);
  const printed = new Map();
  const suffix = retail.length ? 'EUR' : '';
  for (let index = analyses[0] + layout.analysis.length; Number.isFinite(rate(tokens[index])); index += 3) {
    const groupRate = rate(tokens[index]), groupNet = cents(tokens[index + 1], suffix), groupVat = cents(tokens[index + 2], suffix);
    if (!Number.isFinite(groupNet) || !Number.isFinite(groupVat)) return null;
    if (groupNet === 0 && groupVat === 0) continue;
    if (printed.has(groupRate)) return null;
    printed.set(groupRate, {net: groupNet, vat: groupVat});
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
