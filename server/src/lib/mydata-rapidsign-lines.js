// 25/12/2026: printed rows of the rapidsign.gr (MAT A.E.) one-page invoice, e.g. airtime and
// prepaid codes from ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ ΤΗΛΕΦΩΝΙΑΣ. The PDF prints each line value truncated to whole
// euros (326,00 € for 326,24 € in myDATA), so the exact net and VAT always come from the myDATA XML
// line at the same position. The PDF contributes only code, description and quantity, and is
// accepted only when every printed row agrees with its XML line:
//   code · description (1–3 tokens) · Τεμ · qty (3dp) · price € · discount «-» · value € · VAT% · VAT €
// - same number of rows as XML lines, VAT rate equal to the XML category;
// - printed value in whole euros with the XML net 0–2 € above it, and qty × price within 1 € (+½ λεπτό/τεμ) of the XML net;
// - printed «Σύνολο ποσότητας» = Σ quantities, «Μερικό σύνολο» = Σ printed values,
//   «Καθαρή αξία» / «ΦΠΑ» / «Σύνολο» = myDATA totals.
const HEADER = ['Κωδικός', 'είδους', 'Περιγραφή', 'είδους', 'Μ/Μ', 'Ποσότητα', 'Τιμή', 'μονάδος', 'Έκπτωση', 'Αξία μετά την', 'έκπτωση', 'ΦΠΑ %', 'Αξία', 'ΦΠΑ'];
const VAT = new Map([[1, 24], [2, 13], [3, 6], [4, 17], [5, 9], [6, 4], [7, 0], [8, 0]]);

// Greek amount with exactly `places` decimals (optionally « €»), as integer units; null otherwise.
function amount(token, places, euro = true) {
  const match = new RegExp(`^(\\d{1,3}(?:\\.\\d{3})*|\\d+)?,(\\d{${places}})${euro ? ' €' : ''}$`).exec(token ?? '');
  if (!match) return null;
  return Number((match[1] ?? '0').replaceAll('.', '')) * 10 ** places + Number(match[2]);
}
const cents = value => Math.round(Number(value) * 100);
const label = (tokens, name) => {
  const at = tokens.indexOf(name);
  return at >= 0 && tokens.indexOf(name, at + 1) < 0 ? tokens[at + 1] : undefined;
};

export function parseRapidsignLines(text, pageCount, {xmlLines, totalNet, totalVat, totalGross}) {
  if (pageCount !== 1 || typeof text !== 'string' || !Array.isArray(xmlLines) || !xmlLines.length || xmlLines.length > 200) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  const start = tokens.findIndex((token, i) => HEADER.every((name, n) => tokens[i + n] === name));
  const end = tokens.indexOf('Ανάλυση φόρων');
  if (start < 0 || tokens.indexOf(HEADER[0], start + 1) >= 0 && tokens.indexOf(HEADER[0], start + 1) < end || end < start || tokens.indexOf('Ανάλυση φόρων', end + 1) >= 0) return null;
  const lines = [];
  let i = start + HEADER.length, quantitySum = 0, printedSum = 0;
  while (i < end) {
    const xml = xmlLines[lines.length];
    const itemCode = tokens[i++];
    if (!xml || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(itemCode)) return null;
    const description = [];
    while (i < end && tokens[i] !== 'Τεμ' && description.length < 3) description.push(tokens[i++]);
    if (!description.length || tokens[i++] !== 'Τεμ') return null;
    const quantity = amount(tokens[i++], 3, false), price = amount(tokens[i++], 2), discount = tokens[i++];
    const value = amount(tokens[i++], 2), rate = amount(tokens[i++], 2, false), vat = amount(tokens[i++], 2);
    if (i > end || !quantity || quantity % 1000 || price == null || discount !== '-' || value == null || rate == null || vat == null) return null;
    const net = cents(xml.netValue), qty = quantity / 1000, xmlVat = cents(xml.vatAmount);
    if (!(net > 0) || rate % 100 || VAT.get(Number(xml.vatCategory)) !== rate / 100 || vat !== xmlVat
      || value % 100 || net - value < 0 || net - value >= 200 || Math.abs(qty * price - net) > 100 + qty / 2) return null;
    quantitySum += qty; printedSum += value;
    lines.push({lineNumber: lines.length + 1, itemCode, description: description.join(' ').replace(/\s+/g, ' '), quantity: qty, unit: 'ΤΕΜ',
      netAmount: net / 100, vatRate: rate / 100, vatAmount: xmlVat / 100, grossAmount: (net + xmlVat) / 100});
  }
  if (lines.length !== xmlLines.length) return null;
  const netSum = lines.reduce((sum, line) => sum + cents(line.netAmount), 0), vatSum = lines.reduce((sum, line) => sum + cents(line.vatAmount), 0);
  if (Number(label(tokens, 'Σύνολο ποσότητας:')) !== quantitySum || amount(label(tokens, 'Μερικό σύνολο:'), 2) !== printedSum
    || amount(label(tokens, 'Καθαρή αξία:'), 2) !== cents(totalNet) || amount(label(tokens, 'ΦΠΑ:'), 2) !== cents(totalVat)
    || amount(label(tokens, 'Σύνολο:'), 2) !== cents(totalGross) || netSum !== cents(totalNet) || vatSum !== cents(totalVat)
    || cents(totalNet) + cents(totalVat) !== cents(totalGross)) return null;
  return {source: 'PROVIDER_PDF', lines, totalGross: cents(totalGross) / 100};
}
