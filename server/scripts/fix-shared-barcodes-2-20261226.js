// 26/12/2026, owner approval («Ξεκινά»), Διαδόχου / Δράκου / Ψυχικό, second part of the shared barcodes.
// 1. A barcode that sat on two different products stays only on the product it belongs to in the other stores.
// 2. Veev One X Strawberry gets its own card, copied from the plain one (same price, VAT and category, no stock), with its
//    barcode and the supplier code 019292. Counted stock, amounts, invoices and history do not change.
// Runs once per company, only while the reviewed barcodes are still in place.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {barcodeValues,cleanCardBarcodes,replaceStoredBarcode} from '../src/lib/product-barcode-codes.js';

export const MARKER='owner-shared-barcodes-2-20261226';
export const X_NAME='VEEV ONE X STRAWBERRY 1,8% 1 POD',X_CODE='5201222667889',X_SUPPLIER_CODE='019292';
const PRINGLES='5053990127665',WIND15='9999711581135';
// drops: [card that loses the codes, codes, card that owns them, also add to the owner]
export const STORES=[
  {companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0',strawberry:'e91b5fb8-9e25-4198-aa30-ce69935e5356',drops:[
    ['19cae12a-d93e-46e3-bee1-0f862e12ab63',[PRINGLES],'d2daa712-7832-421e-8405-034c23f4b0d4'],
    ['8ea08cb1-53e6-4326-b4fb-b94eb9e55f31',[WIND15],'ef1c5b8c-2963-4f42-9835-04498610be05']]},
  {companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s',strawberry:'d9c55e54-edbb-413d-b98f-f4c6a71fbb02',drops:[
    ['1a646ceb-02d9-4376-9911-195b171fc6d1',[PRINGLES],'56e1298a-a1f4-428c-b472-dda21a24086a'],
    ['0310418e-6d80-4259-9097-09888bac084b',[WIND15],'71707989-26d0-40ed-ba05-431ec0722cc8']]},
  {companyId:'cmwxd35ec000oq8frt6gckxi4',storeId:'cmwxd35fi000qq8frsb1jl3cq',strawberry:'596c9400-f570-4cb0-8104-a8aafb19f0e6',drops:[
    ['39bb733e-d206-45a1-9f8e-2cf6488915f2',[PRINGLES],'3a54d814-b188-4dcd-a169-934c634b562c'],
    ['8d47e872-1a88-4bba-a3f1-8b6bcf99549e',[WIND15],'24c9ce17-2530-4c9f-b892-f1d85fbb39e7'],
    ['04cb56ad-a9ce-419f-b86e-f786f2f70add',['5201008416502','649396413898'],'7361f692-24d7-4e4b-b126-303fa131df4b','649396413898'],
    ['505a1d31-b5d9-401b-85fc-42459717dfda',['5449000235770'],'300f7928-dced-4e5e-9ea4-1569cd0696a9'],
    ['139eae5f-c0b7-4ba8-aa46-f41edaa7417c',['5201277250029'],'fa7550ac-1611-4fa6-b647-bc62e34c3f83']]}
];

const cardRows=(tx,companyId,productId)=>tx.$queryRaw`SELECT b."id",b."productId",b."barcode" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId"
  WHERE b."productId"=${productId} AND p."companyId"=${companyId} AND p."active"=true ORDER BY b."id"`;

async function addCode(tx,companyId,base,code){
  await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier","salePrice","name","createdAt","updatedAt")
    SELECT ${crypto.randomUUID()}::text,"productId",${code}::text,"unitMultiplier","salePrice","name",NOW(),NOW() FROM "ProductBarcode" WHERE "id"=${base.id} ON CONFLICT ("productId","barcode") DO NOTHING`;
  await tx.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"=jsonb_set("details",ARRAY['prices',${code}::text],"details"->'prices'->${base.barcode}::text)
    WHERE "companyId"=${companyId} AND "eventType"='SHELF_LABEL_BASELINE' AND jsonb_exists("details"->'prices',${base.barcode}::text)`;
}

