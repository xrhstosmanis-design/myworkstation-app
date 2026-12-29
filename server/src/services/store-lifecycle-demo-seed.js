// Startup examples must never repopulate a store after an explicit new start.
// This reader creates no schema or lifecycle enrollment and grants no rights.
const q=value=>'"'+String(value).replaceAll('"','""')+'"';
export async function runLifecycleDemoSeed(db,{companyId,storeId},seed){
 if(typeof companyId!=='string'||!companyId||typeof storeId!=='string'||!storeId||typeof seed!=='function')throw Error('Explicit demo seed scope and action are required.');
 const state=await db.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
  await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5s'");
  const schema=(await tx.$queryRawUnsafe('SELECT current_schema() AS name'))[0]?.name;if(!schema)throw Error('Demo seed lifecycle schema unavailable.');
  const exists=(await tx.$queryRawUnsafe('SELECT to_regclass($1)::text AS name',q(schema)+'."StoreLifecycleFence"'))[0]?.name;
  if(!exists)return {skipped:false};
  const row=(await tx.$queryRawUnsafe(`SELECT "companyId","generation"::text AS generation,"maintenance","retired" FROM ${q(schema)}."StoreLifecycleFence" WHERE "storeId"=$1`,storeId))[0];
  if(!row)return {skipped:false};
  if(row.companyId!==companyId||!/^\d+$/.test(row.generation)||typeof row.maintenance!=='boolean'||typeof row.retired!=='boolean')throw Error('Demo seed lifecycle scope or generation differs.');
  return {skipped:row.maintenance===true||row.retired===true||BigInt(row.generation)>0n};
 },{isolationLevel:'RepeatableRead',timeout:10000,maxWait:3000});
 if(state.skipped)return {skipped:true,value:null};
 // Database lifecycle guards still arbitrate a maintenance race after this read.
 return {skipped:false,value:await seed()};
}

// The KAT drinks template is written once. After that names, prices, extras, doses and buttons belong to the store,
// so a restart must not write them again (29/12/2026). A first setup that stopped half way is still completed.
export async function katPreparationReady(db,companyId){
 const [column]=await db.$queryRaw`SELECT 1 AS found FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='PreparationProductSettings' AND column_name='recipeProfileVersion'`;
 if(!column)return false;
 const [row]=await db.$queryRaw`SELECT COUNT(*)::int AS drinks,COUNT(*) FILTER (WHERE s."recipeProfileVersion">0)::int AS ready FROM "Product" p LEFT JOIN "PreparationProductSettings" s ON s."companyId"=p."companyId" AND s."productId"=p."id" WHERE p."companyId"=${companyId} AND p."sku" LIKE 'MWS-KAT-BEV-%'`;
 return row.drinks>0&&row.ready===row.drinks;
}

export async function lifecycleDemoSeedDisabled(db,scope){return (await runLifecycleDemoSeed(db,scope,()=>null)).skipped}
export async function lifecycleDemoSeedExclusions(tx){
 const schema=(await tx.$queryRawUnsafe('SELECT current_schema() AS name'))[0]?.name;if(!schema)throw Error('Demo seed lifecycle schema unavailable.');
 const exists=(await tx.$queryRawUnsafe('SELECT to_regclass($1)::text AS name',q(schema)+'."StoreLifecycleFence"'))[0]?.name;
 if(!exists)return [];
 return (await tx.$queryRawUnsafe(`SELECT "storeId" FROM ${q(schema)}."StoreLifecycleFence" WHERE "maintenance" OR "retired" OR "generation">0 ORDER BY "storeId"`)).map(row=>row.storeId);
}
