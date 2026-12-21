// Entersoft "Τιμολόγιο Πώλησης - Δελτίο αποστολής" delivered through
// e-invoicing.gr (e.g. ΚΑΠΝΟΠΟΛΙΣ). myDATA carries one bare aggregate per VAT
// category; the printed original lists every item over one or more pages:
//   code · description… · [Xn] · unit · qty · price(5dp) · value(3dp) ·
//   [disc1%] · [disc2%] · disc€ · final · VAT%
// Lines are returned only when every row reconciles (qty × price = value,
// value − disc€ = final), every VAT group equals both the printed totals block
// and the myDATA aggregate, and every token of each page's item area is used.
const HEADER = ['ΚΩΔΙΚΟΣ', 'ΠΕΡΙΓΡΑΦΗ', 'Μ/Μ', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ ΜΟΝ.', 'ΑΞΙΑ ΠΡΟ', 'ΕΚΠΤ.1', 'ΕΚΠΤ.2', 'ΕΚΠΤ.€', 'ΤΕΛΙΚΗ ΑΞΙΑ', 'ΦΠΑ%'];
const TOTALS_HEADER = ['ΚΑΘΑΡΗ ΑΞΙΑ', '% ΦΠΑ', 'ΑΞΙΑ ΦΠΑ', 'ΑΞΙΑ ΠΡΟ', 'ΕΚΠΤΩΣΗ', 'ΑΞΙΑ ΜΕΤΑ', 'ΣΥΝΟΛΟ ΦΠΑ', 'ΓΕΝΙΚΟ ΣΥΝΟΛΟ', 'ΤΕΛΙΚΗ ΑΞΙΑ', 'ΠΡΟΗΓ. ΥΠΟΛΟΙΠΟ', 'ΝΕΟ ΥΠΟΛΟΙΠΟ'];
const PAGE_START = 'ΣΤΟΙΧΕΙΑ ΣΥΜΒΑΛΛΟΜΕΝΟΥ';
const ITEMS_END = '#______________________________#';
const RATES = new Set([0, 6, 13, 24]);

// Fixed-point parser for printed Greek numbers: 2.133,91 → 213391 at scale 2.
function fixed(token, scale) {
  const match = new RegExp(`^(\\d{1,3}(?:\\.\\d{3})*|\\d{1,9}),(\\d{${scale}})$`).exec(token || '');
  return match ? Number(match[1].replaceAll('.', '') + match[2]) : NaN;
}
const money = token => fixed(token, 2);
const signedMoney = token => (token?.startsWith('-') ? -money(token.slice(1)) : money(token));
const isUnit = token => /^[A-Za-zΑ-Ωα-ω]{1,6}\.?$/.test(token || '') && !/^X\d+$/.test(token);

// Words of the description are separate tokens; joining them back is the
// printed text. The row is anchored on unit, quantity, price and value.
function rowAt(tokens, index) {
  const quantity = money(tokens[index + 1]);
  const price = fixed(tokens[index + 2], 5);
  const value = fixed(tokens[index + 3], 3);
  if (!isUnit(tokens[index]) || ![quantity, price, value].every(Number.isFinite)) return null;
  const amounts = [];
  let cursor = index + 4;
  while (cursor < tokens.length && amounts.length < 5 && Number.isFinite(money(tokens[cursor]))) amounts.push(money(tokens[cursor++]));
  const rate = /^\d{1,2}$/.test(tokens[cursor] || '') ? Number(tokens[cursor]) : NaN;
  if (amounts.length < 2 || amounts.length > 4 || !RATES.has(rate)) return null;
  const [discount, final] = amounts.slice(-2);
  const percents = amounts.slice(0, -2);
  return { end: cursor, quantity, price, value, percents, discount, final, rate };
}

const HANDWRITTEN_STAMP = [/^ΧΕΙΡΟΓΡΑΦΟ$/, /^Ημ\/νία:$/, /^\d{2}\/\d{2}\/\d{4}$/, /^\d{2}:\d{2}$/,
  /^Ημ\/νία$/, /^έκδοσης:$/, /^\d{2}\/\d{2}\/\d{4}$/, /^\d{2}:\d{2}:\d{2}$/];
const isHandwrittenStamp = slice => slice.length === HANDWRITTEN_STAMP.length && HANDWRITTEN_STAMP.every((pattern, index) => pattern.test(slice[index]));

function pageAreas(tokens, pageCount) {
  const areas = [];
  for (let page = 1; page <= pageCount; page++) {
    const markers = tokens.flatMap((token, index) => (token === `${page}/${pageCount}` ? [index] : []));
    if (markers.length !== 1) return null;
    const start = markers[0] + 1;
    if (areas.length && start <= areas.at(-1).stop) return null;
    const stopToken = page === pageCount ? ITEMS_END : PAGE_START;
    let stop = tokens.indexOf(stopToken, start);
    if (stop < 0) return null;
    // Handwritten invoices (series ΤΔΑ-ΕΧ) print a fixed stamp just before the
    // end of the items: ΧΕΙΡΟΓΡΑΦΟ, its date/time and the issue date/time.
    if (page === pageCount && stop - 8 >= start && isHandwrittenStamp(tokens.slice(stop - 8, stop))) stop -= 8;
    areas.push({ start, stop });
  }
  return areas;
}

export function parseEntersoftLines(text, pageCount, totals, groups) {
  if (typeof text !== 'string' || text.length > 400000 || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10) return null;
  if (!Array.isArray(groups) || !groups.length || groups.length > 4) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  const headers = tokens.flatMap((token, index) => (HEADER.every((label, offset) => tokens[index + offset] === label) ? [index] : []));
  if (headers.length !== pageCount || tokens.filter(token => token === ITEMS_END).length !== 1) return null;
  const areas = pageAreas(tokens, pageCount);
  if (!areas) return null;

  const lines = [];
  let valueSum = 0, discountSum = 0;
  for (const { start, stop } of areas) {
    let offset = start;
    while (offset < stop) {
      // The first unit-like token followed by quantity/price/value closes the description.
      let anchor = -1;
      for (let index = offset + 2; index < stop && index - offset <= 40; index++) {
        if (rowAt(tokens, index)) { anchor = index; break; }
      }
      if (anchor < 0 || lines.length >= 400) return null;
      const row = rowAt(tokens, anchor);
      if (row.end >= stop) return null;
      const code = tokens[offset];
      const words = tokens.slice(offset + 1, anchor);
      if (/^X\d+$/.test(words.at(-1) || '')) words.pop();
      const description = words.join(' ');
      if (!/^[0-9A-Z][0-9A-Z.-]{1,19}$/.test(code) || !description || description.length > 250) return null;
      // value has 3 decimals; price 5. qty × price must give the printed value.
      const product = row.quantity * row.price; // scale 2 + 5 = 7
      if (row.quantity <= 0 || row.price <= 0 || Math.abs(product - row.value * 10000) > 5000 + row.quantity * 5) return null;
      if (row.percents.some(percent => percent > 10000) || row.discount > row.value
        || Math.abs(row.value - row.discount * 10 - row.final * 10) > 5 || row.final <= 0) return null;
      lines.push({ lineNumber: lines.length + 1, itemCode: code, description, quantity: row.quantity / 100, unit: 'τεμ.',
        netCents: row.final, vatRate: row.rate });
      valueSum += row.value; discountSum += row.discount;
      offset = row.end + 1;
    }
  }
  if (!lines.length) return null;

  // Every VAT group must equal the myDATA aggregate for its category.
  const byRate = new Map();
  for (const line of lines) byRate.set(line.vatRate, (byRate.get(line.vatRate) || 0) + line.netCents);
  const xml = new Map(groups.map(group => [group.rate, group]));
  if (xml.size !== groups.length || byRate.size !== xml.size) return null;
  for (const [rate, net] of byRate) if (!xml.has(rate) || Math.round(xml.get(rate).net * 100) !== net) return null;

  // Printed totals block: group 1, document totals, balances, then groups 2 and 3.
  const footer = tokens.findIndex((token, index) => TOTALS_HEADER.every((label, offset) => tokens[index + offset] === label));
  if (footer < 0) return null;
  const values = tokens.slice(footer + TOTALS_HEADER.length, footer + TOTALS_HEADER.length + 17);
  const net = Math.round(Number(totals?.netAmount) * 100), vat = Math.round(Number(totals?.vatAmount) * 100);
  const gross = Math.round(Number(totals?.grossAmount) * 100);
  const totalValue = Math.round(valueSum / 10);
  if (net + vat !== gross || money(values[3]) !== totalValue || money(values[4]) !== discountSum
    || money(values[5]) !== net || money(values[6]) !== vat || money(values[7]) !== gross || money(values[8]) !== gross
    || !Number.isFinite(signedMoney(values[9])) || !Number.isFinite(signedMoney(values[10]))) return null;
  const printedGroups = [[0, 1, 2], [11, 12, 13], [14, 15, 16]].map(([n, r, v]) => ({ net: money(values[n]), rate: money(values[r]), vat: money(values[v]) }));
  if (printedGroups.some(group => ![group.net, group.rate, group.vat].every(Number.isFinite))) return null;
  const printedUsed = printedGroups.filter(group => group.net || group.vat);
  if (printedUsed.length !== byRate.size) return null;
  for (const group of printedUsed) {
    if (group.rate % 100 || byRate.get(group.rate / 100) !== group.net
      || Math.round(xml.get(group.rate / 100).vat * 100) !== group.vat) return null;
  }

  // Per-line VAT: rounded share, with the group's rounding cents on its largest line.
  const out = [];
  for (const [rate, groupNet] of byRate) {
    const members = lines.filter(line => line.vatRate === rate);
    const target = Math.round(xml.get(rate).vat * 100);
    const shares = members.map(line => Math.round(line.netCents * rate / 100));
    const diff = target - shares.reduce((sum, value) => sum + value, 0);
    if (Math.abs(diff) > members.length || (rate === 0 && target !== 0) || groupNet <= 0) return null;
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
