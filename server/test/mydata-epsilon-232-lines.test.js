import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEpsilon232Lines} from '../src/lib/mydata-epsilon-232-lines.js';

// Token layout of Epsilon Digital format 232 (ATHENS PRINTPACK 802908600 ΤΔΑ 753, 23/12/2026).
const row = (code, name, qty, price, net) => `13 ${price} ${net} ${code} ${name} ΤΕΜ ${qty} 45,00`;
const text = rows => `ΑΡΙΘΜΟΣ 753 ΣΕΙΡΑ ΤΔΑ ΗΜΕΡΟΜΗΝΙΑ 23/12/2026 Σελίδα: 1 / 1 ATHENS PRINTPACK O.E. ΓΡΑΦΙΚΕΣ ΤΕΧΝΕΣ ${rows.join(' ')} 52,96 23,83 13 29,13 3,79 29,13 3,79 ΠΑΡΑΤΗΡΗΣΕΙΣ 32,92 Συνολική Ποσότητα : 16,00`;
const ROWS = [row('NV-ΔΗ-0015', 'NUTRI VALLEY PJ MASKS FRUITY RINGS 375gr (NVPJFR375B)', '12,00', '3,10000', '20,46'),
  row('NV-ΔΗ-0002', 'NUTRI VALLEY GRANOLA NO ADDED SUGAR BANANA CHOCO 375gr (NVG-BANCHOCONS-375)', '4,00', '3,94000', '8,67')];
const totals = {netAmount: 29.13, vatAmount: 3.79, grossAmount: 32.92};
const groups = [{rate: 13, net: 29.13, vat: 3.79, category: 2}];

test('Epsilon format 232: rows with discount, VAT spread from the myDATA group', () => {
  const result = parseEpsilon232Lines(text(ROWS), 1, totals, groups);
  assert.deepEqual(result?.lines.map(l => [l.itemCode, l.quantity, l.unit, l.netAmount, l.vatRate, l.vatAmount]),
    [['NV-ΔΗ-0015', 12, 'τεμ.', 20.46, 13, 2.66], ['NV-ΔΗ-0002', 4, 'τεμ.', 8.67, 13, 1.13]]);
  assert.equal(result.lines[1].description, 'NUTRI VALLEY GRANOLA NO ADDED SUGAR BANANA CHOCO 375gr (NVG-BANCHOCONS-375)');
});
test('Epsilon format 232: arithmetic, totals, quantity and groups must agree', () => {
  assert.equal(parseEpsilon232Lines(text([ROWS[0]]), 1, totals, groups), null);
  assert.equal(parseEpsilon232Lines(text([ROWS[0], row('NV-ΔΗ-0002', 'X', '4,00', '3,94000', '8,68')]), 1, totals, groups), null);
  assert.equal(parseEpsilon232Lines(text(ROWS).replace(': 16,00', ': 17,00'), 1, totals, groups), null);
  assert.equal(parseEpsilon232Lines(text(ROWS), 1, {...totals, grossAmount: 32.93}, groups), null);
  assert.equal(parseEpsilon232Lines(text(ROWS), 1, totals, [{rate: 24, net: 29.13, vat: 3.79, category: 1}]), null);
  assert.equal(parseEpsilon232Lines(text(ROWS), 2, totals, groups), null);
  assert.equal(parseEpsilon232Lines(text([ROWS[0], row('NV-ΔΗ-0002', 'X', '4,50', '3,50000', '8,66')]), 1, totals, groups), null);
});
test('Epsilon format 232 is a supported original with one bounded recheck', () => {
  const original = readFileSync(new URL('../src/mydata-original.js', import.meta.url), 'utf8');
  const route = readFileSync(new URL('../src/routes/commerce-mydata-inbox.js', import.meta.url), 'utf8');
  assert.ok(original.includes('["epsilondigital29.epsilonnet.gr", "232"]'));
  assert.equal(route.split("epsilondigital29[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:232").length - 1, 3);
  assert.ok(route.includes("jsonb_build_object('epsilon232Recheck',true)"));
});
