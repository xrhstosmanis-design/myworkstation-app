// Epsilon Digital "Δελτίο Αποστολής - Τ.Π.Υ." for prepaid airtime cards
// (myDATA 2.1, VAT exempt). The XML carries one aggregate line; the printed
// original lists each card. Every row must reconcile qty × price − discount =
// net, VAT stays zero and the row sum must equal the myDATA net total.
const moneyPattern = /^(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
// The unit price is printed in a fixed 9-character column: 15,000000 but
// 100,00000 (decimals truncated). Accept six decimals, or fewer only when the
// token fills exactly that column; qty × price must still equal the initial value.
const pricePattern = /^(?:\d{1,7},\d{6}|(?=.{9}$)\d{4,7},\d{1,5}|(?=.{9}$)\d{1,3},\d{5})$/;
const cents = value => moneyPattern.test(value || '') ? Number(value.replaceAll('.', '').replace(',', '')) : NaN;
const micros = value => {
  if (!pricePattern.test(value || '')) return NaN;
  const [units, decimals] = value.split(',');
  return Number(units) * 1000000 + Number(decimals.padEnd(6, '0'));
};
const money = value => (value / 100).toFixed(2).replace('.', ',');

export function parseEpsilonAirtimeLines(text, pageCount, totals) {
  if (typeof text !== 'string' || text.length > 200000 || pageCount !== 1) return null;
  const tokens = text.split(/\r?\n/).map(token => token.trim()).filter(Boolean);
  const titles = tokens.flatMap((token, index) => token === 'Δελτίο Αποστολής - Τ.Π.Υ.' ? [index] : []);
  const ends = tokens.flatMap((token, index) => token === 'Κιβώτια:' ? [index] : []);
  if (titles.length < 1 || ends.length !== 1) return null;
  const start = titles.filter(index => index < ends[0]).at(-1);
  if (start === undefined || !/^\d{2}\/\d{2}\/\d{4}$/.test(tokens[start + 1] || '')) return null;
  const stop = ends[0];
  let offset = start + 2;
  const lines = [];
  let netSum = 0, initialSum = 0, discountSum = 0;
  while (offset < stop) {
    const code = tokens[offset++];
    if (!/^\d{3,10}$/.test(code) || tokens[offset++] !== '0,00' || lines.length >= 250) return null;
    const quantityToken = tokens[offset++];
    if (!/^[1-9]\d{0,4}$/.test(quantityToken || '')) return null;
    const description = [];
    while (offset < stop && !pricePattern.test(tokens[offset])) {
      description.push(tokens[offset++]);
      if (description.length > 6) return null;
    }
    const [price, initial, unit, net, discount, reference] = tokens.slice(offset, offset + 6);
    offset += 6;
    const quantity = Number(quantityToken);
    const [priceMicros, initialCents, netCents, discountCents] = [micros(price), cents(initial), cents(net), cents(discount)];
    const label = description.join(' ');
    if (offset > stop || !label || label.length > 250 || unit !== 'ΤΕΜ' || !/^\d{3,6}-\d{2}$/.test(reference || '')
      || ![priceMicros, initialCents, netCents, discountCents].every(Number.isFinite)
      || priceMicros <= 0 || Math.round(quantity * priceMicros / 10000) !== initialCents
      || discountCents > initialCents || initialCents - discountCents !== netCents) return null;
    lines.push({ lineNumber: lines.length + 1, itemCode: code, description: label, quantity, unit: 'τεμ.',
      netAmount: netCents / 100, vatRate: 0, vatAmount: 0, grossAmount: netCents / 100 });
    netSum += netCents; initialSum += initialCents; discountSum += discountCents;
  }
  const net = Math.round(Number(totals?.netAmount) * 100);
  if (!lines.length || netSum !== net || Math.round(Number(totals?.vatAmount) * 100) !== 0
    || Math.round(Number(totals?.grossAmount) * 100) !== net) return null;
  // The printed totals block repeats the summed initial value and discount.
  const printed = new Set(text.split(/\s+/));
  if (![initialSum, discountSum, netSum].every(value => printed.has(money(value)))) return null;
  return { source: 'PROVIDER_PDF', lines, totalGross: net / 100 };
}
