// 26/12/2026, owner order («σε όλες τις κάρτες πρέπει να μπει αυτόματα η παροχή», approval «Ξεκίνα»):
// every product of the category ΚΑΡΤΕΣ brings one ΠΑΡΟΧΗ 0,50 € at the till, in Διαδόχου / Δράκου / Ψυχικό.
// Runs once per store. If the owner later changes or removes the rule, a restart never puts it back.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {saveCategoryCompanion} from '../src/lib/category-companion.js';

export const MARKER='owner-card-service-fee-20261226';
export const STORES=[
  {companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0',categoryId:'d4c679ee-fab8-4e7e-a188-d9f4068fb64d',relatedProductId:'b28b4298-f404-4806-bc48-e66843f42084'},
  {companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s',categoryId:'9c17f6aa-4523-445a-acd0-60313f70e019',relatedProductId:'4af20534-f461-41b9-b041-3a5ea636a847'},
  {companyId:'cmwxd35ec000oq8frt6gckxi4',storeId:'cmwxd35fi000qq8frsb1jl3cq',categoryId:'c527b5d8-0dc8-40b5-8ab7-ed5e9d86debb',relatedProductId:'7c949917-e637-49d8-98ee-9630058676d5'}
];

export async function enableCardServiceFee(db,stores=STORES){
  const total={stores:0,products:0};
  for(const {companyId,...rule} of stores){
    if((await db.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "companyId"=${companyId} AND "storeId"=${rule.storeId} AND "eventType"='CATEGORY_COMPANION_SET' LIMIT 1`)[0])continue;
    const [fee]=await db.$queryRaw`SELECT COALESCE(sp."salePrice",p."salePrice")::float8 AS "price" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${rule.storeId} WHERE p."id"=${rule.relatedProductId} AND p."companyId"=${companyId}`;
    if(fee?.price!==0.5)continue;
    const saved=await saveCategoryCompanion(db,{id:MARKER,companyId,role:'SUPER_ADMIN',fullName:'Εντολή ιδιοκτήτη 26/12/2026'},{...rule,quantity:1,confirmed:true});
    total.stores++;total.products+=saved.products;
  }
  return total;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await enableCardServiceFee(prisma);
    console.log(`Card service fee 26/12: ${result.stores} stores, ${result.products} cards.`);
  }catch(error){console.error('Card service fee 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
