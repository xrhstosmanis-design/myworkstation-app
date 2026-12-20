// 20/12/2026, owner instruction: ΔΡΑΚΟΥ does not sell tickets or scratch
// cards. The catalogue replace (Δράκου ← Διαδόχου, 19/12) copied 10 items
// into the new departments 62 (8.ΕΙΣΙΤΗΡΙΑ) and 63 (ΣΚΡΑΤΣ ΞΥΣΤΟ). Deactivate
// exactly those items once (product + store link; nothing is deleted, they
// can be re-activated from BackOffice) and mark the replace audit so a later
// re-activation is never undone. The VAT departments themselves stay.
import {PrismaClient} from '@prisma/client';

const SKUS=['KM413','KM414','238','KM14543','5056784903858','KM5254','KM5255','KM5256','KM5257','5056784903829'];
const prisma=new PrismaClient();
try{
  const [table]=await prisma.$queryRawUnsafe(`SELECT to_regclass('"PlatformStoreCatalogTransferAudit"')::text AS name`);
  const audits=table?.name?await prisma.$queryRawUnsafe(`SELECT a."id",a."companyId",a."destinationStoreId" FROM "PlatformStoreCatalogTransferAudit" a
    JOIN "Store" s ON s."id"=a."destinationStoreId" AND s."companyId"=a."companyId" AND s."name"='ΔΡΑΚΟΥ'
    WHERE a."productIdsJson"->>'kind'='CATALOG_REPLACE' AND COALESCE(a."productIdsJson"->>'ticketsScratchDeactivated','')=''
    ORDER BY a."createdAt" DESC LIMIT 1`):[];
  for(const audit of audits){
    const count=await prisma.$transaction(async tx=>{
      const rows=await tx.$queryRawUnsafe(`SELECT p."id" FROM "Product" p JOIN "ManagementVatDepartment" d ON d."id"=p."vatDepartmentId" AND d."companyId"=p."companyId"
        WHERE p."companyId"=$1 AND p."sku"=ANY($2::text[]) AND BTRIM(COALESCE(d."legacyVatCode",'')) IN ('62','63')`,audit.companyId,SKUS);
      const ids=rows.map(row=>row.id);
      if(ids.length){
        await tx.$executeRawUnsafe(`UPDATE "Product" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=$1 AND "id"=ANY($2::text[])`,audit.companyId,ids);
        await tx.$executeRawUnsafe(`UPDATE "StoreProduct" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "storeId"=$1 AND "productId"=ANY($2::text[])`,audit.destinationStoreId,ids);
      }
      await tx.$executeRawUnsafe(`UPDATE "PlatformStoreCatalogTransferAudit" SET "productIdsJson"=jsonb_set("productIdsJson",'{ticketsScratchDeactivated}',to_jsonb($2::text)) WHERE "id"=$1`,
        audit.id,`${new Date().toISOString()} products=${ids.length}`);
      return ids.length;
    });
    console.log(`ΔΡΑΚΟΥ: deactivated ${count} ticket/scratch items.`);
  }
}finally{
  await prisma.$disconnect();
}
