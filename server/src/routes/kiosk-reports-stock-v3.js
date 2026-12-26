import {greeceDateInput,greeceRangeDate} from "../../../shared/greece-time.mjs";
import {Router} from "express";
import {Prisma} from "@prisma/client";
import {prisma} from "../prisma.js";
import {inventoryPurchaseUnitCostSql} from "../lib/inventory-purchase-unit-cost.js";

const router=Router();
// Same base-unit cost as the Warehouse page, never the price of a whole package.
const purchaseUnitCost=inventoryPurchaseUnitCostSql(Prisma.sql`stock_cost_audits`);
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const n=value=>Number(value||0);
const dayStart=value=>greeceRangeDate(value?String(value).slice(0,10):greeceDateInput(new Date(Date.now()-30*86400000)));
const dayEndExclusive=value=>new Date(greeceRangeDate(value?String(value).slice(0,10):greeceDateInput(),true).getTime()+1);

function requireAccess(req,res,next){
  if(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role))return res.status(403).json({error:"Η Ανάλυση αποθήκης είναι διαθέσιμη μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
  next();
}
router.use(requireAccess);

// Keep the canonical SQL and arithmetic shared; callers authorize their own scope.
export async function readStockAnalysisReport({companyId,from,to,storeId,q},{db=prisma,strictRead=false}={}){
    const text=q?`%${q}%`:null;
    if(storeId){const store=await db.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true}});if(!store)throw Object.assign(new Error("Δεν βρέθηκε το κατάστημα."),{status:404})}
    const rows=await db.$queryRaw`
      WITH stock_cost_audits AS MATERIALIZED (
        SELECT "id","companyId","storeId","eventType","details","createdAt" FROM "StoreOperatorAudit"
        WHERE "companyId"=${companyId} AND (${storeId}::text IS NULL OR "storeId"=${storeId})
          AND "eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'
      )
      SELECT p."id" AS "productId",p."sku",p."name",p."vatRate",p."unit",
        (COALESCE(sp."salePrice",p."salePrice") IS NULL) AS "_salePriceUnavailable",(COALESCE(NULLIF(lp."unitCost",0),p."costPrice") IS NULL) AS "_purchasePriceUnavailable",(p."vatRate" IS NULL) AS "_vatUnavailable",
        c."name" AS "categoryName",mp."subcategoryName",s."id" AS "storeId",s."name" AS "storeName",
        COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice",COALESCE(sp."currentStock",0) AS "currentStock",
        COALESCE(sa."salesQuantity",0) AS "salesQuantity",sa."lastSaleAt",COALESCE(sa."reversalQuantity",0) AS "reversalQuantity",
        COALESCE(NULLIF(lp."unitCost",0),p."costPrice",0) AS "purchasePrice",lp."documentDate" AS "lastPurchaseAt",lp."supplierName"
      FROM "StoreProduct" sp
      JOIN "Store" s ON s."id"=sp."storeId" AND s."companyId"=${companyId}
      JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
      LEFT JOIN "ProductCategory" c ON c."id"=p."categoryId" AND c."companyId"=p."companyId"
      LEFT JOIN "MasterProduct" mp ON mp."id"=p."masterProductId"
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(sl."quantity"),0) AS "salesQuantity",
          MAX(sale."occurredAt") FILTER (WHERE COALESCE(sale."source",'')<>'POS_REVERSAL') AS "lastSaleAt",
          ABS(COALESCE(SUM(sl."quantity") FILTER (WHERE sale."source"='POS_REVERSAL'),0)) AS "reversalQuantity"
        FROM "SaleLine" sl JOIN "Sale" sale ON sale."id"=sl."saleId"
        WHERE sl."productId"=p."id" AND sale."companyId"=${companyId} AND sale."storeId"=sp."storeId"
          AND sale."status"='COMPLETED' AND sale."occurredAt">=${from} AND sale."occurredAt"<${to}
      ) sa ON true
      LEFT JOIN LATERAL (
        SELECT ${purchaseUnitCost} AS "unitCost",d."documentDate",sup."name" AS "supplierName"
        FROM (
          SELECT l."id" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
          WHERE d."companyId"=${companyId} AND d."status"='APPROVED' AND d."storeId"=sp."storeId" AND l."productId"=p."id"
            AND d."documentType" IS DISTINCT FROM 'CREDIT_NOTE'
          ORDER BY d."documentDate" DESC,d."createdAt" DESC,l."id" DESC LIMIT 1
        ) latest JOIN "PurchaseDocumentLine" l ON l."id"=latest."id" JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
        LEFT JOIN "Supplier" sup ON sup."id"=d."supplierId" AND sup."companyId"=d."companyId"
      ) lp ON true
      WHERE sp."active"=true AND p."active"=true AND (${storeId}::text IS NULL OR sp."storeId"=${storeId})
        AND (${text}::text IS NULL OR p."name" ILIKE ${text} OR COALESCE(p."sku",'') ILIKE ${text})
      ORDER BY p."name",s."name" LIMIT ${strictRead?10001:10000}`;
    if(strictRead&&rows.length>10000)throw Object.assign(new Error("Υπέρβαση ορίου αναφοράς."),{status:503,code:"STAFF_REPORT_LIMIT"});
    const items=rows.map(({_salePriceUnavailable,_purchasePriceUnavailable,_vatUnavailable,...r})=>{
      const currentStock=n(r.currentStock),salePrice=n(r.salePrice),purchasePrice=n(r.purchasePrice),vatRate=n(r.vatRate),salesQuantity=n(r.salesQuantity),reversalQuantity=n(r.reversalQuantity);
      const saleNet=salePrice/(1+vatRate/100),retailValue=currentStock*salePrice,purchaseValue=currentStock*purchasePrice;
      return {...r,...(strictRead?{_salePriceUnavailable,_purchasePriceUnavailable,_vatUnavailable}:{}),currentStock,salePrice,purchasePrice,vatRate,salesQuantity,reversalQuantity,retailValue,purchaseValue,margin:saleNet>0?((saleNet-purchasePrice)/saleNet)*100:0};
    });
    return {items,count:items.length,totalStockQuantity:items.reduce((a,r)=>a+r.currentStock,0),totalRetailValue:items.reduce((a,r)=>a+r.retailValue,0),totalPurchaseValue:items.reduce((a,r)=>a+r.purchaseValue,0),totalSalesQuantity:items.reduce((a,r)=>a+r.salesQuantity,0),totalReversalQuantity:items.reduce((a,r)=>a+r.reversalQuantity,0),from,to,reversalAware:true};
}
router.get("/stock-analysis",async(req,res,next)=>{
  try{res.json(await readStockAnalysisReport({companyId:req.user.companyId,from:dayStart(req.query.from),to:dayEndExclusive(req.query.to),storeId:String(req.query.storeId||"")||null,q:String(req.query.q||"").trim()||null}))}catch(error){next(error)}
});

