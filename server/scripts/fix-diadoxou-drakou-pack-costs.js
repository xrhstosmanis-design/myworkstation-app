// 25/12/2026, owner approval: eight cards kept the cost of a whole carton on one piece. Seven were posted before the
// pack conversion of 7/11 (Διαδόχου), one from a draft older than its mapping (Δράκου). Cost per piece is corrected.
// Stock changes only where no stocktake has counted the card since. Runs once, all or nothing. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';

export const MARKER='owner-pack-costs-20261225';
const DIADOXOU={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
const DRAKOU={companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s'};
// posted: stock units these purchases have put in so far. add: missing pieces. pack: line that still says «piece».
export const ITEMS=[
  {...DIADOXOU,productId:'65412727-ff8e-4418-b009-2a53b4971e56',before:10.48,cost:1.746667,source:'ΣΩΤΗΡΟΠΟΥΛΟΙ A 70871: 10,48 / 6'},
  {...DIADOXOU,productId:'1328e8e3-436e-4823-8d32-4888c96f34df',before:4.56,cost:0.76,source:'ΜΑΝΤΖΙΛΑΣ 00ΤΔΓ 14822: 9,12 / 12'},
  {...DIADOXOU,productId:'7cee39fd-97b7-4abb-a975-a16238a53134',before:4.495,cost:0.749167,source:'ΜΑΝΤΖΙΛΑΣ 00ΤΔΓ 14822: 8,99 / 12'},
  {...DIADOXOU,productId:'c886756f-5ead-4521-aa4b-860bfb5ae1ce',before:3.44,cost:0.86,source:'ΜΑΝΤΖΙΛΑΣ 14452: 3,44 / 4',
    pack:{lineId:'d2bd3901-cba4-4131-8d86-58220f4efd7e',units:4,supplierId:'7b9b8117-bbc8-4235-accd-e716fd7f977c',code:'10195'}},
  {...DIADOXOU,productId:'acb30590-1c85-4078-8591-a532c2da8355',before:3.15,cost:0.525,posted:2,add:10,orderId:'58c63669-8f5c-415a-94ef-5b208501b1e1',source:'ΜΑΝΤΖΙΛΑΣ 14351 και 00ΤΔΓ 14822: 6,30 / 12'},
  {...DIADOXOU,productId:'8df9bf60-03e4-469c-bd4e-7adafe73da86',before:7.62,cost:0.635,posted:1,add:11,orderId:'9de48b25-ac43-4163-8607-e2825e8e1a80',source:'ΑΛΦΑ ΔΙΑΝΟΜΕΣ 7301ΛΝ 000065417: 7,62 / 12'},
  {...DIADOXOU,productId:'a02dddbc-e4d1-49a2-8490-9d88754ac528',before:8.33,cost:0.694167,posted:1,add:11,orderId:'fd7caffd-ca8c-46a1-91fb-dacb35cafa73',source:'ΛΕΥΚΑΔΙΤΗΣ ΤΔΠΤΛ 152061: 8,33 / 12'},
  {...DRAKOU,productId:'2ad7ddf5-ac2a-4c1c-a7c4-0f92edf675ca',before:5.13,cost:0.4275,posted:13,add:11,orderId:'b9d29e68-a5dc-4f35-a705-213cc47cc121',source:'ΣΩΤΗΡΟΠΟΥΛΟΙ A 73841: 5,13 / 12',
    pack:{lineId:'191dd231-bc42-45b1-b2a4-ce8ce8a77041',units:12}}
];

export async function fixPackCosts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  for(const scope of [DIADOXOU,DRAKOU])await lockInvoiceStore(tx,scope.companyId,scope.storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${`${MARKER}:0`} LIMIT 1`)[0])return {done:true,fixed:0};
  const details=[];
  for(const item of ITEMS){
    const {companyId,storeId,productId}=item;
    const [product]=await tx.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${productId} AND "companyId"=${companyId} FOR UPDATE`;
    if(!product||Number(product.costPrice)!==item.before)throw new Error(`Cost of ${productId} changed; nothing was corrected.`);
    if(item.pack){
      const lines=await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=${item.pack.units},"updatedAt"=NOW()
        WHERE "id"=${item.pack.lineId} AND "productId"=${productId} AND "quantity"=1 AND "invoiceUnit"='PIECE' AND "stockUnitsPerInvoiceUnit"=1`;
      if(lines!==1)throw new Error(`Line ${item.pack.lineId} changed; nothing was corrected.`);
      if(item.pack.code)await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "unitsPerPackage"=${item.pack.units},"updatedAt"=NOW()
        WHERE "companyId"=${companyId} AND "supplierId"=${item.pack.supplierId} AND "supplierItemCode"=${item.pack.code} AND "productId"=${productId} AND "unitsPerPackage"=1`;
    }
    let stockAfter;
    if(item.add){
      const [state]=await tx.$queryRaw`SELECT
        (SELECT SUM("quantity") FROM "StockMovement" WHERE "storeId"=${storeId} AND "productId"=${productId} AND "sourceType" IN ('PURCHASE_ORDER','PURCHASE_ORDER_REOPEN')) AS "posted",
        EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId" WHERE st."storeId"=${storeId} AND st."status"='FINALIZED' AND sl."productId"=${productId} AND sl."countedQuantity" IS NOT NULL) AS "counted"`;
      if(state.counted||Number(state.posted)!==item.posted)throw new Error(`Stock of ${productId} changed; nothing was corrected.`);
      const [stock]=await tx.$queryRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"+${item.add},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${productId} RETURNING "currentStock"`;
      if(!stock)throw new Error(`Store product ${productId} not found.`);
      stockAfter=Number(stock.currentStock);
      await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
        VALUES (${crypto.randomUUID()},${storeId},${productId},'PURCHASE_PACK_CORRECTION',${item.add},${item.cost},'PURCHASE_ORDER',${item.orderId},${`Διόρθωση ΚΒ→ΤΜΧ αγοράς ${item.source}`},NULL,${`${MARKER}:${productId}`})`;
    }
    await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.cost},"updatedAt"=NOW() WHERE "id"=${productId} AND "companyId"=${companyId}`;
    details.push({storeId,productId,costBefore:item.before,costAfter:item.cost,stockDelta:item.add||0,stockAfter,source:item.source});
  }
  for(const [index,scope] of [DIADOXOU,DRAKOU].entries())await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${`${MARKER}:${index}`},${scope.companyId},${scope.storeId},NULL,${MARKER},'PURCHASE_PACK_UNITS_CORRECTED',${JSON.stringify({products:details.filter(item=>item.storeId===scope.storeId),reason:'Έγκριση ιδιοκτήτη 25/12/2026: κόστος κιβωτίου στο τεμάχιο.'})}::jsonb)`;
  return {done:false,fixed:details.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixPackCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Pack costs 25/12: already corrected.':`Pack costs 25/12: ${result.fixed} cards corrected.`);
  }catch(error){console.error('Pack costs 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
