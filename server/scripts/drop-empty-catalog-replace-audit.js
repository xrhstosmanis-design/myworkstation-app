// 18/12/2026: the first catalogue-replace preview created the unreviewed
// relation "PlatformStoreCatalogReplaceAudit", which makes the lifecycle
// relation check refuse every deploy. Audits now go to the reviewed internal
// "PlatformStoreCatalogTransferAudit". Drop the old relation only while it is
// empty (no replace commit ever ran); a non-empty table is left untouched.
import {PrismaClient} from '@prisma/client';

const prisma=new PrismaClient();
try{
  const [row]=await prisma.$queryRawUnsafe(`SELECT to_regclass('"PlatformStoreCatalogReplaceAudit"')::text AS name`);
  if(row?.name){
    const [count]=await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "PlatformStoreCatalogReplaceAudit"`);
    if(count.n===0){
      await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "PlatformStoreCatalogReplaceAudit"`);
      console.log('Dropped empty PlatformStoreCatalogReplaceAudit.');
    }else console.error(`PlatformStoreCatalogReplaceAudit holds ${count.n} rows; left untouched.`);
  }
}finally{
  await prisma.$disconnect();
}
