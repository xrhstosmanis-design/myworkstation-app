import test from 'node:test';
import assert from 'node:assert/strict';
import {impactAggregatesMatch} from '../src/mydata-original.js';

// ΛΧ 000007190 (impact, 5.2): myDATA sends two bare aggregates, one per unit (pieces + «Κυτίο»).
const row={totalNet:206.30,totalVat:26.82};
const agg=(lineNumber,netValue,vatAmount,vatCategory=2,extra={})=>({lineNumber,netValue,vatAmount,vatCategory,...extra});
const two=[agg(1,197.76,25.71),agg(2,8.54,1.11)];
const printed=rate=>[{vatRate:rate,netAmount:200.00},{vatRate:rate,netAmount:6.30}];

test('accepts several bare impact aggregates whose sums equal the header',()=>{
  assert.equal(impactAggregatesMatch(two,row),true);
  assert.equal(impactAggregatesMatch(two,row,printed(13)),true);
  assert.equal(impactAggregatesMatch([agg(1,206.30,26.82)],row,printed(13)),true);
});

test('rejects aggregates that are not bare, not numbered 1..n or do not add up',()=>{
  assert.equal(impactAggregatesMatch([],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(3,8.54,1.11)],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(2,8.50,1.11)],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(2,8.54,1.10)],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(2,8.54,1.11,2,{description:'ΚΑΦΕΣ'})],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(2,8.54,1.11,2,{itemCode:'X1'})],row),false);
  assert.equal(impactAggregatesMatch([agg(1,197.76,25.71),agg(2,8.54,1.11,9)],row),false);
});

test('printed rows must use the aggregate VAT rates, per rate when there are several',()=>{
  assert.equal(impactAggregatesMatch(two,row,printed(24)),false);
  assert.equal(impactAggregatesMatch(two,row,[]),false);
  const mixed=[agg(1,197.76,25.71,2),agg(2,8.54,1.11,1)];
  assert.equal(impactAggregatesMatch(mixed,row,[{vatRate:13,netAmount:197.76},{vatRate:24,netAmount:8.54}]),true);
  assert.equal(impactAggregatesMatch(mixed,row,[{vatRate:13,netAmount:190.00},{vatRate:24,netAmount:16.30}]),false);
});

// 29/12/2026: the draft prefill uses the same aggregate rule as the reader (ΛΧ 7190 stayed empty
// because the caller still required exactly one aggregate), and PDF kilograms stay unmatched.
test('the stored-PDF prefill calls the impact reader with the shared aggregate rule',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../src/mydata-original.js',import.meta.url),'utf8');
  const call=source.slice(source.indexOf('const impactInvoice='),source.indexOf('await readImpactCreditOriginal(source,original)'));
  assert.match(call,/impactAggregatesMatch\(xmlLines,source\)/);
  assert.doesNotMatch(call,/xmlLines\.length===1/);
  assert.match(source,/xmlMeasured\.includes\(line\)\|\|line\.pdfMeasured/);
});

// 29/12/2026: ΤΙΜ 20254 (e-invoicing, recType 2 fee) stayed empty because the aggregate call site
// grouped the raw XML lines while the reader folds the fee into its VAT group.
test('the aggregate prefill groups e-invoicing lines with their fee rows, like the reader',async()=>{
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../src/mydata-original.js',import.meta.url),'utf8');
  const call=source.slice(source.indexOf('// Other providers with aggregate-only XML'),source.indexOf('await readAggregateOriginal(source,original)'));
  assert.match(call,/entersoftAggregateGroups\(source\.rawPayload\.xml\.includes\(':\/\/e-invoicing\.gr\/'\)\?entersoftLinesWithFees\(source\.rawPayload\.xml\):xmlLines,source\)/);
});
