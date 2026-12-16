-- BACKUP-01-20261215-2000 · 02/04 → 05/09.
-- READ ONLY. Execute solely after existing approved LAB identity/build/route/provider gate.
-- Bind $1 company ID, $2 store ID and $3 approved existing order IDs (nonempty text[]).
-- Independent expected line counts/IDs must be supplied by 05/09; these counts do not prove complete restored history.
WITH requested AS (
  SELECT DISTINCT order_id FROM unnest($3::text[]) u(order_id)
), scoped AS (
  SELECT r.order_id, o."id" AS scoped_id
  FROM requested r
  LEFT JOIN "PurchaseOrder" o
    ON o."id" = r.order_id AND o."companyId" = $1 AND o."storeId" = $2
)
SELECT s.order_id,
       s.scoped_id IS NOT NULL AS order_in_scope,
       count(l."id")::int AS line_count,
       count(l."id") FILTER (WHERE l."productId" IS NOT NULL)::int AS mapped_count,
       count(l."id") FILTER (WHERE l."productId" IS NOT NULL AND p."id" IS NULL)::int AS invalid_mapping_count
FROM scoped s
LEFT JOIN "PurchaseOrderLine" l ON l."orderId" = s.scoped_id
LEFT JOIN "Product" p ON p."id" = l."productId" AND p."companyId" = $1
GROUP BY s.order_id, s.scoped_id
ORDER BY s.order_id;
-- HOLD if order_in_scope=false, invalid_mapping_count>0 or expected independent count mismatch.
-- Never use zero invalid mappings as proof of full history if lines or orders are missing.
