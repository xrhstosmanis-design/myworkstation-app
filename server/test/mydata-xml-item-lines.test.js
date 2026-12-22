import test from 'node:test';
import assert from 'node:assert/strict';
import {myDataXmlHasItemLines} from '../src/mydata-original.js';

const xml = lines => `<InvoicesDoc><invoice>${lines.map((l, i) => `<invoiceDetails><lineNumber>${i + 1}</lineNumber>${l.code ? `<itemCode>${l.code}</itemCode>` : ''}${l.descr ? `<itemDescr>${l.descr}</itemDescr>` : ''}${l.qty ? `<quantity>${l.qty}</quantity>` : ''}<netValue>${l.net}</netValue><vatCategory>2</vatCategory><vatAmount>${(l.net * 0.13).toFixed(2)}</vatAmount></invoiceDetails>`).join('')}</invoice></InvoicesDoc>`;

test('22/12: XML with code/description/quantity on every line is enough to prefill without a PDF', () => {
  assert.equal(myDataXmlHasItemLines(xml([{code: '061', descr: 'ΑΜΙΤΑ ΜΟΤΙΟΝ 0,33LT', qty: 12, net: 8.78}, {code: '00033', descr: 'ΑΜΙΤΑ FREE', qty: 6, net: 4.2}])), true);
  assert.equal(myDataXmlHasItemLines(xml([{code: '061', descr: 'ΑΜΙΤΑ', qty: 12, net: 8.78}, {net: 6.46}])), false, 'one line with only an amount');
  assert.equal(myDataXmlHasItemLines(xml([{net: 6.46}])), false);
  assert.equal(myDataXmlHasItemLines(''), false);
});
