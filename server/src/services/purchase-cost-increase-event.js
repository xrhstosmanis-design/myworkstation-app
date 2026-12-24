import {randomUUID} from "node:crypto";

export async function recordPurchaseCostIncrease(tx,{companyId,storeId=null,actorId,productId,productName,previousCost,supplierId=null,documentId=null,source}){
  if(previousCost==null)return;
  await tx.$executeRaw`
    INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
    SELECT ${randomUUID()},p."companyId",s."id",${actorId},'PURCHASE_COST_INCREASED',
      jsonb_build_object('productId',p."id",'emailStatus','PENDING','productName',${productName}::text,
        'previousCost',${String(previousCost)}::numeric,'newCost',p."costPrice",
        'supplierId',${supplierId}::text,'supplierName',supplier."name",'documentId',${documentId}::text,'source',${source}::text,
        'description',concat('Αύξηση τιμής αγοράς · ',${productName}::text,' · ',${String(previousCost)}::numeric,' € → ',p."costPrice",' €'))
    FROM "Product" p JOIN "Store" s ON s."companyId"=p."companyId" AND s."active"
    LEFT JOIN "Supplier" supplier ON supplier."companyId"=p."companyId" AND supplier."id"=${supplierId}
    WHERE p."companyId"=${companyId} AND p."id"=${productId} AND (s."id"=${storeId} OR (${storeId}::text IS NULL AND EXISTS (
        SELECT 1 FROM "StoreProduct" sp WHERE sp."storeId"=s."id" AND sp."productId"=p."id" AND sp."active"
      )))
      AND ${String(previousCost)}::numeric>0 AND p."costPrice">${String(previousCost)}::numeric`;
}

