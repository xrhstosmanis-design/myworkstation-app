import {Prisma} from "@prisma/client";
import {readSupplierComparison} from './supplier-comparison-report.js';
import {inventoryPurchaseUnitCostSql} from '../lib/inventory-purchase-unit-cost.js';
const cost=inventoryPurchaseUnitCostSql(Prisma.sql`margin_cost_audits`);
export async function readNegativeMarginWarnings(db,{companyId,storeId,page=1,pageSize=30,search='',now=new Date(),financial=false}){
 if(!companyId||!storeId||!Number.isInteger(page)||page<1||page>10000||!Number.isInteger(pageSize)||pageSize<1||pageSize>200||typeof search!=='string'||search.length>120)throw Object.assign(Error('Μη έγκυρο κατάστημα ή φίλτρο.'),{status:400});
 const term=search.trim().toLocaleLowerCase('el-GR');
 // Read the store audit once instead of rescanning its full history per product.
 const rows=await db.$queryRaw`
 WITH margin_cost_audits AS MATERIALIZED (
 SELECT "id","companyId","storeId","eventType","details","createdAt"
 FROM "StoreOperatorAudit"
 WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'
 ),latest AS (
 SELECT DISTINCT ON(l."productId") l."id" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
 JOIN "StoreProduct" sp ON sp."productId"=l."productId" AND sp."storeId"=${storeId} AND sp."active"=TRUE
 JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId} AND p."active"=TRUE
 WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED' AND d."documentType" IS DISTINCT FROM 'CREDIT_NOTE'
 ORDER BY l."productId",d."documentDate" DESC,d."createdAt" DESC,l."id" DESC
 ),
 -- Reuse the canonical cost for filtering, unit difference and margin.
 priced AS MATERIALIZED (
 SELECT p."id" AS "productId",p."sku",p."name",${cost} AS "netCost",COALESCE(sp."salePrice",p."salePrice") AS "grossRetail",
 CASE WHEN sp."vatDepartmentIdOverride" IS NULL THEN p."vatRate" ELSE vd."vatRate" END AS vat,
 d."documentDate" AS "purchaseDate",d."id" AS "purchaseDocumentId",d."documentNumber" AS "purchaseDocumentNumber",
 (SELECT po."id" FROM "PurchaseOrder" po WHERE d."sourceType"='PURCHASE_ORDER' AND po."id"=d."id" AND po."companyId"=d."companyId" AND po."storeId"=d."storeId") AS "purchaseOrderId",
 (SELECT s."name" FROM "Supplier" s WHERE s."id"=d."supplierId" AND s."companyId"=d."companyId") AS "purchaseSupplierName"
 FROM latest x JOIN "PurchaseDocumentLine" l ON l."id"=x."id" JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
 JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId} AND p."active"=TRUE
 JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=TRUE
 LEFT JOIN "ManagementVatDepartment" vd ON vd."id"=sp."vatDepartmentIdOverride" AND vd."companyId"=${companyId}
 WHERE (${term}='' OR strpos(lower(p."name"),${term})>0 OR strpos(lower(COALESCE(p."sku",'')),${term})>0)
 ),netted AS (SELECT *,"grossRetail"::numeric/NULLIF(1+vat::numeric/100,0) AS "netRetail" FROM priced WHERE vat BETWEEN 0 AND 100),
 flagged AS (SELECT *,"netRetail"-"netCost" AS "unitDifference",100*("netRetail"-"netCost")/NULLIF("netRetail",0) AS margin FROM netted WHERE "netCost">0 AND "netRetail">0 AND "netCost">"netRetail"+0.00000001)
 SELECT (SELECT COUNT(*)::int FROM flagged) AS total,
 COALESCE((SELECT json_agg(result ORDER BY result."name",result."productId") FROM (SELECT * FROM flagged ORDER BY "name","productId" LIMIT ${pageSize} OFFSET ${(page-1)*pageSize})result),'[]'::json) AS items`;
 const total=Number(rows[0]?.total||0);
 const items=rows[0]?.items||[];
 const comparison=financial&&items.length?await readSupplierComparison(db,{companyId,storeId,productIds:items.map(row=>row.productId)}):[];
 const comparisonByDocument=new Map(comparison.map(row=>[JSON.stringify([row.productId,row.lastDocumentId]),row]));
 for(const row of items){
  const evidence=comparisonByDocument.get(JSON.stringify([row.productId,row.purchaseDocumentId]));
  if(evidence?.reason)row.purchaseReviewReason=evidence.reason;
 }
 return {storeId,page,pageSize,total,pages:Math.max(1,Math.ceil(total/pageSize)),checkedAt:now.toISOString(),basis:'Τρέχουσα καθαρή λιανική και τελευταία εγκεκριμένη αγορά ανά τεμάχιο στο ίδιο κατάστημα. Δεν αποτελεί ιστορική ζημία πωλήσεων.',items:items.map(row=>financial?row:({productId:row.productId,sku:row.sku,name:row.name}))};
}
export async function readNegativeMarginSnapshot(db,input){return db.$transaction(async tx=>{await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5000ms'");return readNegativeMarginWarnings(tx,input)},{isolationLevel:'RepeatableRead',maxWait:2000,timeout:8000})}
