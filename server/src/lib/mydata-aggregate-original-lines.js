// Printed-line readers for provider originals whose myDATA XML carries only
// bare aggregates (one line per VAT category, no description or item code).
// Each reader is deterministic and local (no AI, no network): it returns lines
// only when every printed row reconciles internally and the rows add up to the
// printed totals and to the myDATA totals. Anything else returns null, so the
// draft stays as it was and the operator completes it by hand.
//
// Layouts (all verified against stored originals, 21/12/2026):
//  - Entersoft «Πιστωτικό Τιμολόγιο Πώλησης ‐ Δελτίο Επιστροφής» / «Τιμολόγιο»
//    through e-invoicing.gr (ΔΕΛΗΔΑΚΗ ΜΑΡΙΝΑ ΠΤΔ26391 1070):
//      code · description… · unit · qty · price · value · disc · net · NN%
//  - ILYDA vs.gr (ΣΤΕΦΑΝΙΔΗΣ 0 2936), dot decimals:
//      code · description… · qty · unit · [EAN] · price · pre · charge · disc · net · vat · total · rate
//  - Epsilon Digital format 8 turnover credits (ΜΟΥΧΑΛΗΣ 00Ζ 4002/4087), one row,
//    text layer order: code · VAT% · qty · description… · price · value · unit · net · «Κιβώτια:»

const RATES = new Set([0, 4, 6, 9, 13, 17, 24]);
const cents = value => Math.round(Number(value) * 100);
const sum = (lines, key) => lines.reduce((total, line) => total + cents(line[key]), 0);
const commaMoney = token => {
  const match = /^(-?)(\d{1,3}(?:\.\d{3})+|\d{1,9}),(\d{2})$/.exec(token || '');
  return match ? (match[1] ? -1 : 1) * Number(match[2].replaceAll('.', '') + match[3]) : NaN;
};
const commaDecimal = token => {
  const match = /^(\d{1,9}),(\d{2,6})$/.exec(token || '');
  return match ? Number(`${match[1]}.${match[2]}`) : NaN;
};
const isUnit = token => /^[A-Za-zΑ-Ωα-ωΆ-Ώά-ώ]{1,6}\.?$/.test(token || '');
const tokensOf = text => (typeof text === 'string' && text.length <= 200000 ? text.trim().split(/\s+/) : []);
const indexOf = (tokens, pattern, from = 0) => {
  for (let index = from; index + pattern.length <= tokens.length; index++) {
    if (pattern.every((value, offset) => tokens[index + offset] === value)) return index;
  }
  return -1;
};
const totalsMatch = (lines, totals) => sum(lines, 'netAmount') === cents(totals.netAmount)
  && sum(lines, 'vatAmount') === cents(totals.vatAmount)
  && sum(lines, 'netAmount') + sum(lines, 'vatAmount') === cents(totals.grossAmount);

// Spread a printed VAT group over its lines: each line gets net × rate rounded,
// and any rounding remainder (at most one cent per line) goes on the largest line.
function allocateVat(lines, rate, groupVatCents) {
  const own = lines.map(line => Math.round(cents(line.netAmount) * rate / 100));
  const difference = groupVatCents - own.reduce((a, b) => a + b, 0);
  if (Math.abs(difference) > lines.length) return false;
  const largest = lines.reduce((best, line, index) => (cents(line.netAmount) > cents(lines[best].netAmount) ? index : best), 0);
  own[largest] += difference;
  if (own[largest] < 0) return false;
  lines.forEach((line, index) => {
    line.vatAmount = own[index] / 100;
    line.grossAmount = (cents(line.netAmount) + own[index]) / 100;
  });
  return true;
}

const ENTERSOFT_HEADER = 'ΚΩΔΙΚΟΣ ΠΕΡΙΓΡΑΦΗ ΜΜ ΠΟΣΟΤΗΤΑ ΤΙΜΗ ΜΟΝ. ΑΞΙΑ ΠΡΟ ΕΚΠΤ. ΕΚΠΤ. ΚΑΘΑΡΗ ΑΞΙΑ ΦΠΑ%'.split(' ');
const ENTERSOFT_END = ['Αξία', 'προ', 'έκπτωσης'];
const eurAmount = token => commaMoney(String(token || '').replace(/EUR$/, ''));

