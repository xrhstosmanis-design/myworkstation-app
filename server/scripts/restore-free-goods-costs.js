// 24/12/2026, owner approval: products first received as free goods got cost 0 (fixed in #4965).
// Only costs proved by a paid purchase are restored, and only while the cost is still 0.
// Runs once, all or nothing. A problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-free-goods-costs-20261224';
const LYKOVRYSI={companyId:'cmx7kprho0010szft3ug10fg1',storeId:'cmx7kprhr0012szftv1dgiblv'};
const RIZAREIO={companyId:'cmvgtyt64000vh7gt7vfad3h5',storeId:'cmvgtyt6d000zh7gtbsp1en3p'};
// costPrice: per piece, without VAT.
export const COSTS=[
  {...LYKOVRYSI,productId:'8589ef02-aee3-4901-a10c-cd772df8f67e',costPrice:0.884,source:'516 19529: 4,42 / 5'},
  {...LYKOVRYSI,productId:'6dc0f58e-9604-49a5-88e0-8aca93a71328',costPrice:0.884,source:'ίδιος προμηθευτής, 503 14571: 4,42 / 5'},
  {...RIZAREIO,productId:'8b2ac9df-9feb-494d-a9a7-8ffbdd18e16b',costPrice:1.34,source:'ΤΔΑ 59072: 4,02 / 3'},
  {...RIZAREIO,productId:'a3500e5c-4f3c-4a16-9a27-f41bcc04e10d',costPrice:1.020833,source:'1Μ00ΤΔΑ- 113766: 12,25 / 12'},
  {...RIZAREIO,productId:'c26ab90b-8bab-4adf-8e74-9ef6e458b811',costPrice:0.578333,source:'ΤΔΑ 146629: 6,94 / 12'}
];

export async function restoreCosts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  const done=await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id" IN (${`${MARKER}:0`},${`${MARKER}:1`}) LIMIT 1`;
  if(done[0])return {done:true,restored:0};
  const applied=[];
  for(const item of COSTS){
    const changed=await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.costPrice},"updatedAt"=NOW()
      WHERE "id"=${item.productId} AND "companyId"=${item.companyId} AND "costPrice"=0`;
    if(changed)applied.push(item);
  }
  for(const [index,scope] of [LYKOVRYSI,RIZAREIO].entries()){
    const products=applied.filter(item=>item.storeId===scope.storeId).map(({productId,costPrice,source})=>({productId,costBefore:0,costAfter:costPrice,source}));
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`${MARKER}:${index}`},${scope.companyId},${scope.storeId},NULL,${MARKER},'PRODUCT_COST_RESTORED',${JSON.stringify({products,reason:'Έγκριση ιδιοκτήτη 24/12/2026: κόστος 0 από γραμμή δώρου.',stockChanged:false})}::jsonb)`;
  }
  return {done:false,restored:applied.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(restoreCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Free goods costs 24/12: already restored.':`Free goods costs 24/12: ${result.restored} restored.`);
  }catch(error){console.error('Free goods costs 24/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
