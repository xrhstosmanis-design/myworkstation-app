// 24/12/2026, owner approval: three lines of one Λυκόβρυση invoice were single bags («3,00 ΣΑΚ = 0,25 ΚΙΒ»
// on the supplier's document) but were posted as cartons. Line, stock and piece cost are corrected.
// Runs once, all or nothing; a line that changed meanwhile stops everything. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';

export const MARKER='owner-lykovrysi-piece-units-20261224';
export const SCOPE={companyId:'cmx7kprho0010szft3ug10fg1',storeId:'cmx7kprhr0012szftv1dgiblv',orderId:'7d2a18db-714f-4731-a0bd-7ec92babf0fe'};
export const LINES=[
  {lineId:'f240b755-9437-4b9c-900b-8b296e39a972',productId:'dd1c8716-b87f-4b3a-84e6-ef3cad6cb19b',quantity:2,factor:24,cost:0.64},
  {lineId:'dd79da86-9b52-47cf-99a7-2396cc2f8b56',productId:'58a75e9b-fb14-4ead-8087-5f52090e6fdd',quantity:3,factor:36,cost:0.64},
  {lineId:'c9449148-e083-445f-b3f4-89937b8a90e0',productId:'eeb87833-387a-4a64-a1be-d6c991a97218',quantity:3,factor:60,cost:0.88}
];

export async function fixPieceUnits(tx){
  const {companyId,storeId,orderId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await lockInvoiceStore(tx,companyId,storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,fixed:0};
  const details=[];
  for(const item of LINES){
    const [line]=await tx.$queryRaw`SELECT l."quantity",l."stockUnitsPerInvoiceUnit" AS "factor",
        (SELECT SUM(m."quantity") FROM "StockMovement" m WHERE m."storeId"=o."storeId" AND m."productId"=l."productId" AND m."sourceType"='PURCHASE_ORDER' AND m."sourceId"=o."id") AS "posted",
        EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId" WHERE st."storeId"=o."storeId" AND st."status"='FINALIZED' AND sl."productId"=l."productId" AND sl."countedQuantity" IS NOT NULL) AS "counted"
      FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
      WHERE l."id"=${item.lineId} AND l."orderId"=${orderId} AND l."productId"=${item.productId} AND l."invoiceUnit"='PACKAGE'
        AND o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='INVOICED' FOR UPDATE OF l`;
    // Posted twice (before and after a reopening): the reopening movements carry another source.
    if(!line||Number(line.quantity)!==item.quantity||Number(line.factor)!==item.factor||line.counted||!(Number(line.posted)>=item.quantity*item.factor))throw new Error(`Line ${item.lineId} changed; nothing was corrected.`);
    const delta=-item.quantity*(item.factor-1);
    await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "invoiceUnit"='PIECE',"stockUnitsPerInvoiceUnit"=1,"updatedAt"=NOW() WHERE "id"=${item.lineId}`;
    const [stock]=await tx.$queryRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"+${delta},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${item.productId} RETURNING "currentStock"`;
    if(!stock)throw new Error(`Store product ${item.productId} not found.`);
    await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
      VALUES (${crypto.randomUUID()},${storeId},${item.productId},'PURCHASE_PACK_CORRECTION',${delta},${item.cost},'PURCHASE_ORDER',${orderId},'Διόρθωση αγοράς ΤΔΑ 54361: η γραμμή ήταν σε τεμάχια, όχι σε κιβώτια',NULL,${`${MARKER}:${item.lineId}`})`;
    await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.cost},"updatedAt"=NOW() WHERE "id"=${item.productId} AND "companyId"=${companyId}`;
    details.push({...item,stockDelta:delta,stockAfter:Number(stock.currentStock)});
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'PURCHASE_PIECE_UNITS_CORRECTED',${JSON.stringify({orderId,lines:details,reason:'Έγκριση ιδιοκτήτη 24/12/2026: τεμάχια και όχι κιβώτια στο έντυπο του προμηθευτή.'})}::jsonb)`;
  return {done:false,fixed:details.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixPieceUnits,{maxWait:5000,timeout:30000});
    console.log(result.done?'Piece units 24/12: already corrected.':`Piece units 24/12: ${result.fixed} lines corrected.`);
  }catch(error){console.error('Piece units 24/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
