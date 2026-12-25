// 25/12/2026, owner answer «500 τμχ»: the Trident Mini Mix 1,4 kg set of invoice Σ 647348 (Αχαρνών 309) was posted
// as one gum at 11,40 €, and the 0,01 € «OFFER -10%» note of the same invoice as a second one.
// The set becomes 500 pieces, the note leaves the stock, the piece cost becomes 22,79 / 500.
// Runs once, all or nothing. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';

export const MARKER='owner-acharnon-loose-gum-pack-20261225';
export const SCOPE={companyId:'cmw0pwyvl000sokg2fnbt5xnk',storeId:'cmw0pwyvo000uokg2jrjm1p0c',orderId:'8e06e709-7ef3-4e56-b60d-5378a64457a0',
  lineId:'d68e57d8-d98c-4ea6-9711-29cffd7a7e13',productId:'255e800f-c638-4ad9-ac00-a6facd50a7e7'};
export const PIECES=500,COST=0.04558,DELTA=PIECES-2;

export async function fixGumPack(tx){
  const {companyId,storeId,orderId,lineId,productId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await lockInvoiceStore(tx,companyId,storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,fixed:0};
  const [line]=await tx.$queryRaw`SELECT l."netAmount",p."costPrice",
      (SELECT SUM(m."quantity") FROM "StockMovement" m WHERE m."storeId"=o."storeId" AND m."productId"=l."productId" AND m."sourceId"=o."id") AS "posted",
      EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId" WHERE st."storeId"=o."storeId" AND st."status"='FINALIZED' AND sl."productId"=l."productId" AND sl."countedQuantity" IS NOT NULL) AS "counted"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId" JOIN "Product" p ON p."id"=l."productId"
    WHERE l."id"=${lineId} AND l."orderId"=${orderId} AND l."productId"=${productId} AND l."invoiceUnit"='PIECE' AND l."stockUnitsPerInvoiceUnit"=1 AND l."quantity"=1
      AND o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='INVOICED' FOR UPDATE OF l`;
  if(!line||line.counted||Number(line.posted)!==2||Number(line.netAmount)!==22.79)throw new Error('The purchase or the stock changed; nothing was corrected.');
  await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PACKAGE',"stockUnitsPerInvoiceUnit"=${PIECES},"updatedAt"=NOW() WHERE "id"=${lineId}`;
  const [stock]=await tx.$queryRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"+${DELTA},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${productId} RETURNING "currentStock"`;
  if(!stock)throw new Error('Store product not found.');
  await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
    VALUES (${crypto.randomUUID()},${storeId},${productId},'PURCHASE_PACK_CORRECTION',${DELTA},${COST},'PURCHASE_ORDER',${orderId},'Διόρθωση αγοράς Σ 647348: σετ Trident Mini Mix = 500 τμχ, η γραμμή προσφοράς δεν είναι εμπόρευμα',NULL,${MARKER})`;
  // A newer purchase may already have set a correct piece cost.
  const cost=Number(line.costPrice)===11.4;
  if(cost)await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${COST},"updatedAt"=NOW() WHERE "id"=${productId} AND "companyId"=${companyId}`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'PURCHASE_PACK_UNITS_CORRECTED',${JSON.stringify({orderId,lineId,productId,pieces:PIECES,stockDelta:DELTA,stockAfter:Number(stock.currentStock),costBefore:Number(line.costPrice),costAfter:cost?COST:Number(line.costPrice),reason:'Ιδιοκτήτης 25/12/2026: το σετ έχει 500 τμχ.'})}::jsonb)`;
  return {done:false,fixed:1};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixGumPack,{maxWait:5000,timeout:30000});
    console.log(result.done?'Gum pack 25/12: already corrected.':'Gum pack 25/12: corrected.');
  }catch(error){console.error('Gum pack 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
