import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { myDataDraftSourceLines, readMyDataDraftSourceLines } from '../src/lib/mydata-draft-source-lines.js';

const xml = `
<issuer><vatNumber>111111111</vatNumber></issuer>
<counterpart><vatNumber>222222222</vatNumber></counterpart>
<invoiceHeader><series>A</series><aa>001</aa><issueDate>2026-12-08</issueDate>
<currency>EUR</currency><invoiceType>1.1</invoiceType></invoiceHeader>
<mark>400000000000001</mark>
<invoiceDetails><lineNumber>1</lineNumber><itemCode>SAME</itemCode><itemDescr>Ποτήρι</itemDescr>
<quantity>1</quantity><measurementUnit>1</measurementUnit><netValue>10.00</netValue>
<vatCategory>1</vatCategory><vatAmount>2.40</vatAmount></invoiceDetails>
<invoiceDetails><lineNumber>2</lineNumber><itemCode>SAME</itemCode><itemDescr>Καφές</itemDescr>
<quantity>2.5</quantity><measurementUnit>2</measurementUnit><netValue>20.00</netValue>
<vatCategory>2</vatCategory><vatAmount>2.60</vatAmount></invoiceDetails>
<invoiceSummary><totalNetValue>30.00</totalNetValue><totalVatAmount>5.00</totalVatAmount>
<totalGrossValue>35.00</totalGrossValue></invoiceSummary>`;
const source = { xml, issuerVat: '111111111', counterpartVat: '222222222', series: 'A', documentNumber: '001',
  issueDate: '2026-12-08', currency: 'EUR', invoiceType: '1.1', mark: '400000000000001',
  totalNet: '30.00', totalVat: '5.00', totalGross: '35.00' };

test('myDATA source preview keeps the printed kilogram quantity, cents and distinct source rows', () => {
  const result = myDataDraftSourceLines(source);
  assert.equal(result.source, 'AADE_XML');
  assert.equal(result.totalGross, 35);
  assert.deepEqual(result.lines.map(({ itemCode, quantity, unit, grossAmount }) =>
    [itemCode, quantity, unit, grossAmount]), [['SAME', 1, 'τεμ.', 12.4], ['SAME', 2.5, 'kg', 22.6]]);
});

test('myDATA source preview withholds incomplete, mismatched and repeated physical rows', () => {
  assert.equal(myDataDraftSourceLines({ ...source, documentNumber: '002' }), null);
  for (const [before, after] of [
    ['<lineNumber>2', '<lineNumber>1'],
    ['<itemDescr>Καφές</itemDescr>', ''],
    ['<vatAmount>2.60', '<vatAmount>2.59'],
    ['<netValue>20.00', '<netValue>20.001'],
    ['<totalGrossValue>35.00</totalGrossValue>', ''],
  ]) {
    assert.equal(myDataDraftSourceLines({ ...source, xml: xml.replace(before, after) }), null);
  }
});

