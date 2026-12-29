import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEpsilonTmLines} from '../src/lib/mydata-epsilon-tm-lines.js';

// pdf.js items joined by new lines; a lone space item is a printed space (synthetic rows).
const run = (...parts) => parts.join('\n \n');
const rows = [
  run('1001', 'ΨΩΜΙ', 'ΔΟΚΙΜΗΣ', '500g', 'ΤΜ', '4,000', '4', '1,53', '6,12', '30,00', '4,28', '13'),
  run('2002V', 'ΜΠΙΣΚ', 'ΔΟΚΙΜΗΣ', '200g', 'ΤΜ', '6,000', '6', '1,96', '11,76', '15,00', '10,00', '13'),
  run('2002V', 'ΜΠΙΣΚ', 'ΔΟΚΙΜΗΣ', '200g', 'ΤΜ', '1,000', '1', '1,96', '1,96', '100,00', 'ΔΩΡΟ'),
];
// Rows come before the header in the text layer, as in the real originals.
const text = [...rows, run('ΚΩΔ', 'ΠΕΡΙΓΡΑΦΗ'), run('ΣΥΝΟΛΑ', '11', '19,84', '14,28'), 'ΑΞΙΑ ΠΡΟ Φ.Π.Α.'].join('\n');
const totals = {netAmount: 14.28, vatAmount: 1.86, grossAmount: 16.14};
const groups = [{rate: 13, net: 14.28, vat: 1.86, category: 2}];

test('epsilon ΤΜ rows: printed rows with free items and VAT from the myDATA aggregate', () => {
  assert.deepEqual(parseEpsilonTmLines(text, 1, totals, groups)?.lines.map(l => [l.itemCode, l.description, l.quantity, l.netAmount, l.vatAmount]), [
    ['1001', 'ΨΩΜΙ ΔΟΚΙΜΗΣ 500g', 4, 4.28, 0.56],
    ['2002V', 'ΜΠΙΣΚ ΔΟΚΙΜΗΣ 200g', 6, 10, 1.30],
    ['2002V', 'ΜΠΙΣΚ ΔΟΚΙΜΗΣ 200g', 1, 0, 0],
  ]);
});

test('epsilon ΤΜ rows: anything that does not reconcile leaves the draft untouched', () => {
  const bad = {
    'value ≠ quantity × price': text.replace('6,12', '6,13'),
    'net ≠ value − discount': text.replace('10,00', '10,10'),
    'pieces ≠ quantity': text.replace(run('4,000', '4'), run('4,000', '5')),
    'printed totals': text.replace(run('ΣΥΝΟΛΑ', '11'), run('ΣΥΝΟΛΑ', '12')),
    'missing totals': text.replace('ΣΥΝΟΛΑ', 'ΣΥΝ'),
  };
  for (const [name, variant] of Object.entries(bad)) assert.equal(parseEpsilonTmLines(variant, 1, totals, groups), null, name);
  assert.equal(parseEpsilonTmLines(text, 1, {...totals, netAmount: 14.29}, groups), null, 'myDATA net');
  assert.equal(parseEpsilonTmLines(text, 1, totals, [{...groups[0], vat: 1.95}]), null, 'VAT beyond rounding');
  assert.equal(parseEpsilonTmLines(text, 1, totals, [groups[0], {rate: 24, net: 0, vat: 0, category: 1}]), null, 'free item with two VAT rates');
});
