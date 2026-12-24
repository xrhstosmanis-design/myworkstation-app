import test from 'node:test';
import assert from 'node:assert/strict';
import {prefillStoredMyDataDraft} from '../src/mydata-original.js';
import {resolvePendingMeasuredLine,measuredPurchaseLineInput,assertMeasuredPurchasePosting} from '../src/lib/assistant-measured-purchase-line.js';

const detail=(n,{code,name,quantity,unit,net,vat})=>`<invoiceDetails><lineNumber>${n}</lineNumber><itemCode>${code}</itemCode><itemDescr>${name}</itemDescr><quantity>${quantity}</quantity><measurementUnit>${unit}</measurementUnit><netValue>${net}</netValue><vatCategory>2</vatCategory><vatAmount>${vat}</vatAmount></invoiceDetails>`;
const piece={code:'A1',name:'Synthetic piece item',quantity:5,unit:1,net:11.45,vat:1.49};
const kilos={code:'W1',name:'Synthetic weighed item',quantity:11.185,unit:2,net:112.55,vat:14.63};

async function prefill({lines=[piece,kilos],mapping=[],productUnit=null}={}){
  const net=lines.reduce((sum,line)=>sum+line.net,0),vat=lines.reduce((sum,line)=>sum+line.vat,0);
  const source={id:'m',companyId:'c',storeId:'s',inboxId:'inbox',attachmentId:'pdf',supplierId:'sup',sourceDocumentId:'doc',mark:'400000000000001',
    issuerVat:'099999999',invoiceType:'1.1',currency:'EUR',totalNet:net.toFixed(2),totalVat:vat.toFixed(2),totalGross:(net+vat).toFixed(2),
    rawPayload:{source:'AADE_MYDATA_PRODUCTION',xml:`<invoice>${lines.map((line,i)=>detail(i+1,line)).join('')}</invoice>`}};
  const inserted=[],measures=new Map();
  const tx={
    $queryRaw:async(sql)=>{
      const text=sql.join('?');
      if(text.includes('i."attachmentId",o."supplierId"'))return [source];
      if(text.includes('SELECT m.* FROM "MyDataInboundDocument"'))return [source];
      if(text.includes('FROM "AiReaderJob"'))return [];
      if(text.includes('d."id" AS "documentId"'))return [{id:'order',supplierId:'sup',documentId:'doc'}];
      if(text.includes('::int AS orders'))return [{orders:0,documents:0}];
      if(text.includes('FROM "SupplierProductMapping"'))return mapping;
      if(text.includes('AS "available"'))return [{available:false}];
      if(text.includes('p."unit"'))return productUnit?[{id:'p',unit:productUnit}]:[];
      if(text.includes('AS "lineCount"'))return [{lineCount:inserted.length}];
      return [];
    },
    $executeRaw:async(sql,...values)=>{
      const text=sql.join('?');
      if(text.includes('INSERT INTO "PurchaseOrderLine"')){
        const [id,,productId,supplierCode,,quantity,,,invoiceUnit,stockUnits,,netAmount]=values;
        inserted.push({id,productId,supplierCode,quantity,invoiceUnit,stockUnits,netAmount});
      }
      if(text.includes('SET "printedMeasureUnit"'))measures.set(values[2],{printed:values[0],stock:values[1]});
      return 1;
    },
    $queryRawUnsafe:async()=>[],$executeRawUnsafe:async()=>0
  };
  const result=await prefillStoredMyDataDraft({$transaction:fn=>fn(tx)},{companyId:'c',storeId:'s',orderId:'order',actorId:'staff'},async()=>{});
  return {result,rows:inserted.map(row=>({...row,...(measures.get(row.id)||{})}))};
}

test('one weighed XML line no longer rejects the invoice and stays unmatched for review',async()=>{
  const {result,rows}=await prefill();
  assert.equal(result.lineCount,2);
  assert.deepEqual(rows.map(({id,...row})=>row),[
    {productId:null,supplierCode:'A1',quantity:5,invoiceUnit:'PIECE',stockUnits:1,netAmount:11.45},
    {productId:null,supplierCode:'W1',quantity:11.185,invoiceUnit:'PACKAGE',stockUnits:0,netAmount:112.55,printed:'KG',stock:null}
  ]);
});