test('myDATA source reader selects one exact existing draft within the requested tenant and store', async () => {
  let calls = 0;
  const db = {
    $queryRaw(parts, ...values) {
      if (++calls === 1) return [{ ready: true }];
      assert.deepEqual(values, ['order', 'tenant', 'store']);
      const sql = parts.join('?');
      assert.match(sql, /mydataDraftDocumentId.*d\."id"/);
      assert.match(sql, /NOT EXISTS \(SELECT 1 FROM "PurchaseDocumentLine"/);
      return [source, source];
    },
  };
  assert.equal(await readMyDataDraftSourceLines(db, { orderId: 'order', companyId: 'tenant', storeId: 'store' }), null);
  assert.equal(calls, 2);
});

test('myDATA PDF preview exposes physical rows only when the stored proof and aggregate exact totals match', async () => {
  const rawText = `400000000000001 111111111 222222222 001
ΚΩΔΙΚΟΣ
ΠΕΡΙΓΡΑΦΗ
ΜΜ
ΠΟΣΟΤΗΤΑ
ΤΙΜΗ ΜΟΝ.
ΑΞΙΑ ΠΡΟ ΕΚΠΤ.
ΕΚΠΤ.
ΚΑΘΑΡΗ ΑΞΙΑ
ΦΠΑ%
FIRST
Προϊόν Α
ΤΕΜ
1,00
10,00
10,00
0,00
10,00
13%
SECOND
Προϊόν Β
ΤΕΜ
2,00
10,00
20,00
0,00
20,00
13%
Αξία προ έκπτωσης
30,00EUR
Έκπτωση
0,00EUR
Επιβάρυνση
0,00EUR
Καθαρή Αξία
30,00EUR
Φ.Π.Α
3,90EUR
ΤΕΛΙΚΗ ΑΞΙΑ
33,90EUR`;
  const aggregate = '<invoiceDetails><lineNumber>1</lineNumber><netValue>30.00</netValue>'
    + '<vatCategory>2</vatCategory><vatAmount>3.90</vatAmount></invoiceDetails>';
  const summaryXml = xml.replace(/<invoiceDetails>[\s\S]+(?=<invoiceSummary>)/, aggregate)
    .replace('5.00</totalVatAmount>', '3.90</totalVatAmount>').replace('35.00</totalGrossValue>', '33.90</totalGrossValue>')
    + '<downloadingInvoiceUrl>https://e-invoicing.gr/edocuments/ViewInvoice/-1/00000000-0000-0000-0000-000000000000_ABC123</downloadingInvoiceUrl>';
  const pdfChecksum = 'a'.repeat(64);
  const jobResult = {
    source: 'MYDATA_PROVIDER_ORIGINAL', myDataMark: source.mark, rawText, pageCount: 1,
    providerOriginalTextProof: {
      version: 'SERVER_PROVIDER_PDF_V1', pageCount: 1, pdfChecksum, profile: 'E_INVOICING_DETAILED_LINE_AMOUNT_V1',
      rawTextSHA256: createHash('sha256').update(rawText).digest('hex'),
    },
  };
  const row = { ...source, xml: summaryXml, totalVat: '3.90', totalGross: '33.90', pdfChecksum, jobResult };
  const scope = { companyId: 'tenant', storeId: 'store', orderId: 'order' };
  const from = (fixture) => ({ $queryRaw(parts) { return parts[0].includes('to_regclass') ? [{ ready: true }] : [fixture]; } });
  const preview = await readMyDataDraftSourceLines(from(row), scope);
  assert.equal(preview?.source, 'PROVIDER_PDF');
  assert.deepEqual(preview.lines.map(({ description, quantity, grossAmount }) =>
    [description, quantity, grossAmount]), [['Προϊόν Α', 1, 11.3], ['Προϊόν Β', 2, 22.6]]);
  const mixedText = rawText.replace('Προϊόν Β\nΤΕΜ', 'Προϊόν Β\nΚΙΛ');
  const mixedJob = { ...jobResult, rawText: mixedText, providerOriginalTextProof: {
    ...jobResult.providerOriginalTextProof, rawTextSHA256: createHash('sha256').update(mixedText).digest('hex'),
  } };
  const mixedRow = { ...row, jobResult: mixedJob };
  const mixed = await readMyDataDraftSourceLines(from(mixedRow), scope);
  assert.equal(mixed.requiresMeasureConfirmation, true);
  assert.deepEqual(mixed.lines.map(line=>line.unit), ['τεμ.', 'kg']);
  const numericSource = { ...row, totalNet: new Prisma.Decimal(row.totalNet),
    totalVat: new Prisma.Decimal(row.totalVat), totalGross: new Prisma.Decimal(row.totalGross) };
  assert.deepEqual(await readMyDataDraftSourceLines(from(numericSource), scope), preview);
  assert.equal(await readMyDataDraftSourceLines(from({ ...row, pdfChecksum: 'b'.repeat(64) }), scope), null);
  assert.equal(await readMyDataDraftSourceLines(from({ ...row, jobResult: { ...jobResult, rawText: rawText + '\nΆλλο' } }), scope), null);
});
