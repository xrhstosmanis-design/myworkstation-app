// 21/12/2026: PACK-REPAIR-01 created the relation "PurchasePackRepair" at
// runtime. The lifecycle relation check refuses every deploy for an unreviewed
// relation (same class as PlatformStoreCatalogReplaceAudit, 18/12). Repair
// markers now live in the reviewed "StoreOperatorAudit" (eventType
// PURCHASE_PACK_REPAIR, details.lineId). This step copies every existing row,
// verifies that each lineId has exactly one audit marker, and only then drops
// the old relation, in one transaction. Re-running is a no-op.
import {randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const PACK_REPAIR_EVENT='PURCHASE_PACK_REPAIR';

export async function migratePurchasePackRepairMarkers(db,{log=console.log}={}){
  const [row]=await db.$queryRawUnsafe(`SELECT to_regclass('"PurchasePackRepair"')::text AS name`);
  if(!row?.name)return {migrated:0,dropped:false};
  return db.$transaction(async tx=>{
    await tx.$executeRawUnsafe(`LOCK TABLE "PurchasePackRepair" IN EXCLUSIVE MODE`);
    const rows=await tx.$queryRawUnsafe(`SELECT r.* FROM "PurchasePackRepair" r WHERE NOT EXISTS (SELECT 1 FROM "StoreOperatorAudit" a WHERE a."companyId"=r."companyId" AND a."storeId"=r."storeId" AND a."eventType"=$1 AND a."details"->>'lineId'=r."lineId")`,PACK_REPAIR_EVENT);
    for(const r of rows){
      const details={lineId:r.lineId,orderId:r.orderId,productId:r.productId,oldFactor:Number(r.oldFactor),newFactor:Number(r.newFactor),stockDelta:Number(r.stockDelta),
        pieceCost:Number(r.pieceCost),costUpdated:r.costUpdated,companyMappingUpdated:r.companyMappingUpdated,centralLearned:r.centralLearned,migratedFrom:'PurchasePackRepair'};
      await tx.$executeRawUnsafe(`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details","createdAt") VALUES ($1,$2,$3,NULL,$4,$5,$6::jsonb,$7)`,
        randomUUID(),r.companyId,r.storeId,r.actorId||'platform',PACK_REPAIR_EVENT,JSON.stringify(details),r.createdAt);
    }
    const [check]=await tx.$queryRawUnsafe(`SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE m.n=1)::int AS ok FROM "PurchasePackRepair" r CROSS JOIN LATERAL (SELECT COUNT(*)::int AS n FROM "StoreOperatorAudit" a WHERE a."companyId"=r."companyId" AND a."storeId"=r."storeId" AND a."eventType"=$1 AND a."details"->>'lineId'=r."lineId") m`,PACK_REPAIR_EVENT);
    if(check.total!==check.ok)throw new Error(`PurchasePackRepair marker migration incomplete (${check.ok}/${check.total}); relation kept.`);
    await tx.$executeRawUnsafe(`DROP TABLE "PurchasePackRepair"`);
    log(`PurchasePackRepair: ${rows.length} markers copied to StoreOperatorAudit (${check.total} verified); relation dropped.`);
    return {migrated:rows.length,verified:check.total,dropped:true};
  },{timeout:60000});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {PrismaClient}=await import('@prisma/client');
  const prisma=new PrismaClient();
  try{await migratePurchasePackRepairMarkers(prisma)}finally{await prisma.$disconnect()}
}
