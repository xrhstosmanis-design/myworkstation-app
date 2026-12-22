import {prisma} from "./prisma.js";
import {replaceTriggerIfChanged} from "./hot-table-schema.js";
import {ONLINE_ACTOR_FUNCTION_SQL} from "./online-actor-function.js";

async function repairOnlineTransactionActors(){
  const tables=await prisma.$queryRawUnsafe(`
    SELECT CAST(to_regclass('"StoreTransaction"') AS TEXT) AS st,
           CAST(to_regclass('"StoreOperatorAudit"') AS TEXT) AS audit,
           CAST(to_regclass('"OnlineOrder"') AS TEXT) AS orders
  `);
  if(!tables?.[0]?.st||!tables?.[0]?.audit||!tables?.[0]?.orders)return;

  await prisma.$executeRawUnsafe(`
    UPDATE "StoreTransaction" t
    SET "actorId"=a."actorId",
        "actorName"=COALESCE(NULLIF(a."details"->>'actorName',''),t."actorName")
    FROM "OnlineOrder" o
    JOIN LATERAL (
      SELECT sa."actorId",sa."details"
      FROM "StoreOperatorAudit" sa
      WHERE sa."companyId"=o."companyId"
        AND sa."storeId"=o."storeId"
        AND sa."eventType"='ONLINE_SALE_COMPLETED'
        AND (
          sa."details"->>'onlineOrderId'=o."id"
          OR sa."details"->>'orderNumber'=o."orderNumber"
        )
      ORDER BY sa."createdAt" DESC
      LIMIT 1
    ) a ON TRUE
    WHERE t."companyId"=o."companyId"
      AND t."storeId"=o."storeId"
      AND t."description" ILIKE ('%' || o."orderNumber" || '%')
      AND a."actorId" IS NOT NULL
      AND t."actorId" IS DISTINCT FROM a."actorId"
  `);

  await prisma.$executeRawUnsafe(ONLINE_ACTOR_FUNCTION_SQL);
  await replaceTriggerIfChanged(prisma,`DROP TRIGGER IF EXISTS mws_preserve_online_transaction_actor_trg ON "StoreTransaction"`,`
    CREATE TRIGGER mws_preserve_online_transaction_actor_trg
    BEFORE UPDATE ON "StoreTransaction"
    FOR EACH ROW EXECUTE FUNCTION mws_preserve_online_transaction_actor()
  `);
}

try{
  await repairOnlineTransactionActors();
  console.log("Online transaction actor repair completed.");
}catch(error){
  console.warn("Online transaction actor repair skipped:",error?.message||error);
}finally{
  await prisma.$disconnect();
}
