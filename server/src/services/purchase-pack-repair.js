import crypto from "crypto";
import {z} from "zod";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {learnCentralInvoiceCorrection} from "../lib/invoice-correction-learning.js";

// Super Admin repair of approved purchase lines whose case/carton was posted as
// one stock unit (e.g. a carton of 10 packs posted as 1 pack at 37 €).
// For each listed line it adds the missing stock units, records the pack size
// on the line, the company's supplier mapping and the central supplier profile,
// and replaces a product cost that is above its retail price with the per-piece
// cost of the newest corrected line. Each line is repaired at most once.

export const packRepairSchema=z.object({
  items:z.array(z.object({lineId:z.string().min(1).max(80),factor:z.number().int().min(2).max(500)})).min(1).max(300)
});
export const packRepairApplySchema=packRepairSchema.extend({confirm:z.literal(true),previewHash:z.string().regex(/^[a-f0-9]{64}$/)});

const n=v=>Number(v||0);
const round=(v,d=4)=>Math.round(n(v)*10**d)/10**d;

// Markers live in the reviewed "StoreOperatorAudit" (no new relation: the
// lifecycle relation check refuses deploys for unreviewed tables, 21/12/2026).
const PACK_REPAIR_EVENT='PURCHASE_PACK_REPAIR';

async function loadLines(db,lineIds){
  return db.$queryRaw`
    SELECT l."id" AS "lineId",l."orderId",l."productId",l."supplierCode",l."description",l."quantity",l."netAmount",l."exciseTotal",
      l."stockUnitsPerInvoiceUnit",o."companyId",o."storeId",o."supplierId",o."status",o."invoiceNumber",o."awaitingInvoice",
      EXISTS (SELECT 1 FROM "PurchaseOrderPosting" pp WHERE pp."orderId"=o."id") AS "hasPosting",
      COALESCE(o."invoicedAt",o."finalizedAt",o."updatedAt") AS "postedAt",
      p."name" AS "productName",p."costPrice",p."salePrice" AS "productSalePrice",
      sp."salePrice" AS "storeSalePrice",sp."costPriceOverride",
      EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."sourceId"=o."id" AND m."productId"=l."productId" AND m."movementType"='PURCHASE') AS "posted",
      EXISTS (SELECT 1 FROM "StoreOperatorAudit" a WHERE a."companyId"=o."companyId" AND a."storeId"=o."storeId" AND a."eventType"=${PACK_REPAIR_EVENT} AND a."details"->>'lineId'=l."id") AS "repaired",
      EXISTS (SELECT 1 FROM "StoreOperatorAudit" x WHERE x."companyId"=o."companyId" AND x."storeId"=o."storeId" AND x."eventType"='INVOICE_STOCK_LINES_EXCLUDED'
        AND x."details"->>'orderId'=o."id" AND x."details"->>'reopenVersion'=o."reopenVersion"::text
        AND x."details"->'excludedStockLineIds' @> to_jsonb(l."id")) AS "stockExcluded",
      EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId"
        WHERE st."companyId"=o."companyId" AND st."storeId"=o."storeId" AND st."status"='FINALIZED' AND sl."productId"=l."productId"
          AND sl."countedQuantity" IS NOT NULL
          AND COALESCE(sl."countedAt",st."finalizedAt")>=(SELECT min(m."createdAt") FROM "StockMovement" m WHERE m."sourceId"=o."id" AND m."productId"=l."productId" AND m."movementType"='PURCHASE')) AS "countedAfterPosting"
    FROM "PurchaseOrderLine" l
    JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    JOIN "Product" p ON p."id"=l."productId"
    LEFT JOIN "StoreProduct" sp ON sp."storeId"=o."storeId" AND sp."productId"=l."productId"
    WHERE l."id" = ANY(${lineIds})`;
}