export function parseEntersoftReturnLines(text, pageCount, totals) {
  const tokens = tokensOf(text);
  if (!tokens.length || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20) return null;
  const headers = [];
  for (let at = indexOf(tokens, ENTERSOFT_HEADER); at >= 0; at = indexOf(tokens, ENTERSOFT_HEADER, at + 1)) headers.push(at);
  const end = indexOf(tokens, ENTERSOFT_END, headers.at(-1) ?? 0);
  if (!headers.length || headers.length > pageCount || end < 0) return null;
  const lines = [];
  for (const [page, start] of headers.entries()) {
    const stop = page + 1 < headers.length ? headers[page + 1] : end;
    let offset = start + ENTERSOFT_HEADER.length;
    // A page may end with its own footer before the next header; rows only up
    // to the first token that cannot start a row are accepted on inner pages.
    while (offset < stop) {
      const code = tokens[offset];
      if (!/^[A-Z0-9][A-Z0-9.-]{2,19}$/.test(code) || !/\d/.test(code) || lines.length >= 250) {
        if (page + 1 < headers.length && lines.length) break;
        return null;
      }
      let anchor = -1;
      for (let index = offset + 2; index < Math.min(stop, offset + 40); index++) {
        if (isUnit(tokens[index]) && [1, 2, 3, 4, 5].every(step => Number.isFinite(commaDecimal(tokens[index + step])))
          && /^\d{1,2}%$/.test(tokens[index + 6] || '')) { anchor = index; break; }
      }
      if (anchor < 0) return null;
      const description = tokens.slice(offset + 1, anchor).join(' ');
      const [quantity, price] = [commaDecimal(tokens[anchor + 1]), commaDecimal(tokens[anchor + 2])];
      const [value, discount, net] = [3, 4, 5].map(step => commaMoney(tokens[anchor + step]));
      const rate = Number(tokens[anchor + 6].slice(0, -1));
      if (!description || description.length > 250 || !(quantity > 0) || !(price >= 0) || !RATES.has(rate)
        || ![value, discount, net].every(Number.isFinite) || net <= 0 || discount < 0
        || Math.abs(Math.round(quantity * price * 100) - value) > 1 || value - discount !== net) return null;
      lines.push({ lineNumber: lines.length + 1, itemCode: code, description, quantity, unit: tokens[anchor],
        netAmount: net / 100, vatRate: rate, vatAmount: 0, grossAmount: net / 100 });
      offset = anchor + 7;
    }
  }
  if (!lines.length) return null;
  // Printed summary: «Καθαρή Αξία X EUR», «Φ.Π.Α Y EUR», «ΤΕΛΙΚΗ ΑΞΙΑ Z EUR», and
  // per-rate «NN% netEUR vatEUR» rows in «ΑΝΑΛΥΣΗ ΦΠΑ».
  const footerNet = indexOf(tokens, ['Καθαρή', 'Αξία'], end);
  const footerVat = indexOf(tokens, ['Φ.Π.Α'], end);
  const footerGross = indexOf(tokens, ['ΤΕΛΙΚΗ', 'ΑΞΙΑ'], end);
  if (footerNet < 0 || footerVat < 0 || footerGross < 0) return null;
  if (eurAmount(tokens[footerNet + 2]) !== cents(totals.netAmount) || eurAmount(tokens[footerVat + 1]) !== cents(totals.vatAmount)
    || eurAmount(tokens[footerGross + 2]) !== cents(totals.grossAmount)) return null;
  const analysis = indexOf(tokens, ['ΑΝΑΛΥΣΗ', 'ΦΠΑ'], end);
  if (analysis < 0) return null;
  const rates = [...new Set(lines.map(line => line.vatRate))];
  for (const rate of rates) {
    const at = indexOf(tokens, [`${rate}%`], analysis + 2);
    const groupNet = eurAmount(tokens[at + 1]), groupVat = eurAmount(tokens[at + 2]);
    const group = lines.filter(line => line.vatRate === rate);
    if (at < 0 || groupNet !== sum(group, 'netAmount') || !Number.isFinite(groupVat) || !allocateVat(group, rate, groupVat)) return null;
  }
  return totalsMatch(lines, totals) ? { source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount) } : null;
}

