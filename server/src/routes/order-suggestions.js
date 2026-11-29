import {greeceDateInput} from '../../../shared/greece-time.mjs';
import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {expectedReceiptRows,expectedReceiptReadiness} from '../services/supplier-expected-receipts.js';
import {Router} from "express";
import {z} from "zod";
import {requireStoreModule} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {buildOrderSuggestions} from "../lib/order-suggestions.js";
import {buildSupplierOrderGroups,SUPPLIER_EVIDENCE_LIMIT} from "../lib/supplier-order-groups.js";

const optionsSchema=z.object({historyDays:z.coerce.number().int().min(7).max(90).default(30),coverageDays:z.coerce.number().int().min(1).max(60).default(7),leadDays:z.coerce.number().int().min(0).max(30).default(3)});
export async function readOrderSuggestions(db,{storeId,companyId,options,now=new Date(),salesPeriod,requireReceiptTiming=false}){
  if(db.$transaction)return db.$transaction(tx=>readOrderSuggestions(tx,{storeId,companyId,options,now,salesPeriod,requireReceiptTiming}),{isolationLevel:"RepeatableRead",timeout:30000});
  const from=salesPeriod?.from||new Date(now.getTime()-options.historyDays*86400000),to=salesPeriod?.toExclusive||now;
  // Sale.occurredAt stores UTC in timestamp without time zone. Explicit calendar
  // bounds must stay UTC even when PostgreSQL uses Europe/Athens; retain legacy bounds.
  const rows=await db.$queryRaw`
    SELECT p."id" AS "productId",p."name",p."sku",p."unit",sp."currentStock",sp."minStock",
      EXISTS(SELECT 1 FROM "Recipe" r WHERE r."companyId"=${companyId} AND r."productId"=p."id" AND r."active"=TRUE)
        OR EXISTS(SELECT 1 FROM "PreparationRecipeLine" r WHERE r."companyId"=${companyId} AND r."productId"=p."id" AND r."automatic"=TRUE) AS "hasRecipe",
      COALESCE(pending."review",'[]'::jsonb) AS "pendingPurchaseReview",
      COALESCE(sales."soldQuantity",0) AS "soldQuantity",COALESCE(sales."returnedQuantity",0) AS "returnedQuantity"
    FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
    LEFT JOIN LATERAL (
      SELECT COALESCE(SUM(GREATEST(l."quantity",0)) FILTER(WHERE s."source" NOT IN ('POS_REVERSAL','WASTE','SELF_CONSUMPTION','PRODUCT_DESTRUCTION')),0) AS "soldQuantity",
        COALESCE(SUM(CASE WHEN s."source"='POS_REVERSAL' THEN ABS(l."quantity") ELSE GREATEST(-l."quantity",0) END)
          FILTER(WHERE s."source" NOT IN ('WASTE','SELF_CONSUMPTION','PRODUCT_DESTRUCTION')),0) AS "returnedQuantity"
      FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId"
      WHERE l."productId"=p."id" AND s."companyId"=${companyId} AND s."storeId"=${storeId}
        AND s."status"='COMPLETED' AND (
          (${Boolean(salesPeriod)} AND s."occurredAt">=${from.toISOString().slice(0,-1)}::timestamp
            AND s."occurredAt"<${to.toISOString().slice(0,-1)}::timestamp AND s."occurredAt"<=${now.toISOString().slice(0,-1)}::timestamp)
          OR (NOT ${Boolean(salesPeriod)} AND s."occurredAt">=${from} AND s."occurredAt"<=${now}))
    ) sales ON TRUE
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('status',review."status",'orderCount',review."orderCount",
        'recordedStockQuantity',CASE WHEN review."unconvertedLineCount"=0 THEN review."quantity" ELSE NULL END,
        'unconvertedLineCount',review."unconvertedLineCount") ORDER BY review."status") AS "review"
      FROM (
        SELECT o."status",COUNT(DISTINCT o."id")::int AS "orderCount",
          SUM(l."quantity"*l."stockUnitsPerInvoiceUnit") AS "quantity",
          COUNT(*) FILTER (WHERE l."quantity" IS NULL OR l."quantity"<=0 OR l."stockUnitsPerInvoiceUnit" IS NULL
            OR l."stockUnitsPerInvoiceUnit"<=0 OR l."quantity"::text IN ('NaN','Infinity','-Infinity')
            OR l."stockUnitsPerInvoiceUnit"::text IN ('NaN','Infinity','-Infinity'))::int AS "unconvertedLineCount"
        FROM "PurchaseOrder" o JOIN "PurchaseOrderLine" l ON l."orderId"=o."id" AND l."productId"=p."id"
        WHERE o."companyId"=${companyId} AND o."storeId"=${storeId}
          AND (o."status"='NEW' OR (o."status"='FINAL' AND o."awaitingInvoice"=TRUE))
        GROUP BY o."status"
      ) review
    ) pending ON TRUE
    WHERE sp."storeId"=${storeId} AND sp."active"=TRUE AND p."active"=TRUE AND p."trackStock"=TRUE
    ORDER BY p."name",p."id"`;
  const expectedReceipts=await expectedReceiptReadiness(db);
  const expected=expectedReceipts.available?await expectedReceiptRows(db,{storeId,companyId}):[];
  const today=requireReceiptTiming?greeceDateInput(now):null;
  const cutoff=today?new Date(Date.parse(today+'T00:00:00Z')+options.leadDays*86400000).toISOString().slice(0,10):null;
  for(const row of rows){
    const pending=expected.filter(item=>item.productId===row.productId);
    row.expectedReceiptsAvailable=expectedReceipts.available;
    row.expectedReceiptsAvailabilityReason=expectedReceipts.reason;
    row.expectedReceiptReviewReasons=[...new Set(pending.filter(item=>Number(item.remainingQuantity)!==0).flatMap(item=>[item.reviewReason,item.postedPurchaseReviewReason]).filter(Boolean))];
    const safe=pending.filter(item=>!item.reviewReason);
    const countable=requireReceiptTiming?safe.filter(item=>item.arrivalDate>=today&&item.arrivalDate<=cutoff):safe;
    const total=countable.reduce((sum,item)=>sum+Number(item.remainingQuantity),0);
    row.confirmedPendingStockQuantity=Number.isFinite(total)&&total<=Number.MAX_SAFE_INTEGER?total:null;
    if(requireReceiptTiming){
      const undated=safe.filter(item=>!item.arrivalDate).reduce((sum,item)=>sum+Number(item.remainingQuantity),0);
      row.undatedPendingStockQuantity=Number.isFinite(undated)&&undated>0?undated:null;
    }
    if(row.confirmedPendingStockQuantity===null)row.expectedReceiptReviewReasons.push("Η αναμενόμενη ποσότητα χρειάζεται αριθμητικό έλεγχο.");
  }
  return {storeId,generatedAt:now.toISOString(),from:from.toISOString(),to:to.toISOString(),options,expectedReceipts,rows:buildOrderSuggestions(rows,{...options,calendarPeriod:Boolean(salesPeriod)})};
}

