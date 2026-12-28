// 28/12/2026: Epsilon Digital originals (e.g. Ε.Ι. ΠΑΠΑΔΟΠΟΥΛΟΣ through epsilondigital-3rdpartd, format 159)
// whose myDATA XML has one aggregate per VAT category. Each printed row reads:
//   code · description · ΤΜ · quantity (3 decimals) · pieces · price · value · discount % · net · VAT %
// The PDF text layer is not in reading order and rows carry no VAT amount, so rows are found by their
// numeric pattern. A document is accepted only when: every row has value = quantity × price,
// net = value × (1 − discount %), pieces = quantity; the printed «ΣΥΝΟΛΑ» (pieces, value, net) equal the
// row sums; and every row net per VAT rate equals the myDATA aggregate. The VAT of each row is
// net × rate, adjusted by at most half a cent per row so that each rate equals its myDATA VAT.
const moneyPattern = /^(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const amount = value => moneyPattern.test(value || '') ? Number(value.replaceAll('.', '').replace(',', '')) : NaN;
const cents = value => Math.round(Number(value) * 100);
const codePattern = /^\d{4,6}[A-Z]?$/;
const vatRates = new Set([0, 4, 6, 9, 13, 17, 24]);

export function parseEpsilonTmLines(text, pageCount, totals, groups) {
  if (typeof text !== 'string' || text.length > 200000 || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 20
    || !Array.isArray(groups) || !groups.length) return null;
  // pdf.js text items, one per line; a lone space item marks a printed space.
  const items = [];
  for (const raw of text.split('\n')) {
    if (raw === ' ') { if (items.length) items.at(-1).spaceAfter = true; continue; }
    const value = raw.trim();
    if (value) items.push({value, spaceAfter: false});
  }
  if (items.length > 20000) return null;
  // value · space · next value, for the numeric part of a row.
  const spaced = (start, count) => {
    const values = [];
    for (let index = start; values.length < count; index++) {
      const item = items[index];
      if (!item) return null;
      values.push(item.value);
      if (values.length < count && !item.spaceAfter) return null;
    }
    return values;
  };
  const lines = [];
  let previousEnd = -1, printedValue = 0;
  for (let index = 1; index < items.length; index++) {
    if (items[index].value !== 'ΤΜ' || !items[index - 1].spaceAfter || !items[index].spaceAfter) continue;
    let numbers = spaced(index + 1, 7), width = 7;
    // A free item prints «100,00 ΔΩΡΟ» instead of net and VAT %: net 0 at the document's only VAT rate.
    const free = spaced(index + 1, 6);
    if (free?.[4] === '100,00' && free[5] === 'ΔΩΡΟ') {
      if (groups.length !== 1) return null;
      numbers = [...free.slice(0, 5), '0,00', String(groups[0].rate)];
      width = 6;
    }
    if (!numbers) continue;
    const [qty, pcs, price, value, pct, net, rate] = numbers;
    if (!/^\d{1,6},\d{3}$/.test(qty) || !/^\d{1,6}$/.test(pcs) || !/^\d{1,2}$/.test(rate)) continue;
    // Description back to the item code: a code starts a text run (no space before it).
    let start = index - 1;
    while (start > previousEnd && start > index - 30 && !(codePattern.test(items[start].value) && items[start].spaceAfter
      && !items[start - 1]?.spaceAfter)) start--;
    if (start <= previousEnd || start <= index - 30 || lines.length >= 250) return null;
    let description = '';
    for (let part = start + 1; part < index; part++) description += items[part].value + (items[part].spaceAfter && part < index - 1 ? ' ' : '');
    description = description.trim();
    const quantity = Number(qty.replace(',', '.'));
    const [unitPrice, valueCents, percent, netCents] = [price, value, pct, net].map(amount);
    if (!description || description.length > 250 || !(quantity > 0) || Number(pcs) !== quantity || !Number.isInteger(quantity)
      || !(unitPrice >= 0 && valueCents >= 0 && percent >= 0 && percent <= 10000 && netCents >= 0) || !vatRates.has(Number(rate))
      || Math.round(quantity * unitPrice) !== valueCents || Math.abs(Math.round(valueCents * (10000 - percent) / 10000) - netCents) > 1) return null;
    lines.push({lineNumber: lines.length + 1, itemCode: items[start].value, description, quantity, unit: 'τεμ.',
      netAmount: netCents / 100, vatRate: Number(rate), vatAmount: 0, grossAmount: 0});
    printedValue += valueCents;
    previousEnd = index + width;
    index = previousEnd;
  }
  if (!lines.length) return null;
  // Printed «ΣΥΝΟΛΑ pieces value net» appears once, on the last page.
  const sums = items.flatMap((item, index) => item.value === 'ΣΥΝΟΛΑ' && item.spaceAfter ? [spaced(index + 1, 3)] : []).filter(Boolean);
  const row = (key) => lines.reduce((total, line) => total + key(line), 0);
  if (sums.length !== 1 || Number(sums[0][0]) !== row(line => line.quantity)
    || amount(sums[0][1]) !== printedValue
    || amount(sums[0][2]) !== row(line => cents(line.netAmount)) || amount(sums[0][2]) !== cents(totals.netAmount)) return null;
  // VAT per rate from the myDATA aggregates.
  for (const group of groups) {
    const members = lines.filter(line => line.vatRate === group.rate);
    if (!members.length || members.reduce((t, l) => t + cents(l.netAmount), 0) !== cents(group.net)) return null;
    const exact = members.map(line => cents(line.netAmount) * group.rate / 100);
    const rounded = exact.map(Math.round);
    let diff = cents(group.vat) - rounded.reduce((t, v) => t + v, 0);
    if (Math.abs(diff) > Math.ceil(members.length / 2)) return null;
    // Free items (net 0) keep zero VAT; rounding goes only to rows with a value.
    const order = exact.map((value, i) => [value - Math.floor(value), i]).filter(([, i]) => exact[i] > 0).sort((a, b) => diff > 0 ? b[0] - a[0] || a[1] - b[1] : a[0] - b[0] || a[1] - b[1]);
    for (const [, i] of order) { if (!diff) break; rounded[i] += Math.sign(diff); diff -= Math.sign(diff); }
    if (diff || rounded.some(value => value < 0)) return null;
    members.forEach((line, i) => { line.vatAmount = rounded[i] / 100; line.grossAmount = (cents(line.netAmount) + rounded[i]) / 100; });
  }
  if (lines.some(line => !groups.some(group => group.rate === line.vatRate))
    || row(line => cents(line.vatAmount)) !== cents(totals.vatAmount)
    || row(line => cents(line.grossAmount)) !== cents(totals.grossAmount)) return null;
  return {source: 'PROVIDER_PDF', lines, totalGross: Number(totals.grossAmount)};
}
