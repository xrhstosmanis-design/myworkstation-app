import {Router} from "express";
import {z} from "zod";
import {requireStoreModule} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {buildOperatorAnomalies,resolveAnomalyRange} from "../lib/operator-anomalies.js";

export const OPERATOR_ANOMALIES_MODULE="OPERATOR_ANOMALIES";
const dateRe=/^\d{4}-\d{2}-\d{2}$/;
const querySchema=z.object({
  storeId:z.string().trim().min(1),
  from:z.string().regex(dateRe).optional(),
  to:z.string().regex(dateRe).optional()
});

// Μόνο ανάγνωση. Αριθμητικά πεδία του details διαβάζονται μόνο όταν είναι πράγματι αριθμοί.
export async function readOperatorAnomalyRows(db,{storeId,companyId,from,to}){
  return db.$queryRaw`
    WITH base AS (
      SELECT COALESCE(a."actorId",'name:'||COALESCE(a."actorName",a."details"->>'actorName','')) AS "operatorKey",
        a."actorId",COALESCE(NULLIF(a."actorName",''),a."details"->>'actorName') AS "actorName",a."actionType",a."details",
        CASE WHEN jsonb_typeof(a."details"->'difference')='number' THEN (a."details"->>'difference')::numeric END AS "difference"
      FROM "PosSaleActionAudit" a
      WHERE a."storeId"=${storeId} AND a."companyId"=${companyId}
        AND a."createdAt">=((${from}::date)::timestamp AT TIME ZONE 'Europe/Athens')
        AND a."createdAt"<(((${to}::date)+1)::timestamp AT TIME ZONE 'Europe/Athens')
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

const router=Router();
router.get("/operator-anomalies",requireStoreModule(OPERATOR_ANOMALIES_MODULE),async(req,res,next)=>{
  try{
    res.set("Cache-Control","no-store");
    // Οικονομική/αξιολογική πληροφορία: μόνο ιδιοκτήτης, υπεύθυνος, Super Admin.
    if(req.user?.staffAccess===true||req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Η προβολή είναι διαθέσιμη μόνο σε ιδιοκτήτη, υπεύθυνο ή Super Admin.",code:"ROLE_MODULE_DENIED"});
    const parsed=querySchema.safeParse(req.query);
    if(!parsed.success)return res.status(400).json({error:"Συμπλήρωσε κατάστημα και ημερομηνίες στη μορφή ΕΕΕΕ-ΜΜ-ΗΗ."});
    const range=resolveAnomalyRange(parsed.data);
    if(range.error)return res.status(400).json({error:range.error});
    const {id:storeId,companyId}=req.targetStore;
    const rows=await readOperatorAnomalyRows(prisma,{storeId,companyId,from:range.from,to:range.to});
    res.json({storeId,from:range.from,to:range.to,days:range.days,timeZone:"Europe/Athens",generatedAt:new Date().toISOString(),...buildOperatorAnomalies(rows)});
  }catch(error){next(error)}
});
export default router;
