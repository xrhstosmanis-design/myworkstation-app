import test from 'node:test';
import assert from 'node:assert/strict';
import {invoicePackPostingFixture} from './helpers/invoice-common-draft-fixture.js';
import {applyLearnedDiscountsForReconciliation} from '../src/routes/commerce-pos-v244-core.js';

const line=(productId,quantity,netAmount,extra={})=>({id:`${productId}-${netAmount}`,productId,description:'Synthetic',quantity,netAmount,exciseTotal:0,stockUnitsPerInvoiceUnit:1,...extra});
async function post(lines){
  const costs={},guards=[],db={
    $executeRawUnsafe:async()=>0,$queryRawUnsafe:async()=>[],
    $queryRaw:async parts=>{
      const sql=parts.join('?');
      if(sql.includes('INSERT INTO "PurchaseOrderPackCorrection"'))return [{orderId:'o'}];
      if(sql.includes("'CREDIT_NOTE'"))return [];
      if(sql.includes('FROM "PurchaseOrderPosting"'))return [{orderId:'o'}];
      if(sql.includes('FROM "PurchaseOrderLine"'))return lines;
      return [{id:'o',storeId:'s',status:'FINAL',reopenVersion:0,invoiceNumber:'1'}];
    },
    $executeRaw:async(parts,...values)=>{const sql=parts.join('?');if(sql.includes('UPDATE "Product" SET "costPrice"')){costs[values[1]]=values[0];guards.push(sql)}return 1}
  };
  db.$transaction=callback=>callback(db);
  const {applyPackStockCorrectionInTransaction}=await invoicePackPostingFixture(db);
  const result=await applyPackStockCorrectionInTransaction(db,{orderId:'o',companyId:'c',userId:'u'});
  return {costs,result,guards};
}

test('goods received only for free keep the known product cost; paid plus free pieces share the paid amount',async()=>{
  const {costs,result,guards}=await post([line('free',3,0),line('mixed',20,20),line('mixed',5,0),line('paid',2,3),line('freeExcise',2,0,{exciseTotal:1})]);
  assert.deepEqual(costs,{mixed:0.8,paid:1.5});
  for(const sql of guards)assert.match(sql,/AND NOT \(\?::numeric<0\.03 AND \?::numeric<0\.04\*COALESCE\("salePrice",0\)\)/);
  assert.equal(result.audit.length,4);
  assert.equal(result.audit.find(row=>row.productId==='free').stockQty,3);
});

test('a 100 percent discount remembered from free goods never zeroes a paid line',()=>{
  const paid={code:'1676543',quantity:10,unitCost:1.26,discount1:0,netAmount:12.6,vatRate:13,grossAmount:14.24,learnedDiscounts:{discount1:100,discount2:0,discount3:0,confirmed:true}};
  const [row]=applyLearnedDiscountsForReconciliation([paid,{...paid,learnedDiscounts:undefined}],14.24);
  assert.equal(row.netAmount,12.6);
  assert.equal(row.discount1,0);
});
