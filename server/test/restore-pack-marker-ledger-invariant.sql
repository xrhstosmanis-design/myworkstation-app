-- Explicit synthetic/approved order IDs only. Execute in a READ ONLY
-- transaction. Scope and generation admission are separate from CI/LAB status.
-- For reopenVersion > 0 reversal reconciliation is required: do not infer PASS.
WITH requested AS (SELECT DISTINCT unnest($3::text[]) AS order_id),
scoped AS (
 SELECT r.order_id, o."id", o."reopenVersion", o."status"
 FROM requested r
 LEFT JOIN "PurchaseOrder" o ON o."id"=r.order_id AND o."companyId"=$1 AND o."storeId"=$2
  AND EXISTS(SELECT 1 FROM "Store" s WHERE s."id"=o."storeId" AND s."companyId"=$1)
),
markers AS (
 SELECT s.*,p."orderId" AS marker_id,p."companyId" AS marker_company,
   CASE WHEN pg_input_is_valid(p."details",'jsonb') THEN p."details"::jsonb END AS audit
 FROM scoped s LEFT JOIN "PurchaseOrderPackCorrection" p ON p."orderId"=s."id"
),
entries AS (
 SELECT m.order_id, a.*
 FROM markers m
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.audit)='array' THEN m.audit ELSE '[]'::jsonb END) j(entry)
 CROSS JOIN LATERAL (
   SELECT j.entry->>'productId' AS product_id,
     CASE WHEN jsonb_typeof(j.entry->'postedQty')='number' THEN (j.entry->>'postedQty')::numeric END AS posted_qty,
     CASE WHEN jsonb_typeof(j.entry->'stockQty')='number' THEN (j.entry->>'stockQty')::numeric END AS stock_qty,
     CASE WHEN jsonb_typeof(j.entry->'delta')='number' THEN (j.entry->>'delta')::numeric END AS delta,
     CASE WHEN jsonb_typeof(j.entry->'pieceCost')='number' THEN (j.entry->>'pieceCost')::numeric END AS piece_cost
 ) a
),
expected AS (
 SELECT order_id, product_id,delta
 FROM entries
 WHERE abs(delta)>0.000001
),
actual AS (
 SELECT s.order_id,m."storeId" AS store_id,m."productId" AS product_id,m."quantity"::numeric AS quantity
 FROM scoped s JOIN "StockMovement" m ON m."sourceId"=s."id" AND m."sourceType"='PURCHASE_ORDER' AND m."movementType"='PURCHASE_PACK_CORRECTION'
),
counts AS (
 SELECT m.order_id,m."id" IS NOT NULL AS order_in_scope,m."reopenVersion" AS reopen_version,m."status" AS order_status,m.marker_id IS NOT NULL AS marker_present,
   (m.marker_company=$1 AND jsonb_typeof(m.audit)='array') IS TRUE AS marker_array_in_scope,
   (SELECT count(*)::int FROM entries e WHERE e.order_id=m.order_id AND
     (e.product_id IS NULL OR e.product_id='' OR e.posted_qty IS NULL OR e.stock_qty IS NULL OR e.delta IS NULL OR e.piece_cost IS NULL OR abs(e.stock_qty-e.posted_qty-e.delta)>0.000001)) AS invalid_entry_count,
   (SELECT count(*)::int FROM (SELECT e.product_id FROM entries e WHERE e.order_id=m.order_id GROUP BY e.product_id HAVING count(*)>1) dup) AS duplicate_product_count,
   (SELECT count(*)::int FROM expected e WHERE e.order_id=m.order_id) AS expected_movements,
   (SELECT count(*)::int FROM actual a WHERE a.order_id=m.order_id) AS actual_movements,
   (SELECT count(*)::int FROM expected e WHERE e.order_id=m.order_id AND (SELECT count(*) FROM actual a WHERE a.order_id=e.order_id AND a.store_id=$2 AND a.product_id=e.product_id AND a.quantity=e.delta)<>1) AS unmatched_expected,
   (SELECT count(*)::int FROM actual a WHERE a.order_id=m.order_id AND (a.store_id IS DISTINCT FROM $2 OR NOT EXISTS(SELECT 1 FROM expected e WHERE e.order_id=a.order_id AND e.product_id=a.product_id AND e.delta=a.quantity))) AS unmatched_actual
 FROM markers m
)
SELECT *,
 CASE WHEN NOT order_in_scope THEN 'BLOCKED_ORDER_SCOPE'
      WHEN reopen_version IS DISTINCT FROM 0 THEN 'BLOCKED_REOPEN_HISTORY'
      WHEN order_status NOT IN ('FINAL','INVOICED') OR order_status IS NULL THEN 'BLOCKED_ORDER_STATUS'
      WHEN NOT marker_present OR NOT marker_array_in_scope OR invalid_entry_count<>0 OR duplicate_product_count<>0 THEN 'BLOCKED_MARKER'
      WHEN expected_movements<>actual_movements OR unmatched_expected<>0 OR unmatched_actual<>0 THEN 'BLOCKED_LEDGER'
      ELSE 'MATCHING_GENERATION_ZERO' END AS preflight
FROM counts ORDER BY order_id;