const ILYDA_HEADER = 'Κωδικός Περιγραφή Ποσότητα Μ.Μ. EN Τιμή Μον. Καθαρό (Προ εκπτ.) Επιβαρ. Εκπτ. Καθαρό ΦΠΑ Τελικό Φ.Π.Α. %'.split(' ');
const ILYDA_END = ['Ανάλυση', 'Φ.Π.Α.'];
const dotDecimal = token => (/^\d{1,9}(?:\.\d{1,6})?$/.test(token || '') ? Number(token) : NaN);
const dotCents = token => (/^\d{1,9}(?:\.\d{1,2})?$/.test(token || '') ? Math.round(Number(token) * 100) : NaN);

export function parseIlydaLines(text, pageCount, totals) {
  const tokens = tokensOf(text);
  if (!tokens.length || pageCount !== 1) return null;
  const start = indexOf(tokens, ILYDA_HEADER);
  const end = start < 0 ? -1 : indexOf(tokens, ILYDA_END, start);
  if (start < 0 || end < 0 || indexOf(tokens, ILYDA_HEADER, start + 1) >= 0) return null;
  const lines = [];
  let offset = start + ILYDA_HEADER.length;
  while (offset < end) {
    const code = tokens[offset];
    if (!/^(?:-|[A-Za-z0-9][A-Za-z0-9./-]{0,29})$/.test(code) || lines.length >= 250) return null;
    let anchor = -1, ean = false;
    for (let index = offset + 2; index < Math.min(end, offset + 40); index++) {
      if (!Number.isFinite(dotDecimal(tokens[index])) || !isUnit(tokens[index + 1])) continue;
      ean = /^\d{8,14}$/.test(tokens[index + 2] || '') && Number.isFinite(dotDecimal(tokens[index + 10]));
      const numbers = tokens.slice(index + (ean ? 3 : 2), index + (ean ? 11 : 10));
      if (numbers.length === 8 && numbers.every(token => Number.isFinite(dotDecimal(token)))) { anchor = index; break; }
    }
    if (anchor < 0) return null;
    const description = tokens.slice(offset + 1, anchor).join(' ');
    const quantity = dotDecimal(tokens[anchor]);
    const first = anchor + (ean ? 3 : 2);
    const price = dotDecimal(tokens[first]);
    const [pre, charge, discount, net, vat, total] = tokens.slice(first + 1, first + 7).map(dotCents);
    const rate = dotDecimal(tokens[first + 7]);
    if (!description || description.length > 250 || !(quantity > 0) || !(price >= 0) || !RATES.has(rate)
      || ![pre, charge, discount, net, vat, total].every(Number.isFinite) || net <= 0
      || Math.abs(Math.round(quantity * price * 100) - pre) > 1 || pre + charge - discount !== net
      || Math.abs(Math.round(net * rate / 100) - vat) > 1 || net + vat !== total) return null;
    lines.push({ lineNumber: lines.length + 1, itemCode: code === '-' ? null : code, description, quantity, unit: tokens[anchor + 1],
      netAmount: net / 100, vatRate: rate, vatAmount: vat / 100, grossAmount: total / 100 });
    offset = first + 8;
  }
  if (!lines.length) return null;
  const net = indexOf(tokens, ['Σύνολο', 'Καθαρού', 'Ποσού'], end);
  const vat = indexOf(tokens, ['Σύνολο', 'Φ.Π.Α'], end);
  const gross = indexOf(tokens, ['ΠΛΗΡΩΤΕΟ', 'ΠΟΣΟ', 'ΠΕΛΑΤΗ'], end);
  if (net < 0 || vat < 0 || gross < 0 || dotCents(tokens[net + 3]) !== cents(totals.netAmount)
    || dotCents(tokens[vat + 2]) !== cents(totals.vatAmount) || dotCents(tokens[gross + 3]) !== cents(totals.grossAmount)) return null;
  return totalsMatch(lines, totals) ? { source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount) } : null;
}

