// 26/12/2026, owner approval («Ναι σε όλα»): the catalogue replacement of 19/12 left older sale lines of the store
// without a card, so reports per product missed them. Each line is linked to the current card: same exact name on
// one active card, or the pair the owner approved. Only the link changes: no amounts, stock or till data.
// Runs once. Never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-drakou-old-sale-lines-20261226';
export const SCOPE={companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s'};
export const PAIRS=[
  ['AMITA MOTION 330ML','3e884dba-1b97-4128-a8e8-1d954367e644'],
  ['AMITA Π.Β.Μ 250ML','25b19f30-4222-46cd-9d5b-403b5ce76f1b'],
  ['Frulite Boost Μήλο Φράουλα Elderberry Guava 500ml','cb73d546-aa6c-4d98-b730-343c04ab5904'],
  ['MONSTER LANDO NORRIS 500ml','4a1b2d01-1ed4-48d2-a295-d2a657fe4cba'],
  ['MONSTER WHITE ULTRA ZERO SUGAR 500ML','a4cc587c-1839-4953-a478-0f21de654c00'],
  ['HALLS CHERRY ΚΟΥΤΙ','72addc70-0b11-4836-9155-04f8a1d10f11'],
  ['WINSTON BLUE SUPER SLIM','2d38535a-26a4-49fb-81e6-16cea40b5d9b'],
  ['WINSTON WHITE SSLIM','4b6646e0-38c0-4f25-8203-399a1e11ae3f'],
  ['RIZLA ΧΑΡΤΑΚΙΑ CIEL','f474ea56-25d3-487b-9888-fda7cd851445'],
  ['ΣΤΥΛΟ BIC','479d7037-2764-4099-b433-6034c13c2445'],
  ['CAMEL 25ΑΡΙ ΚΙΤΡΙΝΟ','103da515-db7e-4baf-8114-1c3d309f9bcb'],
  ['DENTYNE DEEP ARCTIC RANGE SPEARMINT 16,8g','62dbef0e-448a-4ec6-bfa4-fa977b19e65a'],
  ['FERRERO ROCHER PACK 3T','2c022416-2d7b-4048-bb25-351812a9a5aa'],
  ['L&M BLUE 23ΑΡΙ','369dc233-54ba-4590-ad57-4804b9c3d262'],
  ['MARLBORO GOLD ΚΑΠΝΟΣ','a460d41d-8de3-46ca-bcf0-07cef8c04c47'],
  ['OLD HOLBORN FILTERS 54τμχ','735d5d04-b7ee-4489-a370-027606808154'],
  ['RED BULL WHITE EDITION 250 ML','800b821c-9333-48ba-96d8-1a8969d901fc'],
  ['terea dark red','9297926a-a388-49dc-ba31-3acaef398904'],
  ['VEEV 1 POD CLASSIC TOBACCO 1.8%','5ef8ec47-214c-4b36-8195-e1b298607128'],
  ['VEO VIOLET','c840cb5b-f722-49fa-aa65-c39d9c05c468'],
  ['LUCOZADE ORANGE','24d2b25d-9f29-4ac2-a856-02daaa89ca49'],
  ['MARLBORO RED 23','96c374aa-a943-4b0c-98e5-eb7d56ad67e5'],
  ['MONSTER ROSSI','78daf5f6-c3a8-47de-a7cf-8830abfe090f'],
  ['MYBLU WATERMELON ΚΑΨΟΥΛΕΣ','e8455384-b8c9-45f5-bb19-a6d830a9cd31']
];

export async function linkOldSaleLines(tx){
  const {companyId,storeId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,linked:0,left:0};
  const lines=await tx.$queryRaw`SELECT l."id",l."description" FROM "SaleLine" l JOIN "Sale" s ON s."id"=l."saleId"
    WHERE s."storeId"=${storeId} AND s."companyId"=${companyId} AND s."occurredAt"<'2026-12-19'::timestamp AND l."productId" IS NULL ORDER BY l."id" FOR UPDATE OF l`;
  const cards=await tx.$queryRaw`SELECT "id","name" FROM "Product" WHERE "companyId"=${companyId} AND "active"=true`;
  const clean=value=>String(value||'').trim().replace(/\s+/g,' '),byName=new Map(),active=new Set(cards.map(card=>card.id));
  for(const card of cards)byName.set(card.name,[...(byName.get(card.name)||[]),card.id]);
  const pairs=new Map(PAIRS.filter(([,id])=>active.has(id))),linked=[],left=[];
  for(const line of lines){
    const same=byName.get(line.description)||[],productId=same.length===1?same[0]:same.length?null:pairs.get(clean(line.description));
    if(productId)linked.push({lineId:line.id,productId});else left.push({lineId:line.id,description:line.description});
  }
  if(linked.length)await tx.$executeRaw`UPDATE "SaleLine" l SET "productId"=n.product FROM unnest(${linked.map(x=>x.lineId)}::text[],${linked.map(x=>x.productId)}::text[]) AS n(id,product)
    WHERE l."id"=n.id AND l."productId" IS NULL`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'SALE_LINES_CATALOG_RELINK',${JSON.stringify({linked,left,reason:'Έγκριση ιδιοκτήτη 26/12/2026: σύνδεση παλιών γραμμών πώλησης με τις σημερινές κάρτες.'})}::jsonb)`;
  return {done:false,linked:linked.length,left:left.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(linkOldSaleLines,{maxWait:5000,timeout:60000});
    console.log(result.done?'Δράκου sale lines 26/12: already linked.':`Δράκου sale lines 26/12: ${result.linked} linked, ${result.left} left.`);
  }catch(error){console.error('Δράκου sale lines 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