export async function readSupplierOrderSuggestions(db,scope){
  // Both sales/stock proposals and supplier evidence must describe one snapshot.
  return db.$transaction(async tx=>{
    const proposal=await readOrderSuggestions(tx,scope);
    const {storeId,companyId}=scope;
    const from=new Date(proposal.from),to=new Date(proposal.to);
    const evidence=await tx.$queryRaw`
      SELECT DISTINCT p."id" AS "productId",s."id" AS "supplierId",s."name" AS "supplierName",d."id" AS "documentId"
      FROM "PurchaseDocumentLine" l
      JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
      JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId} AND p."active"=TRUE AND p."trackStock"=TRUE
      JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=TRUE
      JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=${companyId}
      WHERE d."companyId"=${companyId} AND d."storeId"=${storeId}
        AND d."status"='APPROVED' AND d."documentType"='INVOICE' AND l."quantity">0
        AND d."documentDate">=${from} AND d."documentDate"<=${to}
      ORDER BY p."id",s."id",s."name",d."id" LIMIT ${SUPPLIER_EVIDENCE_LIMIT+1}`;
    const complete=evidence.length<=SUPPLIER_EVIDENCE_LIMIT;
    return {...proposal,...buildSupplierOrderGroups(proposal.rows,evidence,{complete}),supplierEvidence:{from:proposal.from,to:proposal.to,historyDays:proposal.options.historyDays,limit:SUPPLIER_EVIDENCE_LIMIT,complete,observedDocumentProductSupplierCount:evidence.length,physicalDeliveryFrequencyVerified:false}};
  },{isolationLevel:"RepeatableRead"});
}

async function requireOrderSuggestionsRead(req){
  if(req.user?.staffAccess!==true)return;
  const {id:storeId,companyId}=req.targetStore;
  if(req.user.storeId!==storeId||req.user.companyId!==companyId||req.staffGrant?.capability!=='order-suggestions.read')throw staffError();
  await requireStaffGrant(prisma,req.user,storeId,'order-suggestions.read');
}

const router=Router();
router.get("/order-suggestions",requireStoreModule("ORDER_SUGGESTIONS"),async(req,res,next)=>{
  try{
    const parsed=optionsSchema.safeParse(req.query);
    if(!parsed.success)return res.status(400).json({error:"Έλεγξε τις ημέρες ιστορικού (7–90), κάλυψης (1–60) και παράδοσης (0–30)."});
    res.set("Cache-Control","no-store");
    await requireOrderSuggestionsRead(req);
    const result=await readOrderSuggestions(prisma,{storeId:req.targetStore.id,companyId:req.targetStore.companyId,options:parsed.data});
    await requireOrderSuggestionsRead(req);
    res.json(result);
  }catch(error){next(error);}
});
router.get("/order-suggestions/by-supplier",requireStoreModule("ORDER_SUGGESTIONS"),async(req,res,next)=>{
  try{
    const parsed=optionsSchema.safeParse(req.query);
    if(!parsed.success)return res.status(400).json({error:"Έλεγξε τις ημέρες ιστορικού (7–90), κάλυψης (1–60) και παράδοσης (0–30)."});
    res.set("Cache-Control","no-store");
    await requireOrderSuggestionsRead(req);
    const result=await readSupplierOrderSuggestions(prisma,{storeId:req.targetStore.id,companyId:req.targetStore.companyId,options:parsed.data});
    await requireOrderSuggestionsRead(req);
    res.json(result);
  }catch(error){next(error);}
});
export default router;