function plan(rows,items){
  const byId=new Map(rows.map(r=>[r.lineId,r]));
  const lines=items.map(({lineId,factor})=>{
    const r=byId.get(lineId);
    if(!r)return {lineId,factor,ok:false,reason:"NOT_FOUND"};
    const oldFactor=Math.max(1,n(r.stockUnitsPerInvoiceUnit)||1);
    const base={lineId,factor,orderId:r.orderId,companyId:r.companyId,storeId:r.storeId,productId:r.productId,productName:r.productName,invoiceNumber:r.invoiceNumber,quantity:n(r.quantity)};
    if(r.repaired)return {...base,ok:false,reason:"ALREADY_REPAIRED"};
    if(!["INVOICED","FINAL"].includes(r.status))return {...base,ok:false,reason:"NOT_APPROVED"};
    // An approved invoice still awaiting its original has no stock yet: the
    // pack size is set on the line so the later posting adds the right units.
    const awaiting=r.status==="FINAL"&&r.awaitingInvoice===true&&!r.hasPosting&&!r.posted;
    // Invoiced on purpose without stock (e.g. already inside a stocktake): the
    // line still gives the purchase cost to reports, so only the line changes.
    const excluded=Boolean(r.status==="INVOICED"&&!r.posted&&r.stockExcluded);
    if(!r.posted&&!awaiting&&!excluded)return {...base,ok:false,reason:"NO_STOCK_POSTING"};
    // A finalized stocktake that counted the product after this purchase was
    // posted already holds the real quantity: adding the missing pieces now
    // would put units on top of a count. Only the line, cost and learning change.
    const counted=Boolean(r.posted&&r.countedAfterPosting);
    const lineOnly=awaiting||counted||excluded;
    if(oldFactor!==1)return {...base,ok:false,reason:"PACK_ALREADY_SET"};
    if(n(r.quantity)<=0)return {...base,ok:false,reason:"NO_QUANTITY"};
    const pieceCost=(n(r.netAmount)+n(r.exciseTotal))/(n(r.quantity)*factor);
    return {...base,ok:true,lineOnly,counted,excluded,oldFactor,stockDelta:lineOnly?0:round(n(r.quantity)*(factor-1)),pieceCost:round(pieceCost,6),supplierId:r.supplierId,supplierCode:r.supplierCode,description:r.description,postedAt:r.postedAt,
      costPrice:n(r.costPrice),costPriceOverride:r.costPriceOverride==null?null:n(r.costPriceOverride),productSalePrice:n(r.productSalePrice),storeSalePrice:r.storeSalePrice==null?null:n(r.storeSalePrice)};
  });
  // The newest corrected line of each product decides its cost, and only a
  // cost that is above the retail price is replaced.
  const newest=new Map();
  for(const l of lines.filter(x=>x.ok&&(!x.lineOnly||x.counted))){
    const key=`${l.companyId}:${l.productId}`,cur=newest.get(key);
    if(!cur||new Date(l.postedAt)>new Date(cur.postedAt))newest.set(key,l);
  }
  for(const l of lines.filter(x=>x.ok)){
    const lead=(!l.lineOnly||l.counted)&&newest.get(`${l.companyId}:${l.productId}`)===l;
    l.updatesProductCost=lead&&l.productSalePrice>0&&l.costPrice>l.productSalePrice;
    l.updatesStoreCost=lead&&l.costPriceOverride!=null&&l.costPriceOverride>(l.storeSalePrice??l.productSalePrice);
  }
  const accepted=lines.filter(x=>x.ok);
  const hash=crypto.createHash("sha256").update(JSON.stringify(accepted.map(l=>[l.lineId,l.factor,l.stockDelta,l.pieceCost,l.updatesProductCost,l.updatesStoreCost,Boolean(l.counted),Boolean(l.excluded)]))).digest("hex");
  return {hash,lines,summary:{requested:items.length,accepted:accepted.length,rejected:lines.length-accepted.length,stockUnitsAdded:round(accepted.reduce((s,l)=>s+l.stockDelta,0),2),productCostsUpdated:accepted.filter(l=>l.updatesProductCost).length,awaitingInvoiceLines:accepted.filter(l=>l.lineOnly&&!l.counted&&!l.excluded).length,stockExcludedLines:accepted.filter(l=>l.excluded).length,countedLines:accepted.filter(l=>l.counted).length}};
}

