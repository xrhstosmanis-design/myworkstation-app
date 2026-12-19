// 19/12/2026: the first catalogue replace (Δράκου ← Διαδόχου) also wrote
// StoreProduct."vatDepartmentIdOverride" equal to each product department.
// The POS prefers that override, so a later BackOffice department fix (e.g.
// MYBLU PODS → ΕΙΔΗ 24) did not reach the POS. For every CATALOG_REPLACE
// audit not yet processed, clear the overrides of that destination store
// once, then mark the audit so later, deliberate overrides are never touched.
import {PrismaClient} from '@prisma/client';

const prisma=new PrismaClient();
try{
  const [table]=await prisma.$queryRawUnsafe(`SELECT to_regclass('"PlatformStoreCatalogTransferAudit"')::text AS name`);
  if(table?.name){
    const audits=await prisma.$queryRawUnsafe(`SELECT "id","companyId","destinationStoreId" FROM "PlatformStoreCatalogTransferAudit"
      WHERE "productIdsJson"->>'kind'='CATALOG_REPLACE' AND COALESCE("productIdsJson"->>'storeVatOverridesCleared','')='' ORDER BY "createdAt"`);
    for(const audit of audits){
      const cleared=await prisma.$transaction(async tx=>{
        const count=await tx.$executeRawUnsafe(`UPDATE "StoreProduct" sp SET "vatDepartmentIdOverride"=NULL,"updatedAt"=CURRENT_TIMESTAMP
          FROM "Product" p WHERE p."id"=sp."productId" AND p."companyId"=$1 AND sp."storeId"=$2 AND sp."vatDepartmentIdOverride" IS NOT NULL`,
          audit.companyId,audit.destinationStoreId);
        await tx.$executeRawUnsafe(`UPDATE "PlatformStoreCatalogTransferAudit"
          SET "productIdsJson"=jsonb_set("productIdsJson",'{storeVatOverridesCleared}',to_jsonb($2::text)) WHERE "id"=$1`,
          audit.id,`${new Date().toISOString()} rows=${count}`);
        return count;
      });
      console.log(`Catalogue replace ${audit.id}: cleared ${cleared} store VAT overrides.`);
    }
  }
}finally{
  await prisma.$disconnect();
}
