// 23/12/2026: ο δέκτης efood LAB (#4936) δημιούργησε την ώρα που έτρεχε τους μη δηλωμένους πίνακες
// "EfoodLabOrder" και "EfoodWebhookAttempt", και ο έλεγχος lifecycle σταμάτησε κάθε deploy
// («Unreviewed database relation»). Ο δέκτης δεν τους δημιουργεί πια. Σβήνονται μόνο όσο είναι άδειοι
// (ίδιο μοτίβο με drop-empty-catalog-replace-audit.js)· πίνακας με γραμμές μένει ανέγγιχτος.
import {PrismaClient} from '@prisma/client';

const prisma=new PrismaClient();
try{
  await prisma.$executeRawUnsafe(`SET lock_timeout='5s'`);
  for(const table of ['EfoodWebhookAttempt','EfoodLabOrder']){
    const [row]=await prisma.$queryRawUnsafe(`SELECT to_regclass('"${table}"')::text AS name`);
    if(!row?.name)continue;
    const [count]=await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${table}"`);
    if(count.n===0){
      await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "${table}"`);
      console.log(`Dropped empty ${table}.`);
    }else console.error(`${table} holds ${count.n} rows; left untouched.`);
  }
}finally{
  await prisma.$disconnect();
}
