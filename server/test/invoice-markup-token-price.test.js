import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {MARKUP_STORAGE_MAX,assertInvoiceMarkup,storableMarkup} from '../src/lib/invoice-markup-limit.js';

const suite=fs.readFileSync(new URL('../../client/src/components/commerce/installPurchaseOrdersSuite.js',import.meta.url),'utf8');
const routes=['purchase-orders.js','purchase-order-ocr-resolution.js'].map(name=>fs.readFileSync(new URL('../src/routes/'+name,import.meta.url),'utf8'));

test('token-billed piece accepts its real retail, real costs keep the 10.000% protection',()=>{
 const gross=0.98*(1-0.9895)*1.13,markup=(1.4/gross-1)*100;
 assert.ok(markup>10000);assert.doesNotThrow(()=>assertInvoiceMarkup(markup,gross));
 assert.doesNotThrow(()=>assertInvoiceMarkup(10000,5));assert.doesNotThrow(()=>assertInvoiceMarkup(-100,0));
 for(const cost of [0.06,1,0])assert.throws(()=>assertInvoiceMarkup(10001,cost),{status:400,code:'INVOICE_MARKUP_LIMIT'});
});

test('extreme token markup always fits the database column',()=>{
 assert.equal(storableMarkup(5e8),MARKUP_STORAGE_MAX);assert.equal(storableMarkup(42.5),42.5);assert.equal(storableMarkup(-100),-100);
});

test('both save routes enforce the same rule and never learn a token price',()=>{
 for(const route of routes){assert.match(route,/max\(999999\)/);assert.match(route,/assertInvoiceMarkup\(/);assert.match(route,/>10000\?null:/);assert.doesNotMatch(route,/markupPercent:z[^,]*max\(10000\)/)}
});

test('the form opens its limit only for a token-billed piece',()=>{
 const pick=name=>{const at=suite.indexOf(`function ${name}(`);return suite.slice(at,suite.indexOf('\n',at))};
 const calc=new Function('enhanceDiscountEditor','num','money',`${pick('discountDraft')}\n${pick('calcDraft')}\nreturn calcDraft`)(()=>{},v=>Number(String(v).replace(',','.'))||0,v=>Number(v).toFixed(2));
 const run=(cost,discount,retail)=>{
  const values={quantity:1,unitCost:cost,exciseTotal:0,vatRate:13,markupPercent:0,proposedSalePrice:retail,finalUnitCost:0,discount1:discount,discount2:0,discount3:0,discountAmount1:0,discountAmount2:0,discountAmount3:0};
  const fields=Object.fromEntries(Object.entries(values).map(([k,v])=>[k,{value:String(v)}])),other={};
  calc({dataset:{},elements:{invoiceUnit:{value:'PIECE'},stockUnitsPerInvoiceUnit:{value:'1'}},querySelector:s=>{const name=s.match(/\[name=([^\]]+)\]/)?.[1];return name?fields[name]:other[s]??={}}},'RETAIL');
  return {markup:Number(fields.markupPercent.value),max:Number(fields.markupPercent.max),retail:Number(fields.proposedSalePrice.value)};
 };
 const token=run(0.98,98.95,1.4);assert.ok(token.markup>10000&&token.markup<=token.max);assert.equal(token.retail,1.4);
 const wrong=run(0.98,0,140);assert.equal(wrong.max,10000);assert.ok(wrong.markup>wrong.max);
 const normal=run(0.98,0,1.4);assert.equal(normal.max,10000);assert.ok(normal.markup<normal.max);
 const tiny=run(0.0001,0,500);assert.ok(tiny.markup<=tiny.max);
});