export async function previewPackRepair(db,input){
  const {items}=packRepairSchema.parse(input);
  const unique=[...new Map(items.map(i=>[i.lineId,i])).values()];
  return plan(await loadLines(db,unique.map(i=>i.lineId)),unique);
}

export async function applyPackRepair(db,actor,input){
  const body=packRepairApplySchema.parse(input);
  const unique=[...new Map(body.items.map(i=>[i.lineId,i])).values()];
  const preview=plan(await loadLines(db,unique.map(i=>i.lineId)),unique);
  if(preview.hash!==body.previewHash)throw Object.assign(new Error("Τα δεδομένα άλλαξαν από την προεπισκόπηση. Κάνε νέα προεπισκόπηση."),{status:409});
  const actorId=actor?.id||actor?.userId||null,results=[];
  const groups=new Map();
  for(const l of preview.lines.filter(x=>x.ok)){const k=`${l.companyId}:${l.storeId}`;groups.set(k,[...(groups.get(k)||[]),l])}
  for(const lines of groups.values()){
    const {companyId,storeId}=lines[0];
    await db.$transaction(async tx=>{
      await lockInvoiceStore(tx,companyId,storeId);
      for(const l of lines){
        // lockInvoiceStore serialises this store, so check-then-insert is safe.
        const done=await tx.$queryRaw`SELECT 1 FROM "StoreOperatorAudit" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${PACK_REPAIR_EVENT} AND "details"->>'lineId'=${l.lineId} LIMIT 1`;
        if(done[0]){results.push({lineId:l.lineId,skipped:"ALREADY_REPAIRED"});continue}
        const markerId=crypto.randomUUID();
        await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
          VALUES (${markerId},${companyId},${storeId},NULL,${actorId||'platform'},${PACK_REPAIR_EVENT},${JSON.stringify({lineId:l.lineId,orderId:l.orderId,productId:l.productId,oldFactor:l.oldFactor,newFactor:l.factor,stockDelta:l.stockDelta,pieceCost:l.pieceCost,...(l.counted?{countedAfterPosting:true}:{})})}::jsonb)`;
        const current=await tx.$queryRaw`SELECT "stockUnitsPerInvoiceUnit" FROM "PurchaseOrderLine" WHERE "id"=${l.lineId} FOR UPDATE`;
        if(Math.max(1,n(current[0]?.stockUnitsPerInvoiceUnit)||1)!==1)throw Object.assign(new Error(`Η γραμμή ${l.productName} άλλαξε στο μεταξύ.`),{status:409});
        await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "stockUnitsPerInvoiceUnit"=${l.factor},"invoiceUnit"='PACKAGE',"updatedAt"=NOW() WHERE "id"=${l.lineId}`;
        if(!l.lineOnly){
        await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"+${l.stockDelta},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${l.productId}`;
        await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
          VALUES (${crypto.randomUUID()},${storeId},${l.productId},'PURCHASE_PACK_CORRECTION',${l.stockDelta},${l.pieceCost},'PURCHASE_ORDER',${l.orderId},
          ${`Διόρθωση συσκευασίας αγοράς ${l.invoiceNumber||l.orderId}: ${l.description||l.productName} · ${l.quantity} × ${l.factor} τμχ`},${actorId},${`pack-repair:${l.lineId}`})`;
        }
        let costUpdated=false;
        if(l.updatesProductCost){await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${l.pieceCost},"updatedAt"=NOW() WHERE "id"=${l.productId} AND "companyId"=${companyId}`;costUpdated=true}
        if(l.updatesStoreCost){await tx.$executeRaw`UPDATE "StoreProduct" SET "costPriceOverride"=${l.pieceCost},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${l.productId}`;costUpdated=true}
        let mapped=0,central={learned:false};
        if(l.supplierId&&l.supplierCode){
          mapped=await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "unitsPerPackage"=${l.factor},"updatedAt"=NOW() WHERE "companyId"=${companyId} AND "supplierId"=${l.supplierId} AND "supplierItemCode"=${l.supplierCode}`;
          central=await learnCentralInvoiceCorrection(tx,{actor,companyId,supplierId:l.supplierId,line:{supplierCode:l.supplierCode,description:l.description,invoiceUnit:"PACKAGE",stockUnitsPerInvoiceUnit:l.factor}});
        }
        await tx.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||${JSON.stringify({costUpdated,companyMappingUpdated:n(mapped)>0,centralLearned:Boolean(central?.learned)})}::jsonb WHERE "id"=${markerId}`;
        results.push({lineId:l.lineId,lineOnly:Boolean(l.lineOnly),counted:Boolean(l.counted),stockDelta:l.stockDelta,pieceCost:l.pieceCost,costUpdated,companyMappingUpdated:n(mapped)>0,centralLearned:Boolean(central?.learned)});
      }
    },{timeout:60000});
  }
  return {summary:preview.summary,rejected:preview.lines.filter(x=>!x.ok).map(x=>({lineId:x.lineId,reason:x.reason})),results};
}

// 21/12/2026: the first 145 repairs did not check stocktakes. Where a finalized
// stocktake counted the product after the purchase was posted and before the
// repair, the added pieces sit on top of a real count. This reverses exactly
// those added pieces; the pack size, cost and learning on the line stay.
const COUNT_REVERSAL_EVENT='PURCHASE_PACK_REPAIR_COUNT_REVERSAL';
export const countReversalApplySchema=z.object({confirm:z.literal(true),previewHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();

async function loadCountedRepairs(db){
  return db.$queryRaw`
    SELECT a."id" AS "markerId",a."companyId",a."storeId",s."name" AS "storeName",a."details"->>'lineId' AS "lineId",a."details"->>'orderId' AS "orderId",
      a."details"->>'productId' AS "productId",p."name" AS "productName",o."invoiceNumber",m."quantity" AS "addedQuantity",m."unitCost"
    FROM "StoreOperatorAudit" a
    JOIN "Store" s ON s."id"=a."storeId"
    JOIN "PurchaseOrder" o ON o."id"=a."details"->>'orderId' AND o."companyId"=a."companyId" AND o."storeId"=a."storeId"
    JOIN "Product" p ON p."id"=a."details"->>'productId'
    JOIN "StockMovement" m ON m."idempotencyKey"='pack-repair:'||(a."details"->>'lineId') AND m."storeId"=a."storeId"
      AND m."productId"=a."details"->>'productId' AND m."movementType"='PURCHASE_PACK_CORRECTION' AND m."quantity">0
    WHERE a."eventType"=${PACK_REPAIR_EVENT}
      AND NOT EXISTS (SELECT 1 FROM "StoreOperatorAudit" r WHERE r."companyId"=a."companyId" AND r."storeId"=a."storeId" AND r."eventType"=${COUNT_REVERSAL_EVENT} AND r."details"->>'lineId'=a."details"->>'lineId')
      AND EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId"
        WHERE st."companyId"=a."companyId" AND st."storeId"=a."storeId" AND st."status"='FINALIZED' AND sl."productId"=a."details"->>'productId'
          AND sl."countedQuantity" IS NOT NULL
          AND COALESCE(sl."countedAt",st."finalizedAt")<m."createdAt"
          AND COALESCE(sl."countedAt",st."finalizedAt")>=(SELECT min(pm."createdAt") FROM "StockMovement" pm WHERE pm."sourceId"=o."id" AND pm."productId"=a."details"->>'productId' AND pm."movementType"='PURCHASE'))
    ORDER BY s."name",o."invoiceNumber",p."name"`;
}

function countReversalPlan(rows){
  const lines=rows.map(r=>({markerId:r.markerId,companyId:r.companyId,storeId:r.storeId,storeName:r.storeName,lineId:r.lineId,orderId:r.orderId,productId:r.productId,productName:r.productName,invoiceNumber:r.invoiceNumber,quantity:round(n(r.addedQuantity)),unitCost:n(r.unitCost)}));
  const hash=crypto.createHash("sha256").update(JSON.stringify(lines.map(l=>[l.lineId,l.productId,l.quantity]))).digest("hex");
  const byStore={};for(const l of lines){const k=l.storeName;byStore[k]=byStore[k]||{lines:0,units:0};byStore[k].lines++;byStore[k].units=round(byStore[k].units+l.quantity,2)}
  return {hash,lines,summary:{lines:lines.length,units:round(lines.reduce((s,l)=>s+l.quantity,0),2),byStore}};
}

export async function previewCountReversal(db){return countReversalPlan(await loadCountedRepairs(db))}

export async function applyCountReversal(db,actor,input){
  const body=countReversalApplySchema.parse(input);
  const preview=countReversalPlan(await loadCountedRepairs(db));
  if(preview.hash!==body.previewHash)throw Object.assign(new Error("Τα δεδομένα άλλαξαν από την προεπισκόπηση. Κάνε νέα προεπισκόπηση."),{status:409});
  const actorId=actor?.id||actor?.userId||null,results=[],groups=new Map();
  for(const l of preview.lines){const k=`${l.companyId}:${l.storeId}`;groups.set(k,[...(groups.get(k)||[]),l])}
  for(const lines of groups.values()){
    const {companyId,storeId}=lines[0];
    await db.$transaction(async tx=>{
      await lockInvoiceStore(tx,companyId,storeId);
      for(const l of lines){
        const done=await tx.$queryRaw`SELECT 1 FROM "StoreOperatorAudit" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${COUNT_REVERSAL_EVENT} AND "details"->>'lineId'=${l.lineId} LIMIT 1`;
        if(done[0]){results.push({lineId:l.lineId,skipped:"ALREADY_REVERSED"});continue}
        await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
          VALUES (${crypto.randomUUID()},${companyId},${storeId},NULL,${actorId||'platform'},${COUNT_REVERSAL_EVENT},${JSON.stringify({lineId:l.lineId,orderId:l.orderId,productId:l.productId,stockDelta:-l.quantity,repairMarkerId:l.markerId})}::jsonb)`;
        await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"-${l.quantity},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${l.productId}`;
        await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
          VALUES (${crypto.randomUUID()},${storeId},${l.productId},'PURCHASE_PACK_CORRECTION',${-l.quantity},${l.unitCost},'PURCHASE_ORDER',${l.orderId},
          ${`Αντιστροφή διόρθωσης συσκευασίας ${l.invoiceNumber||l.orderId}: το είδος μετρήθηκε σε μεταγενέστερη απογραφή`},${actorId},${`pack-repair-count-reversal:${l.lineId}`})`;
        results.push({lineId:l.lineId,stockDelta:-l.quantity});
      }
    },{timeout:60000});
  }
  return {summary:preview.summary,results};
}

export function registerPurchasePackRepair(router,db){
  // Platform session only: a support-access token acts inside one customer.
  const platformOnly=(req,res,next)=>req.user?.supportContext?res.status(403).json({error:"Απαιτείται η είσοδος Platform Super Admin, όχι πρόσβαση υποστήριξης."}):next();
  router.post("/purchase-pack-repair/preview",platformOnly,async(req,res,next)=>{try{res.json(await previewPackRepair(db,req.body))}catch(e){if(e instanceof z.ZodError)return res.status(400).json({error:"Μη έγκυρη λίστα γραμμών."});next(e)}});
  router.post("/purchase-pack-repair/count-reversal/preview",platformOnly,async(req,res,next)=>{try{res.json(await previewCountReversal(db))}catch(e){next(e)}});
  router.post("/purchase-pack-repair/count-reversal/apply",platformOnly,async(req,res,next)=>{try{res.json(await applyCountReversal(db,req.user,req.body))}catch(e){if(e instanceof z.ZodError)return res.status(400).json({error:"Λείπει η επιβεβαίωση."});if(e.status)return res.status(e.status).json({error:e.message});next(e)}});
  router.post("/purchase-pack-repair/apply",platformOnly,async(req,res,next)=>{try{res.json(await applyPackRepair(db,req.user,req.body))}catch(e){if(e instanceof z.ZodError)return res.status(400).json({error:"Μη έγκυρη λίστα γραμμών ή λείπει η επιβεβαίωση."});if(e.status)return res.status(e.status).json({error:e.message});next(e)}});
}