// Epsilon Digital format 8 credit with exactly one printed row.
const EPSILON_ROW = /(?:^|\s)(\d{6}) (\d{1,2},\d{2}) (\d{1,6}) (\S.{0,200}?) (\d{1,9},\d{5,6}) (\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,9},\d{2}) ([A-Za-zΑ-Ωα-ω]{1,6}\.?) (\d{1,3}(?:\.\d{3})*,\d{2}|\d{1,9},\d{2}) Κιβώτια:/g;

export function parseEpsilonCreditLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 200000 || pageCount !== 1 || !/Πιστωτικό/.test(text)) return null;
  const flat = text.trim().split(/\s+/).join(' ');
  const rows = [...flat.matchAll(EPSILON_ROW)];
  if (rows.length !== 1) return null;
  const [, code, vatPercent, qty, description, priceToken, valueToken, unit, netToken] = rows[0];
  const rate = commaMoney(vatPercent) / 100;
  const quantity = Number(qty), price = commaDecimal(priceToken);
  const value = commaMoney(valueToken), net = commaMoney(netToken);
  if (!RATES.has(rate) || !(quantity > 0) || !(price >= 0) || value !== net || net !== cents(totals.netAmount)
    || Math.abs(Math.round(quantity * price * 100) - net) > 1 || /\d,\d{2}\s/.test(`${description} `)) return null;
  const vat = cents(totals.vatAmount);
  if (Math.abs(Math.round(net * rate / 100) - vat) > 1 || net + vat !== cents(totals.grossAmount)) return null;
  const lines = [{ lineNumber: 1, itemCode: code, description, quantity, unit, netAmount: net / 100, vatRate: rate,
    vatAmount: vat / 100, grossAmount: (net + vat) / 100 }];
  return totalsMatch(lines, totals) ? { source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount) } : null;
}

// 30/12/2026: PDF of the free AADE «timologio» application (mydatapi.aade.gr), e.g. ΚΟΣΣΙΕΡΗ 0 3601.
// Header «Κωδ. Περιγραφή Ποσότητα Μ.Μ. Τιμή (€) Έκπτωση (€) Αξία (€) ΦΠΑ % ΦΠΑ (€) Τελ. Αξία (€) A/A», then rows
//   A/A · code · description… · qty · [unit] · price · discount · net · NN% · VAT · total
// and «Σύνολα discount net VAT total». The unit is empty on service rows (e.g. «ΜΕΤΑΦΟΡΙΚΑ 1 6,05 …»).
const AADE_HEADER = 'Κωδ. Περιγραφή Ποσότητα Μ.Μ. Τιμή (€) Έκπτωση (€) Αξία (€) ΦΠΑ % ΦΠΑ (€) Τελ. Αξία (€) A/A'.split(' ');
const AADE_PIECES = new Set(['τμχ', 'τμχ.', 'τεμ', 'τεμ.', 'ΤΕΜ', 'ΤΜΧ']);
const AADE_KILOS = new Set(['κιλ', 'κιλ.', 'κιλά', 'Κιλά', 'ΚΙΛ', 'ΚΙΛΑ', 'kg', 'Kg', 'KG']);
const aadeQuantity = token => {
  const match = /^(\d{1,7})(?:,(\d{1,6}))?$/.exec(token || '');
  return match ? Number(`${match[1]}.${match[2] || '0'}`) : NaN;
};
const aadeRate = token => {
  const match = /^(\d{1,2})%$/.exec(token || '');
  return match && RATES.has(Number(match[1])) ? Number(match[1]) : NaN;
};

