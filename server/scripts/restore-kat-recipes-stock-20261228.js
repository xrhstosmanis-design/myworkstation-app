// 28/12/2026, Κυλικείο ΚΑΤ, released only with the owner's approval of the PR:
// 1. The recipes the store defined on 27/12 were deleted by the next restart. Each one comes back from the audit entry
//    of that change, only while the drink still has the first template.
// 2. On 27/12 14:27 the old start step took stock again for ten August online orders, without unit conversion.
//    The exact quantities of those 20 movements go back with one adjustment per product; the old movements stay.
// Runs once, all or nothing. A problem is logged and never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-kat-recipes-stock-20261228',STORE='kat-store',OWN_RECIPE_VERSION=1000000,WRONG_MOVEMENTS=20;
const NOTE='%Αυτόματη αποκατάσταση κατανάλωσης συνταγής';
const FROM='2026-12-27T12:27:00.000Z',TO='2026-12-27T12:28:00.000Z';

export async function restoreKat(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,recipes:0,products:0};
  const [store]=await tx.$queryRaw`SELECT "companyId" FROM "Store" WHERE "id"=${STORE}`;
  if(!store)return {done:true,recipes:0,products:0}; // other environments
  const {companyId}=store;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`preparation-setup:${companyId}`}))`;

  const saved=new Map(); // the newest definition of each drink wins
  for(const audit of await tx.$queryRaw`SELECT "details"->'recipes' AS "recipes" FROM "StoreOperatorAudit" WHERE "storeId"=${STORE} AND "companyId"=${companyId} AND "eventType"='PREPARATION_SETUP_UPDATED' ORDER BY "createdAt","id"`)
    for(const recipe of audit.recipes||[])saved.set(recipe.productId,recipe);
  const ids=[...new Set([...saved.values()].flatMap(recipe=>recipe.after.map(line=>line.ingredientProductId)))];
  const active=new Set((await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "companyId"=${companyId} AND "active"=TRUE AND "id"=ANY(${ids}::text[])`).map(row=>row.id));
  const missing=ids.filter(id=>!active.has(id));
  if(missing.length)throw new Error(`recipe ingredient not active: ${missing.join(', ')}`);
  const recipes=[];
  for(const recipe of saved.values()){
    const changed=await tx.$executeRaw`UPDATE "PreparationProductSettings" SET "recipeProfileVersion"=${OWN_RECIPE_VERSION},"updatedAt"=NOW() WHERE "companyId"=${companyId} AND "productId"=${recipe.productId} AND "recipeProfileVersion"<${OWN_RECIPE_VERSION}`;
    if(changed!==1||!recipe.after.length)continue;
    await tx.$executeRaw`DELETE FROM "PreparationRecipeLine" WHERE "companyId"=${companyId} AND "productId"=${recipe.productId} AND "automatic"=TRUE`;
    for(const line of recipe.after)await tx.$executeRaw`INSERT INTO "PreparationRecipeLine" ("id","companyId","productId","ingredientProductId","quantity","unit","automatic") VALUES (${crypto.randomUUID()},${companyId},${recipe.productId},${line.ingredientProductId},${line.quantity},${line.unit},TRUE)`;
    recipes.push({productId:recipe.productId,name:recipe.name});
  }

  const wrong=await tx.$queryRaw`SELECT m."id",m."productId",-m."quantity" AS "quantity" FROM "StockMovement" m WHERE m."storeId"=${STORE} AND m."sourceType"='ONLINE_ORDER_RECIPE' AND m."movementType"='RECIPE_CONSUMPTION' AND m."note" LIKE ${NOTE} AND m."createdAt">=${new Date(FROM)} AND m."createdAt"<${new Date(TO)} AND m."quantity"<0`;
  if(wrong.length!==WRONG_MOVEMENTS)throw new Error(`expected ${WRONG_MOVEMENTS} wrong movements, found ${wrong.length}`);
  const back=new Map();
  for(const row of wrong)back.set(row.productId,(back.get(row.productId)||0)+Number(row.quantity));
  const stock=[];
  for(const [productId,quantity] of back){
    // A count after the mistake already holds the real stock.
    if((await tx.$queryRaw`SELECT "id" FROM "StockMovement" WHERE "storeId"=${STORE} AND "productId"=${productId} AND "movementType"='STOCKTAKE_ADJUSTMENT' AND "createdAt">=${new Date(TO)} LIMIT 1`)[0])continue;
    const [row]=await tx.$queryRaw`UPDATE "StoreProduct" SET "currentStock"=COALESCE("currentStock",0)+${quantity}::numeric,"updatedAt"=CURRENT_TIMESTAMP WHERE "storeId"=${STORE} AND "productId"=${productId} RETURNING "currentStock"::float8 AS "after"`;
    if(!row)throw new Error(`stock row missing: ${productId}`);
    await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note") VALUES (${crypto.randomUUID()},${STORE},${productId},'ADJUSTMENT',${quantity}::numeric,NULL,'OWNER_CORRECTION',${MARKER},'Επιστροφή αποθέματος: διπλή αφαίρεση παλιών online παραγγελιών στις 27/12/2026')`;
    stock.push({productId,quantity,after:row.after});
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${MARKER},${companyId},${STORE},NULL,${MARKER},'PREPARATION_RECIPES_STOCK_RESTORED',${JSON.stringify({recipes,stock,reason:'28/12/2026: η εκκίνηση είχε σβήσει τις συνταγές του καταστήματος και είχε αφαιρέσει ξανά απόθεμα.'})}::jsonb)`;
  return {done:false,recipes:recipes.length,products:stock.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(restoreKat,{maxWait:5000,timeout:60000});
    console.log(result.done?'KAT recipes and stock 28/12: already restored.':`KAT recipes and stock 28/12: ${result.recipes} recipes, ${result.products} products restored.`);
  }catch(error){console.error('KAT recipes and stock 28/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
