// 26/12/2026, follow-up of relink-drakou-catalog-replace-purchases.js: the pack-conversion history
// (PurchaseOrderPackCorrection.details) of the same seven Δράκου purchases still names the products deleted
// on 19/12, so a later correction stops at «Οι κινήσεις συσκευασίας δεν συμφωνούν». Each history row is
// moved to the product its purchase line now points to (matched by the line description, one product only).
// Runs once, all or nothing. Never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';
import {SCOPE,RELINK,MARKER as FIRST} from './relink-drakou-catalog-replace-purchases.js';

export const MARKER='owner-drakou-relink-pack-history-20261226';

export async function relinkPackHistory(tx){
  const {companyId,storeId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await lockInvoiceStore(tx,companyId,storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,orders:0,rows:0};
  if(!(await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${FIRST} LIMIT 1`)[0])throw new Error('The purchase relink has not run yet; nothing was corrected.');
  const orders=[...new Set(RELINK.map(r=>r[0]))];
  const packs=await tx.$queryRawUnsafe(`SELECT "orderId","details" FROM "PurchaseOrderPackCorrection" WHERE "companyId"=$1 AND "orderId"=ANY($2::text[]) FOR UPDATE`,companyId,orders);
  let rows=0;const changed=[];
  for(const pack of packs){
    let details;try{details=JSON.parse(pack.details)}catch{throw new Error(`Pack history of ${pack.orderId} is not readable; nothing was corrected.`)}
    if(!Array.isArray(details))throw new Error(`Pack history of ${pack.orderId} is not a list; nothing was corrected.`);
    const ids=details.map(d=>d.productId).filter(Boolean);
    const alive=new Set((await tx.$queryRawUnsafe(`SELECT "id" FROM "Product" WHERE "id"=ANY($1::text[])`,ids)).map(p=>p.id));
    const lines=await tx.$queryRawUnsafe(`SELECT "productId","description" FROM "PurchaseOrderLine" WHERE "orderId"=$1`,pack.orderId);
    let touched=0;
    for(const d of details){
      if(!d.productId||alive.has(d.productId))continue;
      const text=String(d.details?.[0]??'');
      const hits=new Set(lines.filter(l=>text.startsWith(String(l.description)+':')).map(l=>l.productId));
      if(hits.size!==1)throw new Error(`Pack history of ${pack.orderId}: «${text.slice(0,60)}» has no single line; nothing was corrected.`);
      d.productId=[...hits][0];touched++;
    }
    if(!touched)continue;
    await tx.$executeRawUnsafe(`UPDATE "PurchaseOrderPackCorrection" SET "details"=$3 WHERE "companyId"=$1 AND "orderId"=$2`,companyId,pack.orderId,JSON.stringify(details));
    rows+=touched;changed.push({orderId:pack.orderId,rows:touched});
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'PURCHASE_PACK_HISTORY_RELINK',${JSON.stringify({orders:changed})}::jsonb)`;
  return {done:false,orders:changed.length,rows};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(relinkPackHistory,{maxWait:5000,timeout:30000});
    console.log(result.done?'Δράκου pack history 26/12: already done.':`Δράκου pack history 26/12: ${result.orders} orders, ${result.rows} rows.`);
  }catch(error){console.error('Δράκου pack history 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
