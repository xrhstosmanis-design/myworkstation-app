import {Prisma} from "@prisma/client";

// Κοινή ανάγνωση για τη σελίδα BackOffice και την ημερήσια αναφορά email.
// Πάντα με storeId ΚΑΙ companyId (tenant isolation), μόνο SELECT.
// Μόνο ανάγνωση. Αριθμητικά πεδία του details διαβάζονται μόνο όταν είναι πράγματι αριθμοί.
function readRows(db,{storeId,companyId,window}){
  return db.$queryRaw`
    WITH base AS (
      SELECT COALESCE(a."actorId",'name:'||COALESCE(a."actorName",a."details"->>'actorName','')) AS "operatorKey",
        a."actorId",COALESCE(NULLIF(a."actorName",''),a."details"->>'actorName') AS "actorName",a."actionType",a."details",
        CASE WHEN jsonb_typeof(a."details"->'difference')='number' THEN (a."details"->>'difference')::numeric END AS "difference"
      FROM "PosSaleActionAudit" a
      WHERE a."storeId"=${storeId} AND a."companyId"=${companyId}
        AND ${window}
        AND a."actionType" IN ('CART_ITEM_ADD','CART_ITEM_REMOVE','CART_QTY_CHANGE','CART_CANCEL','PRICE_CHANGE','RETURN_ITEMS','RETURN','SCANNED_CASH_RETURN','AUDIENCE_DISCOUNT_SELECTED')
    )
    SELECT "operatorKey",MAX("actorId") AS "operatorId",MAX("actorName") AS "operatorName",
      COUNT(*) FILTER (WHERE "actionType"='CART_ITEM_ADD')::int AS "items",
      COUNT(*) FILTER (WHERE "actionType"='CART_ITEM_REMOVE' OR ("actionType"='CART_QTY_CHANGE' AND "difference"<0))::int AS "removalsCount",
      COALESCE(SUM(-"difference") FILTER (WHERE "actionType" IN ('CART_ITEM_REMOVE','CART_QTY_CHANGE') AND "difference"<0),0)::float8 AS "removalsValue",
      COUNT(*) FILTER (WHERE "actionType"='CART_CANCEL')::int AS "cancelsCount",
      COALESCE(SUM(CASE WHEN jsonb_typeof("details"->'total')='number' THEN ABS(("details"->>'total')::numeric) END) FILTER (WHERE "actionType"='CART_CANCEL'),0)::float8 AS "cancelsValue",
      COUNT(*) FILTER (WHERE "actionType"='PRICE_CHANGE' AND "difference"<0)::int AS "priceDownsCount",
      COALESCE(SUM(-"difference") FILTER (WHERE "actionType"='PRICE_CHANGE' AND "difference"<0),0)::float8 AS "priceDownsValue",
      COUNT(*) FILTER (WHERE "actionType" IN ('RETURN_ITEMS','RETURN','SCANNED_CASH_RETURN'))::int AS "returnsCount",
      COALESCE(SUM(CASE
        WHEN "actionType"='RETURN_ITEMS' AND jsonb_typeof("details"->'refund')='number' THEN ABS(("details"->>'refund')::numeric)
        WHEN "actionType"='SCANNED_CASH_RETURN' AND jsonb_typeof("details"->'total')='number' THEN ABS(("details"->>'total')::numeric)
        WHEN "actionType"='RETURN' AND jsonb_typeof("details"->'items')='array' THEN (SELECT COALESCE(SUM(ABS((i->>'lineTotal')::numeric)),0) FROM jsonb_array_elements("details"->'items') i WHERE jsonb_typeof(i->'lineTotal')='number')
      END) FILTER (WHERE "actionType" IN ('RETURN_ITEMS','RETURN','SCANNED_CASH_RETURN')),0)::float8 AS "returnsValue",
      COUNT(*) FILTER (WHERE "actionType"='AUDIENCE_DISCOUNT_SELECTED')::int AS "discounts"
    FROM base GROUP BY "operatorKey"`;
}

// Ημερολογιακές ημέρες Ελλάδας (00:00–24:00), όπως η σελίδα BackOffice.
export function readOperatorAnomalyRows(db,{storeId,companyId,from,to}){
  return readRows(db,{storeId,companyId,window:Prisma.sql`a."storeId"=${storeId} AND a."createdAt">=((${from}::date)::timestamp AT TIME ZONE 'Europe/Athens') AND a."createdAt"<(((${to}::date)+1)::timestamp AT TIME ZONE 'Europe/Athens')`});
}
// Ακριβές διάστημα αναφοράς (επιχειρησιακή ημέρα του καταστήματος), τέλος αποκλειστικό.
export function readOperatorAnomalyRowsBetween(db,{storeId,companyId,fromAt,toAt}){
  return readRows(db,{storeId,companyId,window:Prisma.sql`a."storeId"=${storeId} AND a."createdAt">=${new Date(fromAt)} AND a."createdAt"<${new Date(toAt)}`});
}
