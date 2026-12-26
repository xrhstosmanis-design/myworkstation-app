import {Prisma} from "@prisma/client";
// Canonical Warehouse base-unit cost, including posted package corrections.
export const inventoryPurchaseUnitCostSql=(auditSource=Prisma.sql`"StoreOperatorAudit"`)=>Prisma.sql`CASE WHEN d."documentType" IS DISTINCT FROM 'CREDIT_NOTE' THEN COALESCE(
      (SELECT (entry->>'unitCost')::numeric
       FROM ${auditSource} a
       CROSS JOIN LATERAL jsonb_array_elements(a."details"->'corrections') entry
       WHERE a."companyId"=d."companyId" AND a."storeId"=d."storeId"
         AND a."eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'
         AND a."details"->>'purchaseDocumentId'=d."id" AND entry->>'productId'=l."productId"
       ORDER BY a."createdAt" DESC,a."id" DESC LIMIT 1),
      (SELECT sm."unitCost" FROM "StockMovement" sm
       WHERE sm."sourceType"='PURCHASE_ORDER' AND sm."sourceId"=d."id"
         AND sm."storeId"=d."storeId" AND sm."productId"=l."productId"
         AND sm."movementType"='PURCHASE_PACK_CORRECTION' AND sm."unitCost">0
       ORDER BY sm."createdAt" DESC,sm."id" DESC LIMIT 1),
      (SELECT SUM(pl."netAmount"+COALESCE(pl."exciseTotal",0)) /
              NULLIF(SUM(pl."quantity"*CASE WHEN pl."invoiceUnit"='PACKAGE' THEN pl."stockUnitsPerInvoiceUnit" ELSE 1 END),0)
       FROM "PurchaseOrderLine" pl JOIN "PurchaseOrder" po ON po."id"=pl."orderId"
       WHERE d."sourceType"='PURCHASE_ORDER' AND po."id"=d."id"
         AND po."companyId"=d."companyId" AND po."storeId"=d."storeId" AND pl."productId"=l."productId"
       HAVING BOOL_OR(pl."invoiceUnit"='PACKAGE')
         AND BOOL_AND(pl."quantity">0 AND (pl."invoiceUnit" IS DISTINCT FROM 'PACKAGE' OR COALESCE(pl."stockUnitsPerInvoiceUnit",0)>0))),
      CASE WHEN l."quantity">0 AND l."netAmount">0 AND (l."unit" IS DISTINCT FROM 'PACKAGE' OR l."unitsPerPackage">0)
        THEN l."netAmount"/(l."quantity"*CASE WHEN l."unit"='PACKAGE' THEN l."unitsPerPackage" ELSE 1 END)
      END
    ) END`;

// Read the correction audit once per report; rescanning it per row is slow on large stores.
export const purchaseCostAuditsSql=(companyId,storeId)=>Prisma.sql`purchase_cost_audits AS MATERIALIZED (
      SELECT "id","companyId","storeId","eventType","details","createdAt" FROM "StoreOperatorAudit"
      WHERE "companyId"=${companyId} AND (${storeId}::text IS NULL OR "storeId"=${storeId})
        AND "eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'
    )`;
// Last approved purchase of a product at its base-unit cost. Needs purchaseCostAuditsSql in the same WITH.
// `scope` adds store/date limits on document alias d. Credit notes are not purchases.
// A line without a net amount keeps its own unit cost, so a genuine zero stays zero.
export const latestPurchaseCostSql=({companyId,productId=Prisma.sql`p."id"`,scope=Prisma.empty})=>Prisma.sql`
      SELECT COALESCE(${inventoryPurchaseUnitCostSql(Prisma.sql`purchase_cost_audits`)},
        CASE WHEN l."unit"='PACKAGE' THEN l."unitCost"/NULLIF(l."unitsPerPackage",0) ELSE l."unitCost" END) AS "unitCost",d."documentDate",sup."name" AS "supplierName"
      FROM (
        SELECT l."id" FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
        WHERE d."companyId"=${companyId} AND d."status"='APPROVED' AND l."productId"=${productId}
          AND d."documentType" IS DISTINCT FROM 'CREDIT_NOTE' ${scope}
        ORDER BY d."documentDate" DESC,d."createdAt" DESC,l."id" DESC LIMIT 1
      ) latest JOIN "PurchaseDocumentLine" l ON l."id"=latest."id" JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
      LEFT JOIN "Supplier" sup ON sup."id"=d."supplierId" AND sup."companyId"=d."companyId"`;