async function createXCard(tx,companyId,storeId,plainId){
  const row=(await cardRows(tx,companyId,plainId)).find(item=>item.barcode===X_CODE);
  if(!row||(await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "companyId"=${companyId} AND "name"=${X_NAME} LIMIT 1`)[0])return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+':product-sku'}))`;
  const [{next}]=await tx.$queryRaw`SELECT (COALESCE(MAX(CASE WHEN "sku" ~ '^[0-9]+$' THEN "sku"::bigint END),10000)+1)::text AS next FROM "Product" WHERE "companyId"=${companyId}`;
  const id=crypto.randomUUID();
  await tx.$executeRaw`INSERT INTO "Product" SELECT (jsonb_populate_record(p,jsonb_build_object('id',${id}::text,'sku',${next}::text,'name',${X_NAME}::text,'masterProductId',NULL,'createdAt',LOCALTIMESTAMP,'updatedAt',LOCALTIMESTAMP))).* FROM "Product" p WHERE p."id"=${plainId}`;
  await tx.$executeRaw`INSERT INTO "StoreProduct" SELECT (jsonb_populate_record(s,jsonb_build_object('id',${crypto.randomUUID()}::text,'productId',${id}::text,'currentStock',0,'createdAt',LOCALTIMESTAMP,'updatedAt',LOCALTIMESTAMP))).* FROM "StoreProduct" s WHERE s."productId"=${plainId} AND s."storeId"=${storeId}`;
  await tx.$executeRaw`UPDATE "ProductBarcode" SET "productId"=${id},"updatedAt"=NOW() WHERE "id"=${row.id}`;
  const mappings=await tx.$queryRaw`UPDATE "SupplierProductMapping" SET "productId"=${id},"updatedAt"=NOW() WHERE "companyId"=${companyId} AND "productId"=${plainId} AND "supplierItemCode" ~ ${`(^| )${X_SUPPLIER_CODE}$`} RETURNING "supplierItemCode"`;
  return {productId:id,sku:next,name:X_NAME,from:plainId,barcode:X_CODE,supplierCodes:mappings.map(item=>item.supplierItemCode)};
}

export async function fixSharedBarcodes2(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  const total={moved:0,created:0};
  for(const {companyId,storeId,strawberry,drops} of STORES){
    const id=`${MARKER}:${companyId}`,moved=[];
    if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${id} LIMIT 1`)[0])continue;
    for(const [productId,codes,ownerId,add] of drops){
      const row=(await cardRows(tx,companyId,productId)).find(item=>codes.every(code=>barcodeValues(item.barcode).includes(code)));
      const owner=(await cardRows(tx,companyId,ownerId)).find(item=>barcodeValues(item.barcode).includes(codes[0]));
      const left=row?barcodeValues(row.barcode).filter(code=>!codes.includes(code)):[];
      if(!owner||!left.length)continue;
      await replaceStoredBarcode(tx,companyId,row,left);
      await cleanCardBarcodes(tx,companyId,ownerId);
      if(add){
        const base=(await cardRows(tx,companyId,ownerId)).find(item=>item.barcode===codes[0]);
        if(base)await addCode(tx,companyId,base,add);
      }
      moved.push({productId,before:row.barcode,after:left.join(','),ownerId,codes});
    }
    const created=await createXCard(tx,companyId,storeId,strawberry);
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${id},${companyId},${storeId},NULL,${MARKER},'PRODUCT_BARCODES_SPLIT',${JSON.stringify({moved,created,reason:'Έγκριση ιδιοκτήτη 26/12/2026: κάθε barcode στη δική του κάρτα, νέα κάρτα Veev One X Strawberry.'})}::jsonb)`;
    total.moved+=moved.length;total.created+=created?1:0;
  }
  return total;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixSharedBarcodes2,{maxWait:5000,timeout:60000});
    console.log(`Shared barcodes 26/12 part 2: ${result.moved} corrected, ${result.created} cards created.`);
  }catch(error){console.error('Shared barcodes 26/12 part 2 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
