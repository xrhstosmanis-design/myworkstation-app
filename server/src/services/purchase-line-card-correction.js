import crypto from "crypto";
import {z} from "zod";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";

// Moves single lines of posted purchases to the right product card. Only the
// listed line changes: its product, its stock units (from the wrong card to the
// right one), a cost that came from it, and the supplier code's mapping. The
// rest of the invoice, its totals and payments stay as they are, so a store does
// not have to reopen a 30-line invoice for one line.
// A side that was counted in a finalized stocktake after the posting keeps its
// counted stock. Everything is refused unless the invoice's own movements add up
// exactly to its lines.
const EVENT="PURCHASE_LINE_CARD_CORRECTED";
const id=z.string().min(1).max(180);
const shape={storeId:id,reason:z.string().trim().min(5).max(300),
  items:z.array(z.object({lineId:id,productId:id}).strict()).min(1).max(100)};
export const lineCardPreviewSchema=z.object(shape).strict();
export const lineCardApplySchema=z.object({...shape,confirm:z.literal(true),previewHash:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
const n=value=>Number(value||0);
const round=(value,digits=4)=>Math.round(n(value)*10**digits)/10**digits;
const near=(a,b)=>Math.abs(n(a)-n(b))<0.0005;
const units=line=>round(n(line.quantity)*(line.invoiceUnit==="PACKAGE"?Math.max(1,n(line.factor)||1):1));
const pieceCost=line=>units(line)>0?round((n(line.netAmount)+n(line.exciseTotal))/units(line),6):0;
const fail=(message,status=409)=>Object.assign(new Error(message),{status});

async function load(db,companyId,storeId,items){
  const lineIds=items.map(item=>item.lineId),targetIds=[...new Set(items.map(item=>item.productId))];
  const selected=await db.$queryRaw`SELECT l."orderId" FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE l."id"=ANY(${lineIds}::text[]) AND o."companyId"=${companyId} AND o."storeId"=${storeId}`;
  const orderIds=[...new Set(selected.map(row=>row.orderId))];
  const lines=await db.$queryRaw`SELECT l."id" AS "lineId",l."orderId",l."productId",l."supplierCode",l."description",l."quantity",l."netAmount",l."exciseTotal",
      l."invoiceUnit",l."stockUnitsPerInvoiceUnit" AS "factor",o."supplierId",o."status",o."invoiceNumber",o."createdAt",p."name" AS "productName"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId" LEFT JOIN "Product" p ON p."id"=l."productId"
    WHERE l."orderId"=ANY(${orderIds}::text[]) AND o."companyId"=${companyId} AND o."storeId"=${storeId} ORDER BY l."id"`;
  const documents=await db.$queryRaw`SELECT dl."id",dl."purchaseDocumentId" AS "orderId",dl."productId",dl."description",dl."quantity",dl."netAmount"
    FROM "PurchaseDocumentLine" dl JOIN "PurchaseDocument" d ON d."id"=dl."purchaseDocumentId"
    WHERE d."id"=ANY(${orderIds}::text[]) AND d."companyId"=${companyId} AND d."storeId"=${storeId}
      AND d."sourceType"='PURCHASE_ORDER' AND d."status"='APPROVED' AND d."documentType"='INVOICE' ORDER BY dl."id"`;
  const movements=await db.$queryRaw`SELECT m."sourceId" AS "orderId",m."productId",SUM(m."quantity") AS "quantity",MIN(m."createdAt") AS "postedAt"
    FROM "StockMovement" m WHERE m."storeId"=${storeId} AND m."sourceType"='PURCHASE_ORDER' AND m."sourceId"=ANY(${orderIds}::text[]) GROUP BY 1,2`;
  const productIds=[...new Set([...targetIds,...lines.map(line=>line.productId).filter(Boolean)])];
  const products=await db.$queryRaw`SELECT p."id",p."name",p."active",p."trackStock",p."costPrice",to_jsonb(p)->>'salePrice' AS "salePrice",sp."currentStock",sp."costPriceOverride",
      (SELECT MAX(COALESCE(sl."countedAt",st."finalizedAt")) FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId"
        WHERE st."companyId"=${companyId} AND st."storeId"=${storeId} AND st."status"='FINALIZED' AND sl."productId"=p."id" AND sl."countedQuantity" IS NOT NULL) AS "countedAt"
    FROM "Product" p LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
    WHERE p."companyId"=${companyId} AND p."id"=ANY(${productIds}::text[])`;
  // Newest posted purchases of the two cards decide the cost after the move.
  const recent=await db.$queryRaw`SELECT l."id" AS "lineId",l."productId",l."quantity",l."netAmount",l."exciseTotal",l."invoiceUnit",l."stockUnitsPerInvoiceUnit" AS "factor",o."createdAt"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE o."companyId"=${companyId} AND l."productId"=ANY(${productIds}::text[]) AND l."quantity">0 AND l."netAmount">0 AND COALESCE(l."gift",false)=false
      AND o."status" IN ('FINAL','INVOICED') AND EXISTS (SELECT 1 FROM "StockMovement" m WHERE m."sourceType"='PURCHASE_ORDER' AND m."sourceId"=o."id" AND m."productId"=l."productId")
    ORDER BY o."createdAt" DESC,l."id"`;
  return {lines,documents,movements,products,recent};
}

function plan(data,items){
  const byLine=new Map(data.lines.map(line=>[line.lineId,line])),byProduct=new Map(data.products.map(product=>[product.id,product]));
  const movement=(orderId,productId)=>data.movements.find(row=>row.orderId===orderId&&row.productId===productId);
  const usedDocuments=new Set();
  const lines=items.map(({lineId,productId})=>{
    const line=byLine.get(lineId),target=byProduct.get(productId);
    if(!line)return {lineId,productId,ok:false,reason:"LINE_NOT_FOUND"};
    const base={lineId,orderId:line.orderId,invoiceNumber:line.invoiceNumber,description:line.description,fromProductId:line.productId,fromProduct:line.productName,productId,toProduct:target?.name||null};
    const refuse=reason=>({...base,ok:false,reason});
    if(!target||!target.active)return refuse("PRODUCT_NOT_FOUND");
    if(line.productId===productId)return refuse("ALREADY_THERE");
    const source=line.productId?byProduct.get(line.productId):null;
    if(!source)return refuse("LINE_WITHOUT_PRODUCT");
    if(!["FINAL","INVOICED"].includes(line.status))return refuse("NOT_APPROVED");
    if(!source.trackStock||!target.trackStock)return refuse("STOCK_NOT_TRACKED");
    const posted=movement(line.orderId,line.productId);
    if(!posted)return refuse("NO_STOCK_POSTING");
    const expected=data.lines.filter(other=>other.orderId===line.orderId&&other.productId===line.productId).reduce((sum,other)=>sum+units(other),0);
    if(!(units(line)>0)||!near(expected,posted.quantity))return refuse("STOCK_MISMATCH");
    const documents=data.documents.filter(row=>row.orderId===line.orderId&&row.productId===line.productId&&row.description===line.description
      &&near(row.quantity,line.quantity)&&near(row.netAmount,line.netAmount)&&!usedDocuments.has(row.id));
    if(documents.length!==1)return refuse("DOCUMENT_LINE_UNCLEAR");
    usedDocuments.add(documents[0].id);
    const counted=product=>Boolean(product.countedAt&&new Date(product.countedAt)>=new Date(posted.postedAt));
    const quantity=units(line);
    return {...base,ok:true,documentLineId:documents[0].id,supplierId:line.supplierId,supplierCode:line.supplierCode,createdAt:line.createdAt,quantity,pieceCost:pieceCost(line),
      fromDelta:counted(source)?0:-quantity,toDelta:counted(target)?0:quantity,fromCounted:counted(source),toCounted:counted(target)};
  });
  const accepted=lines.filter(line=>line.ok),moved=new Map(accepted.map(line=>[line.lineId,line.productId]));
  // Piece cost of what stays on the old card in the same invoice (reports read
  // the latest correction movement of a product and document).
  for(const line of accepted){
    const rest=data.lines.filter(other=>other.orderId===line.orderId&&other.productId===line.fromProductId&&!moved.has(other.lineId)),total=rest.reduce((sum,other)=>sum+units(other),0);
    line.fromUnitCost=total>0?round(rest.reduce((sum,other)=>sum+n(other.netAmount)+n(other.exciseTotal),0)/total,6):line.pieceCost;
  }
  const after=data.recent.map(row=>({...row,productId:moved.get(row.lineId)||row.productId}));
  const products=[...new Set(accepted.flatMap(line=>[line.fromProductId,line.productId]))].map(productId=>{
    const product=byProduct.get(productId),delta=round(accepted.reduce((sum,line)=>sum+(line.fromProductId===productId?line.fromDelta:0)+(line.productId===productId?line.toDelta:0),0));
    // Token-billed free goods (see purchase-order-unresolved-guard) never decide the cost.
    const paid=row=>!(pieceCost(row)<0.03&&pieceCost(row)<0.04*n(product.salePrice));
    const costPrice=n(product.costPrice),newest=after.filter(row=>row.productId===productId&&paid(row)).sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt))[0];
    const cameFromMoved=accepted.some(line=>line.fromProductId===productId&&near(line.pieceCost,costPrice)),newestIsMoved=Boolean(newest&&moved.has(newest.lineId));
    const next=newest&&(cameFromMoved||newestIsMoved)?pieceCost(newest):costPrice;
    return {productId,name:product.name,stockBefore:n(product.currentStock),stockDelta:delta,stockAfter:round(n(product.currentStock)+delta),
      costBefore:costPrice,costAfter:next>0&&!near(next,costPrice)?next:costPrice,hasStoreCost:product.costPriceOverride!=null};
  });
  const hash=crypto.createHash("sha256").update(JSON.stringify([accepted.map(line=>[line.lineId,line.documentLineId,line.fromProductId,line.productId,line.quantity,line.fromDelta,line.toDelta,line.pieceCost]),
    products.map(product=>[product.productId,product.costBefore,product.costAfter])])).digest("hex");
  return {hash,lines,products,accepted:accepted.length,rejected:lines.length-accepted.length};
}
const unique=items=>{
  if(new Set(items.map(item=>item.lineId)).size!==items.length)throw fail("Η ίδια γραμμή υπάρχει δύο φορές.",400);
  return items;
};
async function requireStore(db,companyId,storeId){
  const rows=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId} LIMIT 1`;
  if(!rows[0])throw fail("Δεν βρέθηκε το κατάστημα.",404);
}

export async function previewLineCardCorrection(db,user,input){
  const body=lineCardPreviewSchema.parse(input),items=unique(body.items);
  await requireStore(db,user.companyId,body.storeId);
  return plan(await load(db,user.companyId,body.storeId,items),items);
}

export async function applyLineCardCorrection(db,user,input){
  const body=lineCardApplySchema.parse(input),items=unique(body.items),companyId=user.companyId,{storeId}=body;
  await requireStore(db,companyId,storeId);
  return db.$transaction(async tx=>{
    // Same store lock as invoice posting, reopening and pack repair.
    await lockInvoiceStore(tx,companyId,storeId);
    await tx.$queryRaw`SELECT "id" FROM "PurchaseOrderLine" WHERE "id"=ANY(${items.map(item=>item.lineId)}::text[]) ORDER BY "id" FOR UPDATE`;
    const result=plan(await load(tx,companyId,storeId,items),items);
    if(result.rejected||result.hash!==body.previewHash)throw fail("Τα δεδομένα άλλαξαν από την προεπισκόπηση. Κάνε νέα προεπισκόπηση.");
    const [actor]=await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${user.id} AND "companyId"=${companyId} LIMIT 1`;
    const actorId=actor?.id||null;
    for(const line of result.lines){
      const correctionId=crypto.randomUUID();
      await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${line.productId},"updatedAt"=NOW() WHERE "id"=${line.lineId}`;
      await tx.$executeRaw`UPDATE "PurchaseDocumentLine" SET "productId"=${line.productId} WHERE "id"=${line.documentLineId}`;
      for(const [side,productId,delta,cost] of [["from",line.fromProductId,line.fromDelta,line.fromUnitCost],["to",line.productId,line.toDelta,line.pieceCost]]){
        if(!delta)continue;
        await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","currentStock") VALUES (${crypto.randomUUID()},${storeId},${productId},${delta})
          ON CONFLICT ("storeId","productId") DO UPDATE SET "currentStock"="StoreProduct"."currentStock"+${delta},"updatedAt"=NOW()`;
        await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
          VALUES (${crypto.randomUUID()},${storeId},${productId},'PURCHASE_PACK_CORRECTION',${delta},${cost},'PURCHASE_ORDER',${line.orderId},
            ${`Διόρθωση είδους αγοράς ${line.invoiceNumber||line.orderId}: ${line.description} · ${line.fromProduct} → ${line.toProduct}`.slice(0,500)},${actorId},${`line-card:${correctionId}:${side}`})`;
      }
      const code=String(line.supplierCode||"").trim();
      const mapped=line.supplierId&&code?await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "productId"=${line.productId},"updatedAt"=NOW()
        WHERE "companyId"=${companyId} AND "supplierId"=${line.supplierId} AND "supplierItemCode"=${code} AND "productId"=${line.fromProductId}`:0;
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${correctionId},${companyId},${storeId},${user.operatorId||null},${user.id},${EVENT},${JSON.stringify({lineId:line.lineId,orderId:line.orderId,documentLineId:line.documentLineId,
          fromProductId:line.fromProductId,productId:line.productId,quantity:line.quantity,fromDelta:line.fromDelta,toDelta:line.toDelta,pieceCost:line.pieceCost,mappingUpdated:n(mapped)>0,reason:body.reason,stockChanged:Boolean(line.fromDelta||line.toDelta)})}::jsonb)`;
    }
    for(const product of result.products.filter(row=>!near(row.costBefore,row.costAfter)))
      await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${product.costAfter},"updatedAt"=NOW() WHERE "id"=${product.productId} AND "companyId"=${companyId}`;
    return {ok:true,corrected:result.accepted,products:result.products};
  },{timeout:60000});
}

const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER"].includes(req.user?.role);
export const createLineCardHandler=(db,action)=>async(req,res,next)=>{try{
  if(!allowed(req))return res.sendStatus(403);
  res.set("Cache-Control","private, no-store");
  res.json(await (action==="apply"?applyLineCardCorrection:previewLineCardCorrection)(db,req.user,req.body||{}));
}catch(error){next(error)}};