export async function recordSupplierPurchaseChanges(tx,{companyId,storeId,actorId,supplierId,documentId}){
  if(!supplierId)return;
  await tx.$executeRaw`
    WITH current_document AS (
      SELECT "id","documentDate","createdAt" FROM "PurchaseDocument"
      WHERE "id"=${documentId} AND "companyId"=${companyId} AND "storeId"=${storeId} AND "supplierId"=${supplierId}
        AND "status"='APPROVED' AND "documentType"='INVOICE' AND "sourceType"='PURCHASE_ORDER'
    ), current_products AS (
      SELECT DISTINCT d."id",d."documentDate",d."createdAt",l."productId"
      FROM current_document d JOIN "PurchaseOrderLine" l ON l."orderId"=d."id"
      WHERE l."productId" IS NOT NULL AND l."quantity">0 AND l."unitCost">0 AND NOT COALESCE(l."gift",false)
    ), comparison_orders AS (
      SELECT p."productId",p."id" AS "orderId",true AS current
      FROM current_products p
      UNION ALL
      SELECT p."productId",previous."id",false
      FROM current_products p
      CROSS JOIN LATERAL (
        SELECT d."id" FROM "PurchaseDocument" d
        JOIN "PurchaseOrder" o ON o."id"=d."id" AND o."companyId"=d."companyId" AND o."storeId"=d."storeId"
        WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."supplierId"=${supplierId}
          AND (d."documentDate",d."createdAt",d."id")<(p."documentDate",p."createdAt",p."id")
          AND d."status"='APPROVED' AND d."documentType"='INVOICE'
          AND d."sourceType"='PURCHASE_ORDER' AND o."status" IN ('FINAL','INVOICED')
          AND EXISTS (
            SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id" AND l."productId"=p."productId"
              AND l."quantity">0 AND l."unitCost">0 AND NOT COALESCE(l."gift",false)
          )
        ORDER BY d."documentDate" DESC,d."createdAt" DESC,d."id" DESC LIMIT 1
      ) previous
    ), paid_lines AS (
      SELECT c."productId",c.current,l."quantity"*l."unitCost" AS gross_list_cost,
        (1-l."discount1"/100)*(1-l."discount2"/100)*(1-l."discount3"/100) AS discount_factor,
        l."netAmount"+COALESCE(l."exciseTotal",0) AS final_net,
        l."netAmount">0 OR (l."netAmount"=0 AND 100 IN (l."discount1",l."discount2",l."discount3")) AS has_billed_amount,
        l."quantity"*CASE
          WHEN UPPER(TRIM(l."invoiceUnit"))='PACKAGE' AND l."stockUnitsPerInvoiceUnit">=1
            AND l."stockUnitsPerInvoiceUnit"=TRUNC(l."stockUnitsPerInvoiceUnit") THEN l."stockUnitsPerInvoiceUnit"
          WHEN UPPER(TRIM(l."invoiceUnit")) IN ('PIECE','ΤΜΧ','TEM','TMX','PCS')
            AND COALESCE(l."stockUnitsPerInvoiceUnit",1)=1 THEN 1
        END AS base_quantity
      FROM comparison_orders c JOIN "PurchaseOrderLine" l
        ON l."orderId"=c."orderId" AND l."productId"=c."productId"
      WHERE l."quantity">0 AND l."unitCost">0 AND NOT COALESCE(l."gift",false)
    ), rates AS (
      SELECT "productId",current,
        CASE WHEN BOOL_AND(discount_factor IS NOT NULL)
          THEN ROUND(100*(1-SUM(gross_list_cost*discount_factor)/SUM(gross_list_cost)),4) END AS discount,
        CASE WHEN BOOL_AND(COALESCE(has_billed_amount AND final_net>=0 AND base_quantity>0,false))
          THEN ROUND(SUM(final_net)/NULLIF(SUM(base_quantity),0),6) END AS unit_net
      FROM paid_lines GROUP BY "productId",current
    )
    INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
    SELECT gen_random_uuid()::text,${companyId},${storeId},${actorId},event.kind,
      jsonb_build_object('productId',p."id",'emailStatus',event.email_status,'productName',p."name",'supplierId',s."id",'supplierName',s."name",
        'documentId',${documentId}::text,'previousDiscount',old.discount,'newDiscount',latest.discount,
        'source','PURCHASE_ORDER','costBasis','INVOICE_FINAL_UNIT_NET','previousCost',old.unit_net,'newCost',latest.unit_net,
        'description',event.description)
    FROM rates latest JOIN rates old ON old."productId"=latest."productId" AND NOT old.current
    JOIN "Product" p ON p."id"=latest."productId" AND p."companyId"=${companyId}
    JOIN "Supplier" s ON s."id"=${supplierId} AND s."companyId"=${companyId}
    CROSS JOIN LATERAL (VALUES
      ('SUPPLIER_DISCOUNT_REDUCED','NOT_APPLICABLE',latest.discount<old.discount,
        concat('Μείωση έκπτωσης προμηθευτή · ',p."name",' · ',old.discount,'% → ',latest.discount,'%')),
      ('PURCHASE_COST_INCREASED','PENDING',latest.unit_net>old.unit_net AND NOT (old.unit_net<0.03 AND old.unit_net<0.04*latest.unit_net),
        concat('Αύξηση τελικής τιμής αγοράς · ',p."name",' · ',old.unit_net,' € → ',latest.unit_net,' € ανά μονάδα χωρίς ΦΠΑ'))
    ) event(kind,email_status,occurred,description)
    WHERE latest.current AND event.occurred
      AND NOT EXISTS (
        SELECT 1 FROM "StoreOperatorAudit" a
        WHERE a."companyId"=${companyId} AND a."storeId"=${storeId} AND a."eventType"=event.kind
          AND a."details"->>'documentId'=${documentId} AND a."details"->>'productId'=p."id"
          AND a."details"->>'supplierId'=s."id" AND a."details"->>'costBasis'='INVOICE_FINAL_UNIT_NET'
          AND CASE WHEN event.kind='PURCHASE_COST_INCREASED'
            THEN a."details"->'newCost'=to_jsonb(latest.unit_net)
            ELSE a."details"->'newDiscount'=to_jsonb(latest.discount) END
      )`;
}
