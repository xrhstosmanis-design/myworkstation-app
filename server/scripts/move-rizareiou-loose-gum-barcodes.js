// 25/12/2026, owner approval: six barcodes of loose 0,10 € gum sat on the Ριζαρείου card «BIG BABOL TUTTI FRUTTI»,
// which costs 1,20 € since 18/12. They move to «ΤΣΙΧΛΑ 0,10€». Same write as POST /:productId/barcode-transfer.
// Runs once, all or nothing. Never stops the start.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='owner-rizareiou-loose-gum-barcodes-20261225';
export const SCOPE={companyId:'cmvgtyt64000vh7gt7vfad3h5',storeId:'cmvgtyt6d000zh7gtbsp1en3p',sourceId:'2aca52ea-9170-47cf-8cb4-759a9c9f47fc',targetId:'21666cb9-e175-41be-8344-5a896528388b'};
export const BARCODES=['5203599000894','7622210961921','8003440926772','8003440926796','8410525186608','8410525200281'];

export async function moveBarcodes(tx){
  const {companyId,storeId,sourceId,targetId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  // Same locks as the barcode transfer screen, always in the same order.
  for(const barcode of BARCODES)await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`${companyId}:barcode:${barcode}`}))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,moved:0};
  const [target]=await tx.$queryRaw`SELECT p."id" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
    WHERE p."id"=${targetId} AND p."companyId"=${companyId} AND p."active" AND sp."active" AND sp."salePrice"=0.10 FOR UPDATE OF p`;
  if(!target)throw new Error('The 0,10 € gum card changed; nothing was moved.');
  const rows=await tx.$queryRaw`SELECT b."id",b."productId" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId"
    WHERE p."companyId"=${companyId} AND b."barcode"=ANY(${BARCODES}::text[]) FOR UPDATE OF b`;
  if(rows.length!==BARCODES.length||rows.some(row=>row.productId!==sourceId))throw new Error('A barcode changed owner; nothing was moved.');
  await tx.$executeRaw`UPDATE "ProductBarcode" SET "productId"=${targetId},"unitMultiplier"=1,"salePrice"=NULL,"name"=NULL,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=ANY(${rows.map(row=>row.id)}::text[])`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'PRODUCT_BARCODE_TRANSFERRED',${JSON.stringify({barcodes:BARCODES,sourceProductId:sourceId,targetProductId:targetId,resetBarcodeAttributes:true,reason:'Έγκριση ιδιοκτήτη 25/12/2026: χύμα τσίχλες των 0,10 €.'})}::jsonb)`;
  return {done:false,moved:rows.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(moveBarcodes,{maxWait:5000,timeout:30000});
    console.log(result.done?'Loose gum barcodes 25/12: already moved.':`Loose gum barcodes 25/12: ${result.moved} moved.`);
  }catch(error){console.error('Loose gum barcodes 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
