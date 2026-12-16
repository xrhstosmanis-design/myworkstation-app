-- Read-only preflight for approved, explicit company/store/order identities.
-- The caller independently expects the order/posting counts. A missing order is not a PASS.
WITH requested AS (SELECT DISTINCT unnest($3::text[]) AS order_id),
scoped AS (
 SELECT r.order_id, o."id"
 FROM requested r
 LEFT JOIN "PurchaseOrder" o ON o."id"=r.order_id AND o."companyId"=$1 AND o."storeId"=$2
  AND EXISTS(SELECT 1 FROM "Store" s WHERE s."id"=o."storeId" AND s."companyId"=$1)
)
SELECT s.order_id,s."id" IS NOT NULL AS order_in_scope,
 (SELECT count(*)::int FROM "PurchaseOrderPosting" p WHERE p."orderId"=s."id") AS posting_count,
 (SELECT count(*)::int FROM "PurchaseOrderPosting" p WHERE p."orderId"=s."id" AND (
    p."companyId" IS DISTINCT FROM $1 OR NOT EXISTS(
      SELECT 1 FROM "PurchaseDocument" d WHERE d."id"=p."purchaseDocumentId" AND d."companyId"=$1 AND d."storeId"=$2
        AND (d."purchaseOrderId"=s."id" OR (d."purchaseOrderId" IS NULL AND d."id"=s."id"))
    )
 )) AS invalid_backing_count
FROM scoped s ORDER BY s.order_id;
