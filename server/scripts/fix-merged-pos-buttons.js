// 25/12/2026, owner approval: merges before 25/12 left POS categories on the switched-off card (Διαδόχου 6, Ριζαρείου 8).
// Every such reference follows the card that stayed, with the same rule the merge itself uses now.
// Skipped when the old card is active again or the final card is not sold in the store. Runs once. Never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {remapMergedPosButtons} from '../src/lib/inventory-merge-pos-layout.js';

export const MARKER='owner-merged-pos-buttons-20261225';

export async function fixMergedButtons(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id" LIKE ${`${MARKER}:%`} LIMIT 1`)[0])return {done:true,fixed:0};
  const merges=await tx.$queryRaw`SELECT a."companyId",a."storeId",a."details"->'result'->>'targetId' AS "targetId",source."id" AS "sourceId"
    FROM "StoreOperatorAudit" a CROSS JOIN LATERAL jsonb_array_elements_text(a."details"->'sourceIds') AS source("id")
    WHERE a."eventType"='INVENTORY_PRODUCT_MERGE' ORDER BY a."createdAt",a."id",source."id"`;
  // A card that stayed may have been merged later into another one.
  const next=new Map(merges.map(row=>[row.sourceId,row.targetId]));
  const last=id=>{const seen=new Set();while(next.has(id)&&!seen.has(id)){seen.add(id);id=next.get(id)}return id};
  const stores=new Map();
  for(const {companyId,storeId,sourceId} of merges){
    const targetId=last(sourceId);
    const [stale]=await tx.$queryRaw`SELECT source."name" AS "sourceName",target."name" AS "targetName" FROM "StorePosLayout" y
      JOIN "Product" source ON source."id"=${sourceId} AND source."companyId"=y."companyId" AND source."active"=false
      JOIN "Product" target ON target."id"=${targetId} AND target."companyId"=y."companyId" AND target."active"=true
      JOIN "StoreProduct" sp ON sp."storeId"=y."storeId" AND sp."productId"=target."id" AND sp."active"=true
      WHERE y."storeId"=${storeId} AND y."companyId"=${companyId} AND POSITION(${sourceId} IN y."layoutJson"::text)>0`;
    if(!stale)continue;
    // No SKU: only the exact old card id is proof here.
    if(!await remapMergedPosButtons(tx,companyId,storeId,MARKER,[{id:sourceId,name:stale.sourceName}],{id:targetId,name:stale.targetName}))continue;
    const entry=stores.get(storeId)||{companyId,items:[]};
    entry.items.push({sourceId,targetId,name:stale.targetName});stores.set(storeId,entry);
  }
  for(const [storeId,{companyId,items}] of stores)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${`${MARKER}:${storeId}`},${companyId},${storeId},NULL,${MARKER},'POS_BUTTON_LAYOUT_UPDATE',${JSON.stringify({items,reason:'Έγκριση ιδιοκτήτη 25/12/2026: κουμπιά POS σε συγχωνευμένες κάρτες.'})}::jsonb)`;
  return {done:false,fixed:[...stores.values()].reduce((sum,entry)=>sum+entry.items.length,0)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixMergedButtons,{maxWait:5000,timeout:60000});
    console.log(result.done?'Merged POS buttons 25/12: already corrected.':`Merged POS buttons 25/12: ${result.fixed} corrected.`);
  }catch(error){console.error('Merged POS buttons 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
