-- Read-only preflight, exact run-approved company/store/order IDs only.
-- Run on proven existing isolated LAB; independently confirm expected counts.
-- Missing balance count covers explicit package factors; not a substitute for full ledger reconciliation.
WITH requested AS (SELECT DISTINCT unnest($3::text[]) AS order_id),
scoped AS (
 SELECT r.order_id, o."id", o."status", o."awaitingInvoice"
 FROM requested r
 LEFT JOIN "PurchaseOrder" o ON o."id"=r.order_id AND o."companyId"=$1 AND o."storeId"=$2
  AND EXISTS(SELECT 1 FROM "Store" s WHERE s."id"=o."storeId" AND s."companyId"=$1)
)
SELECT s.order_id, s."id" IS NOT NULL AS order_in_scope,
 (SELECT count(*)::int FROM "PurchaseOrderPosting" p WHERE p."orderId"=s."id" AND p."companyId" IS DISTINCT FROM $1) AS foreign_posting_count,
 (SELECT count(*)::int FROM "PurchaseOrderPackCorrection" c WHERE c."orderId"=s."id" AND c."companyId" IS DISTINCT FROM $1) AS foreign_correction_marker_count,
 (SELECT count(DISTINCT l."productId")::int FROM "PurchaseOrderLine" l
   JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=$1
   WHERE l."orderId"=s."id" AND s.status='FINAL' AND s."awaitingInvoice"=FALSE
     AND l."invoiceUnit"='PACKAGE' AND l."stockUnitsPerInvoiceUnit">1
     AND NOT EXISTS(SELECT 1 FROM "StoreProduct" sp WHERE sp."storeId"=$2 AND sp."productId"=l."productId" AND sp."currentStock" IS NOT NULL)
 ) AS missing_explicit_pack_balance_count
FROM scoped s ORDER BY s.order_id;
