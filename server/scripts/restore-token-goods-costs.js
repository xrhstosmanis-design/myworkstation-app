// 24/12/2026, owner approval: free goods billed a token amount (0,01 €) had replaced the cost.
// Only costs proved by a purchase price are restored, and only while the cost is still below 3 cents.
// Runs once, all or nothing. A problem is logged and never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-token-goods-costs-20261224';
export const SCOPES=[
  {companyId:'cmx7kprho0010szft3ug10fg1',storeId:'cmx7kprhr0012szftv1dgiblv'},
  {companyId:'cmvgtyt64000vh7gt7vfad3h5',storeId:'cmvgtyt6d000zh7gtbsp1en3p'},
  {companyId:'cmw0pwyvl000sokg2fnbt5xnk',storeId:'cmw0pwyvo000uokg2jrjm1p0c'},
  {companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s'}
];
const [LYKOVRYSI,RIZAREIO,ACHARNON,DRAKOU]=SCOPES;
// costPrice: per piece, without VAT.
export const COSTS=[
  {...LYKOVRYSI,productId:'392466e1-3c7f-4c5d-8af3-6b8175ff9a36',costPrice:0.39,source:'τιμή τιμολογίου ΤΔΑ 169028· πληρωμένο ΤΔΑ 142861: 9,36 / 24'},
  {...RIZAREIO,productId:'b74f1aad-b612-452e-9132-4fd3804e4b71',costPrice:1.5525,source:'502 6898: 6,21 / 4'},
  {...RIZAREIO,productId:'063906b0-4d07-409b-9ad0-d042d9f20cd9',costPrice:1.553333,source:'502 6898: 4,66 / 3'},
  {...RIZAREIO,productId:'c072b38e-e407-4c82-a41d-932176be6bcb',costPrice:0.49,source:'ΤΔΑ 87796: 7,35 / 15'},
  {...RIZAREIO,productId:'89f7d446-2b52-45a1-8771-803573607fb4',costPrice:1.34,source:'ΤΔΑ 142708: 4,02 / 3'},
  {...RIZAREIO,productId:'1282a475-2277-4ca1-aca6-791b1893f64a',costPrice:0.883333,source:'503 13656: 2,65 / 3'},
  {...ACHARNON,productId:'d3c645de-be96-4e83-823a-3664ff043b65',costPrice:0.88375,source:'002 19784: 7,07 / 8'},
  {...DRAKOU,productId:'6e08bc37-844c-4784-a62f-645a4d0f1093',costPrice:0.884,source:'024 15497: 4,42 / 5'},
  {...DRAKOU,productId:'4bcf4fc6-48ad-449e-91b2-53e825d3684c',costPrice:0.884,source:'024 15497: 4,42 / 5'}
];

export async function restoreCosts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  const done=await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${`${MARKER}:0`} LIMIT 1`;
  if(done[0])return {done:true,restored:0};
  const applied=[];
  for(const item of COSTS){
    const [before]=await tx.$queryRaw`SELECT "costPrice" FROM "Product" WHERE "id"=${item.productId} AND "companyId"=${item.companyId} AND "costPrice"<0.03 FOR UPDATE`;
    if(!before)continue;
    await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.costPrice},"updatedAt"=NOW() WHERE "id"=${item.productId} AND "companyId"=${item.companyId}`;
    applied.push({...item,costBefore:Number(before.costPrice)});
  }
  for(const [index,scope] of SCOPES.entries()){
    const products=applied.filter(item=>item.storeId===scope.storeId).map(({productId,costBefore,costPrice,source})=>({productId,costBefore,costAfter:costPrice,source}));
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`${MARKER}:${index}`},${scope.companyId},${scope.storeId},NULL,${MARKER},'PRODUCT_COST_RESTORED',${JSON.stringify({products,reason:'Έγκριση ιδιοκτήτη 24/12/2026: κόστος από δώρο με συμβολική αξία.',stockChanged:false})}::jsonb)`;
  }
  return {done:false,restored:applied.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(restoreCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Token goods costs 24/12: already restored.':`Token goods costs 24/12: ${result.restored} restored.`);
  }catch(error){console.error('Token goods costs 24/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
