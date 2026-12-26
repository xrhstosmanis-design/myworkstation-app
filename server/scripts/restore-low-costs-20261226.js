// 26/12/2026, owner approval: five cards kept a cost far below the purchase price (free goods billed 0,01 €, an offer
// line, or an old wrong entry). Each is corrected only while it still has exactly the reviewed wrong cost.
// Runs once. A problem is logged and never stops the start. Stock, prices and invoices are not touched.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {restoreDiadoxouCosts} from './restore-diadoxou-costs-20261226.js';

export const MARKER='owner-low-costs-20261226';
const DRAKOU={companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s'};
const RIZAREIO={companyId:'cmvgtyt64000vh7gt7vfad3h5',storeId:'cmvgtyt6d000zh7gtbsp1en3p'};
const ACHARNON={companyId:'cmw0pwyvl000sokg2fnbt5xnk',storeId:'cmw0pwyvo000uokg2jrjm1p0c'};
export const SCOPES=[DRAKOU,RIZAREIO,ACHARNON];
// Costs are per piece, without VAT.
export const COSTS=[
  {...DRAKOU,productId:'6e08bc37-844c-4784-a62f-645a4d0f1093',before:0.0025,cost:0.884,source:'ΠΗΓΑΣΟΣ 024 15497 (21/12/2026): 4,42 / 5'},
  {...DRAKOU,productId:'53393f8b-77a3-47b9-8f9d-d7620a0aaa9e',before:0.01,cost:0.04558,source:'ΛΕΥΚΑΔΙΤΗΣ ΤΔΠΤΛ 165224 (28/11/2026), Διαδόχου: 22,79 / 500'},
  {...RIZAREIO,productId:'5fb8df8a-033f-4645-9750-25ab884279fc',before:0.01,cost:0.52,source:'CAPTAIN ΤΡΟΦΟΔΟΣΙΕΣ 1Μ0ΤΔΑ 14085 (16/12/2026), Λυκόβρυση: 12,48 / 24'},
  {...ACHARNON,productId:'3eb4b707-6fac-48df-ae99-6df17ba223e4',before:0.204833,cost:2.46,source:'ίδιο barcode, κάρτες Διαδόχου και Δράκου'},
  {...ACHARNON,productId:'24606bd8-82c0-4473-81eb-6be87028ad4c',before:0.1229,cost:0.578813,source:'ίδιο barcode, κάρτα Ριζαρείου'}
];

export async function restoreLowCosts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${`${MARKER}:0`} LIMIT 1`)[0])return {done:true,restored:0};
  const applied=[];
  for(const item of COSTS){
    const changed=await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.cost},"updatedAt"=NOW()
      WHERE "id"=${item.productId} AND "companyId"=${item.companyId} AND ROUND("costPrice"::numeric,6)=${item.before}::numeric`;
    if(changed===1)applied.push(item);
  }
  for(const [index,scope] of SCOPES.entries()){
    const products=applied.filter(item=>item.storeId===scope.storeId).map(({productId,before,cost,source})=>({productId,costBefore:before,costAfter:cost,source}));
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`${MARKER}:${index}`},${scope.companyId},${scope.storeId},NULL,${MARKER},'PRODUCT_COST_RESTORED',${JSON.stringify({products,reason:'Έγκριση ιδιοκτήτη 26/12/2026: κόστος πολύ κάτω από την τιμή αγοράς.',stockChanged:false})}::jsonb)`;
  }
  return {done:false,restored:applied.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(restoreLowCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Low costs 26/12: already restored.':`Low costs 26/12: ${result.restored} restored.`);
  }catch(error){console.error('Low costs 26/12 skipped:',error?.message||error)}
  // Separate transaction: one failing never stops the other.
  try{
    const result=await prisma.$transaction(restoreDiadoxouCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Diadoxou costs 26/12: already restored.':`Diadoxou costs 26/12: ${result.restored} restored, ${result.dated} invoice dates.`);
  }catch(error){console.error('Diadoxou costs 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