router.get("/stock-analysis/:productId/movements",async(req,res,next)=>{
  try{
    const companyId=req.user.companyId,productId=String(req.params.productId),from=dayStart(req.query.from),to=dayEndExclusive(req.query.to),storeId=String(req.query.storeId||"")||null;
    const product=await prisma.$queryRaw`SELECT "id","name","sku" FROM "Product" WHERE "id"=${productId} AND "companyId"=${companyId} LIMIT 1`;
    if(!product[0])return res.status(404).json({error:"Δεν βρέθηκε το είδος."});
    const rows=await prisma.$queryRaw`
      SELECT sm."id",sm."createdAt",sm."movementType",sm."quantity",sm."unitCost",sm."sourceType",sm."sourceId",sm."note",s."name" AS "storeName",u."fullName" AS "operatorName"
      FROM "StockMovement" sm JOIN "Store" s ON s."id"=sm."storeId" AND s."companyId"=${companyId}
      LEFT JOIN "User" u ON u."id"=sm."createdByUserId"
      WHERE sm."productId"=${productId} AND sm."createdAt">=${from} AND sm."createdAt"<${to}
        AND (${storeId}::text IS NULL OR sm."storeId"=${storeId})
      ORDER BY sm."createdAt" DESC LIMIT 2000`;
    res.json({product:product[0],items:rows.map(r=>({...r,quantity:n(r.quantity),unitCost:n(r.unitCost),value:Math.abs(n(r.quantity))*n(r.unitCost)})),count:rows.length});
  }catch(error){next(error)}
});

export default router;