test('a confirmed mapping is reused only when the item is stocked in a compatible unit',async()=>{
  const mapping=[{supplierItemCode:'W1',productId:'p',unitsPerPackage:1}];
  const matched=(await prefill({mapping,productUnit:'KG'})).rows[1];
  assert.deepEqual([matched.productId,matched.stockUnits,matched.printed,matched.stock],['p',1,'KG','KG']);
  const grams=(await prefill({mapping,productUnit:'GR'})).rows[1];
  assert.deepEqual([grams.productId,grams.stockUnits,grams.stock],['p',1000,'GR']);
  const pieces=(await prefill({mapping,productUnit:'PIECE'})).rows[1];
  assert.deepEqual([pieces.productId,pieces.stockUnits,pieces.stock],[null,0,null]);
});

test('a whole quantity in kilograms becomes a piece line for an item kept in pieces',async()=>{
  const mapping=[{supplierItemCode:'W1',productId:'p',unitsPerPackage:null}],tins={...kilos,quantity:18};
  const ready=(await prefill({lines:[piece,tins],mapping,productUnit:'PIECE'})).rows[1];
  assert.deepEqual([ready.productId,ready.invoiceUnit,ready.stockUnits,ready.printed],['p','PIECE',1,undefined]);
  const unmapped=(await prefill({lines:[piece,tins]})).rows[1];
  assert.deepEqual([unmapped.productId,unmapped.printed],[null,'KG']);
  const packed=(await prefill({lines:[piece,tins],mapping:[{...mapping[0],unitsPerPackage:6}],productUnit:'PIECE'})).rows[1];
  assert.deepEqual([packed.productId,packed.printed],[null,'KG']);
});

test('the operator can match a pending kilogram line to an item kept in pieces',()=>{
  const current={productId:null,printedMeasureUnit:'KG',stockMeasureUnit:null,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:0,quantity:18};
  for(const line of [current,{...current,stockMeasureUnit:'KG'}])for(const sent of [{invoiceUnit:'PIECE',stockUnitsPerInvoiceUnit:1},{invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:1},{}]){
    const saved=measuredPurchaseLineInput(resolvePendingMeasuredLine({productId:'p',...sent},line,{unit:'PIECE'}),line);
    assert.deepEqual([saved.invoiceUnit,saved.stockUnitsPerInvoiceUnit,saved.clearMeasureUnits,saved.printedMeasureUnit],['PIECE',1,true,undefined]);
  }
  const pack=resolvePendingMeasuredLine({productId:'p',invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:4},current,{unit:'PIECE'});
  assert.deepEqual([pack.invoiceUnit,pack.stockUnitsPerInvoiceUnit],['PACKAGE',4]);
  assert.throws(()=>resolvePendingMeasuredLine({productId:'p',quantity:2.5},current,{unit:'PIECE'}),{status:409});
  assert.throws(()=>resolvePendingMeasuredLine({productId:'p'},current,{unit:'LITER'}),{status:409});
});

test('unsupported units and totals that differ still transfer nothing',async()=>{
  const {result,rows}=await prefill({lines:[piece,{...kilos,unit:4}]});
  assert.equal(rows.length,0);assert.match(result.prefillReason,/μονάδα/);
});

test('an unmatched weighed line blocks posting until an item with a weight unit is chosen',()=>{
  const current={productId:null,printedMeasureUnit:'KG',stockMeasureUnit:null,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:0,quantity:11.185};
  assert.throws(()=>assertMeasuredPurchasePosting([current],[]),{status:409});
  assert.throws(()=>resolvePendingMeasuredLine({productId:'p'},current,{unit:'PIECE'}),error=>error.status===409&&/κιλά/.test(error.message));
  const fixed=measuredPurchaseLineInput(resolvePendingMeasuredLine({productId:'p',invoiceUnit:'PIECE',stockUnitsPerInvoiceUnit:1},current,{unit:'KG'}),current);
  assert.deepEqual([fixed.stockMeasureUnit,fixed.invoiceUnit,fixed.stockUnitsPerInvoiceUnit],['KG','PACKAGE',1]);
  assert.doesNotThrow(()=>assertMeasuredPurchasePosting([{...current,...fixed}],[{id:'p',unit:'KG'}]));
  const plain={productId:'p'};
  assert.equal(resolvePendingMeasuredLine(plain,{},{unit:'PIECE'}),plain);
});
