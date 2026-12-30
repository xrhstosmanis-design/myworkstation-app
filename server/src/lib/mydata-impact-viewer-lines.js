// Lines from the impact e-invoicing viewer page (einvoice.impact.gr/p/EL<ΑΦΜ>/…),
// for documents whose myDATA XML has only aggregates and whose provider PDF is
// not available (e.g. SoftOne issuers whose TradeDoc.pdf answers «File not found»).
// The page shows, per line, label/value pairs: «Κωδικός Είδους», «Περιγραφή
// Είδους», «Ποσότητα», «Καθαρή Αξία», «Κατηγορία ΦΠΑ», «Ποσό ΦΠΑ». Local and
// deterministic, no AI. Lines are returned only when the page names the same
// MARK, issuer ΑΦΜ, series and number, and every VAT category adds up exactly to
// the myDATA aggregates. Anything else returns null.

const LABELS = new Map([
  ['Κωδικός Είδους', 'itemCode'],
  ['Περιγραφή Είδους', 'description'],
  ['Ποσότητα', 'quantity'],
  ['Καθαρή Αξία', 'netValue'],
  ['Κατηγορία ΦΠΑ', 'vatCategory'],
  ['Ποσό ΦΠΑ', 'vatAmount'],
]);

const decode = text => text
  .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(x[0-9a-f]+|\d+);/gi, (_, n) => {
    const code = n[0].toLowerCase() === 'x' ? parseInt(n.slice(1), 16) : Number(n);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  });

export function impactViewerSegments(html) {
  if (typeof html !== 'string' || html.length > 1500000) return [];
  return decode(html
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '\n'))
    .split('\n').map(part => part.replace(/\s+/g, ' ').trim().replace(/:$/, '').trim()).filter(Boolean);
}

// «1.234,56», «12,92», «4», «4,00» → number. A lone dot is not accepted: the
// page uses Greek formatting, and an ambiguous value is safer to refuse.
const number = value => {
  const text = String(value ?? '').trim();
  if (!/^-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d{1,6})?$/.test(text)) return NaN;
  return Number(text.replace(/\./g, '').replace(',', '.'));
};
const cents = value => Math.round(Number(value) * 100);

export function parseImpactViewerLines(html, {mark, issuerVat, series, documentNumber, groups, vatRates}) {
  const segments = impactViewerSegments(html);
  if (!segments.length || !Array.isArray(groups) || !groups.length) return null;
  const text = ` ${segments.join(' ')} `;
  const unpad = value => String(value ?? '').replace(/^0+(?=\d)/, '');
  if (!/^\d{15}$/.test(String(mark)) || !text.includes(` ${mark} `) || !/^\d{9}$/.test(String(issuerVat))
    || !text.includes(` ${issuerVat} `)) return null;
  // Series and number appear as «Σειρά Παραστατικού <series>» and «ΑΑ Παραστατικού <number>».
  const valueAfter = label => {
    const index = segments.findIndex(segment => segment === label || segment.startsWith(`${label} `));
    if (index < 0) return null;
    const own = segments[index].slice(label.length).trim();
    return own || segments[index + 1] || null;
  };
  if (series && valueAfter('Σειρά Παραστατικού') !== String(series)) return null;
  if (unpad(valueAfter('ΑΑ Παραστατικού')) !== unpad(documentNumber)) return null;

  const lines = [];
  let current = null;
  for (let index = 0; index < segments.length; index++) {
    // 30/12/2026 (ΠΤΠ1 8238): pages with the «Εμπορική Προβολή» table also print the column titles
    // «Ποσότητα»/«Καθαρή Αξία»/«Ποσό ΦΠΑ» before the lines. A new «ΑΑ Γραμμής» always starts a new line.
    if (segments[index] === 'ΑΑ Γραμμής') {
      if (current) lines.push(current);
      current = null;
      continue;
    }
    const key = LABELS.get(segments[index]);
    if (!key) continue;
    const next = segments[index + 1];
    const value = next === undefined || LABELS.has(next) ? '' : next;
    if (!current || key in current) {
      if (current) lines.push(current);
      current = {};
    }
    current[key] = value;
    if (value) index++;
  }
  if (current) lines.push(current);
  // Only complete line blocks; header/total blocks never carry a description.
  const items = lines.filter(line => line.description);
  if (!items.length || items.length > 500) return null;
  const parsed = [];
  for (const line of items) {
    const quantity = number(line.quantity), netValue = number(line.netValue), vatAmount = number(line.vatAmount);
    const vatCategory = Number(line.vatCategory);
    if (!(quantity > 0) || !(netValue >= 0) || !(vatAmount >= 0) || !Number.isInteger(vatCategory) || !vatRates.has(vatCategory)
      || line.description.length > 250 || (line.itemCode && line.itemCode.length > 100)) return null;
    const rate = vatRates.get(vatCategory);
    if (Math.abs(Math.round(cents(netValue) * rate / 100) - cents(vatAmount)) > 1) return null;
    parsed.push({description: line.description, itemCode: line.itemCode || null, measurementUnit: 1, quantity, netValue, vatAmount, vatCategory});
  }
  for (const group of groups) {
    const own = parsed.filter(line => line.vatCategory === group.category);
    if (own.reduce((sum, line) => sum + cents(line.netValue), 0) !== cents(group.net)
      || own.reduce((sum, line) => sum + cents(line.vatAmount), 0) !== cents(group.vat)) return null;
  }
  if (parsed.some(line => !groups.some(group => group.category === line.vatCategory))) return null;
  return parsed;
}
