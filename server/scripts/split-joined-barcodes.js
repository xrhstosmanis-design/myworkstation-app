// 26/12/2026, owner approval («Ναι σε όλα»): old programs saved several barcodes of a card in one row, with commas.
// Each code becomes its own row with the same pack, price and name, for every company. A row stays exactly as it is
// when any of its codes is also on another card of the company; those are listed in the audit for the owner.
// The shelf-label baseline gets the new codes at the saved price, so no old item appears as new to print.
// Runs once, all or nothing. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {splitBarcode} from '../src/lib/product-barcode-codes.js';

export const MARKER='owner-split-joined-barcodes-20261226';

export async function splitJoinedBarcodes(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='60s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id" LIKE ${`${MARKER}:%`} LIMIT 1`)[0])return {done:true,split:0,added:0,kept:0};
  const joined=(await tx.$queryRaw`SELECT b."id",b."productId",b."barcode",p."companyId",p."name" FROM "ProductBarcode" b
    JOIN "Product" p ON p."id"=b."productId" WHERE b."barcode" LIKE '%,%' ORDER BY b."createdAt",b."id" FOR UPDATE OF b`)
    .map(row=>({...row,...splitBarcode(row.barcode)})).filter(row=>row.codes.length);
  if(!joined.length)return {done:false,split:0,added:0,kept:0};
  // Who holds each code: rows that are already plain, and the joined rows themselves.
  const owners=new Map(),own=(companyId,code,productId)=>{const key=`${companyId}|${code}`;if(!owners.has(key))owners.set(key,new Set());owners.get(key).add(productId)};
  const codes=[...new Set(joined.flatMap(row=>row.codes))],companies=[...new Set(joined.map(row=>row.companyId))];
  const plain=await tx.$queryRaw`SELECT p."companyId",b."productId",b."barcode" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId"
    WHERE p."companyId"=ANY(${companies}::text[]) AND b."barcode"=ANY(${codes}::text[])`;
  for(const row of plain)own(row.companyId,row.barcode,row.productId);
  for(const row of joined)for(const code of row.codes)own(row.companyId,code,row.productId);
  const taken=new Set(plain.map(row=>`${row.productId}|${row.barcode}`));
  const updates=[],inserts=[],deletes=[],relabel=[],kept=[],split=[];
  for(const row of joined){
    const shared=row.codes.filter(code=>owners.get(`${row.companyId}|${code}`).size>1);
    if(shared.length){kept.push({companyId:row.companyId,productId:row.productId,name:row.name,barcode:row.barcode,shared});continue}
    const values=row.rest?[row.rest,...row.codes]:row.codes,fresh=values.filter(value=>!taken.has(`${row.productId}|${value}`));
    for(const value of fresh)taken.add(`${row.productId}|${value}`);
    if(fresh.length)updates.push([row.id,fresh[0]]);else deletes.push(row.id);
    fresh.slice(1).forEach((value,index)=>inserts.push([crypto.randomUUID(),row.id,value,index+1]));
    relabel.push(...values.map(value=>({companyId:row.companyId,from:row.barcode,to:value})));
    split.push(row);
  }
  // Copies first: they read pack, price and name from the original row. createdAt keeps the original order.
  if(inserts.length)await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier","salePrice","name","createdAt","updatedAt")
    SELECT n.id,b."productId",n.code,b."unitMultiplier",b."salePrice",b."name",b."createdAt"+n.pos*INTERVAL '1 millisecond',NOW()
    FROM unnest(${inserts.map(x=>x[0])}::text[],${inserts.map(x=>x[1])}::text[],${inserts.map(x=>x[2])}::text[],${inserts.map(x=>x[3])}::int[]) AS n(id,source,code,pos)
    JOIN "ProductBarcode" b ON b."id"=n.source`;
  if(updates.length)await tx.$executeRaw`UPDATE "ProductBarcode" b SET "barcode"=n.code,"updatedAt"=NOW()
    FROM unnest(${updates.map(x=>x[0])}::text[],${updates.map(x=>x[1])}::text[]) AS n(id,code) WHERE b."id"=n.id`;
  if(deletes.length)await tx.$executeRaw`DELETE FROM "ProductBarcode" WHERE "id"=ANY(${deletes}::text[])`;
  const baselines=await tx.$queryRaw`SELECT "id","companyId","details" FROM "StoreOperatorAudit" WHERE "eventType"='SHELF_LABEL_BASELINE' AND "companyId"=ANY(${companies}::text[]) FOR UPDATE`;
  for(const base of baselines){
    const prices=base.details?.prices||{},extra={};
    for(const {companyId,from,to} of relabel)if(companyId===base.companyId&&prices[from]!==undefined&&prices[to]===undefined)extra[to]=prices[from];
    if(Object.keys(extra).length)await tx.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"=jsonb_set("details",'{prices}',("details"->'prices')||${JSON.stringify(extra)}::jsonb) WHERE "id"=${base.id}`;
  }
  const stores=await tx.$queryRaw`SELECT "id","companyId" FROM "Store" WHERE "companyId"=ANY(${companies}::text[]) ORDER BY "id"`;
  for(const companyId of companies){
    const store=stores.find(row=>row.companyId===companyId);if(!store)throw new Error('A company has no store; nothing was changed.');
    const details={split:split.filter(row=>row.companyId===companyId).map(row=>({productId:row.productId,barcode:row.barcode})),
      kept:kept.filter(row=>row.companyId===companyId).map(({companyId:_,...row})=>row),reason:'Έγκριση ιδιοκτήτη 26/12/2026: ένα barcode ανά εγγραφή.'};
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`${MARKER}:${companyId}`},${companyId},${store.id},NULL,${MARKER},'PRODUCT_BARCODES_SPLIT',${JSON.stringify(details)}::jsonb)`;
  }
  return {done:false,split:split.length,added:inserts.length,kept:kept.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(splitJoinedBarcodes,{maxWait:5000,timeout:120000});
    console.log(result.done?'Joined barcodes 26/12: already split.':`Joined barcodes 26/12: ${result.split} rows split, ${result.added} added, ${result.kept} kept.`);
  }catch(error){console.error('Joined barcodes 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