export function parseAadeTimologioLines(text, pageCount, totals) {
  const tokens = tokensOf(text);
  if (!tokens.length || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20) return null;
  // 31/12/2026: every page repeats the header (e.g. ΠΑΠΑΔΟΠΟΥΛΟΣ Α 277, 3 pages); rows continue after
  // «Σελίδα k από N … header» and «Σύνολα» follows the last header.
  const headers = [];
  for (let at = indexOf(tokens, AADE_HEADER); at >= 0; at = indexOf(tokens, AADE_HEADER, at + 1)) headers.push(at);
  if (headers.length !== pageCount) return null;
  const start = headers[0];
  const end = indexOf(tokens, ['Σύνολα'], headers.at(-1));
  if (end < 0 || indexOf(tokens, ['Σύνολα'], end + 1) >= 0) return null;
  let page = 1;
  const lines = [];
  let offset = start + AADE_HEADER.length;
  while (offset < end) {
    if (tokens[offset] === 'Σελίδα') {
      if (tokens[offset + 1] !== String(page) || tokens[offset + 2] !== 'από' || tokens[offset + 3] !== String(pageCount)
        || page >= pageCount || headers[page] <= offset) return null;
      offset = headers[page] + AADE_HEADER.length;
      page++;
      continue;
    }
    if (tokens[offset] !== String(lines.length + 1) || lines.length >= 250) return null;
    const pageEnd = page < pageCount ? indexOf(tokens, ['Σελίδα'], offset) : end;
    if (pageEnd < 0) return null;
    const code = tokens[offset + 1];
    if (!/^[A-Za-zΑ-Ωα-ω0-9][A-Za-zΑ-Ωα-ω0-9./-]{0,29}$/.test(code || '')) return null;
    let row = null;
    for (let index = offset + 3; index < Math.min(pageEnd, offset + 60); index++) {
      const quantity = aadeQuantity(tokens[index]);
      if (!(quantity > 0)) continue;
      const unit = AADE_PIECES.has(tokens[index + 1]) || AADE_KILOS.has(tokens[index + 1]) ? tokens[index + 1] : null;
      const first = index + (unit ? 2 : 1);
      const price = commaDecimal(tokens[first]);
      const [discount, net] = [commaMoney(tokens[first + 1]), commaMoney(tokens[first + 2])];
      const rate = aadeRate(tokens[first + 3]);
      const [vat, total] = [commaMoney(tokens[first + 4]), commaMoney(tokens[first + 5])];
      if (!(price >= 0) || ![discount, net, vat, total, rate].every(Number.isFinite) || first + 6 > pageEnd) continue;
      if (net <= 0 || discount < 0 || Math.abs(Math.round(quantity * price * 100) - discount - net) > 1
        || Math.abs(Math.round(net * rate / 100) - vat) > 1 || net + vat !== total) continue;
      row = {index, quantity, unit, net, rate, vat, total, next: first + 6};
      break;
    }
    if (!row) return null;
    const kilograms = AADE_KILOS.has(row.unit);
    // Pieces are whole; a fractional quantity is only accepted in kilograms.
    if (!kilograms && !Number.isInteger(row.quantity)) return null;
    const description = tokens.slice(offset + 2, row.index).join(' ');
    if (!description || description.length > 250) return null;
    lines.push({ lineNumber: lines.length + 1, itemCode: code, description, quantity: row.quantity,
      unit: kilograms ? 'κιλά' : 'τεμ.', ...(kilograms ? { printedMeasureUnit: 'KG' } : {}),
      netAmount: row.net / 100, vatRate: row.rate, vatAmount: row.vat / 100, grossAmount: row.total / 100 });
    offset = row.next;
  }
  if (!lines.length || offset !== end || page !== pageCount) return null;
  const [discount, net, vat, gross] = tokens.slice(end + 1, end + 5).map(commaMoney);
  if (![discount, net, vat, gross].every(Number.isFinite) || net !== cents(totals.netAmount)
    || vat !== cents(totals.vatAmount) || gross !== cents(totals.grossAmount)) return null;
  return totalsMatch(lines, totals) ? { source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount) } : null;
}
