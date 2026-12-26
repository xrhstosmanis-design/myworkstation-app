// 26/12/2026, owner approval («Ξεκινά»), Διαδόχου / Δράκου / Ψυχικό: three pairs of different products shared one barcode
// (Veev One and One X watermelon, Ζαγόρι 330ml glass and 500ml, turkey baguettes of two makers). The code stays only on
// its own card and the Veev One X card gets its proper name. The eight cards kept by today's merges get clean barcodes.
// Prices, stock, invoices and history do not change. Runs once per company, only on the exact reviewed values.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {barcodeValues,cleanCardBarcodes,replaceStoredBarcode} from '../src/lib/product-barcode-codes.js';

export const MARKER='owner-shared-barcodes-20261226';
export const VEEV_X='VEEV ONE X WATERMELON 1,8% 1 POD',VEEV_OLD='veev one watermelon 1.8% 20mg';
// [card that loses the code, code it keeps, shared code, card that owns the shared code]
const pairs=(veev,veevX,zagori,zagoriGlass,magakis,meAndMy)=>[[veev,'5201222666813','5201222667827',veevX],[zagori,'5201627261095','5201627000335',zagoriGlass],[magakis,'5200345799750','5200111851415',meAndMy]];
export const STORES=[
  {companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0',veevX:'bda33258-a205-49a7-8bbd-a10d8077f986',
    pairs:pairs('ac16ea8a-7865-4df0-9c09-38cb52bf026f','bda33258-a205-49a7-8bbd-a10d8077f986','763379d5-7d03-4479-8682-c67bf4ff8dd9','bd3751ef-4533-4418-8056-9921ad7bfc82','0c6c0b5f-6506-407d-b850-ddd9f0ad9c55','d269903f-2aa2-4a86-8bf9-f15cafa162fa'),
    merged:['aa2016e7-b128-4edc-b82e-545b64c3d16c','66564397-716c-493f-ad3d-3b987223e808']},
  {companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s',veevX:'3094a755-d18b-44f1-a529-c30f3d21cd74',
    pairs:pairs('525f9dc3-8fdb-408f-98d9-51cf1f01c87f','3094a755-d18b-44f1-a529-c30f3d21cd74','836a58c7-f081-43d4-b177-011aa1007ec1','bf9a2bb9-5778-4a24-88da-df42c20af4c8','26976df0-1e75-4405-98f2-b214d7f6fc32','1f5c3525-a70e-4f87-a9a1-68c81ca17aef'),
    merged:['dcc1544a-3f92-47e8-abc5-6cf37a6ef3c2','2a6597fa-6ac7-465c-a6eb-8b1164207357','6e833c77-4091-47e1-9bce-2b375f23f879']},
  {companyId:'cmwxd35ec000oq8frt6gckxi4',storeId:'cmwxd35fi000qq8frsb1jl3cq',veevX:'219d5fd1-eada-47c5-99b8-6e40b4fe4927',
    pairs:pairs('de5009b9-b3ce-41eb-b783-5836f7da88b1','219d5fd1-eada-47c5-99b8-6e40b4fe4927','82d8114e-eb4a-4590-bdab-35c1408e158c','ec7e13f3-5590-4f4a-8f1b-523891f85fa9','f06aa8ef-6f9e-4924-b402-7be30f5a8bd2','d809c2ad-8a82-4193-8b48-41b7f1296f34'),
    merged:['f231f979-92fe-4f57-8de8-96e6f860ea2c','33859a64-a2bc-4bd1-8a09-17d766c58c67','f5c23f0e-3f95-4ddc-93e6-e6295eb03345']}
];

export async function fixSharedBarcodes(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${MARKER}))`;
  const total={moved:0,renamed:0,cleaned:0};
  for(const {companyId,storeId,veevX,pairs,merged} of STORES){
    const id=`${MARKER}:${companyId}`;
    if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${id} LIMIT 1`)[0])continue;
    const moved=[];let cleaned=0;
    for(const [productId,keep,shared,ownerId] of pairs){
      const [row]=(await tx.$queryRaw`SELECT b."id",b."productId",b."barcode" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId"
        WHERE b."productId"=${productId} AND p."companyId"=${companyId} AND b."barcode" LIKE '%,%'`).filter(item=>barcodeValues(item.barcode).sort().join()===[keep,shared].sort().join());
      const owner=await tx.$queryRaw`SELECT b."id" FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId" WHERE b."productId"=${ownerId} AND b."barcode"=${shared} AND p."companyId"=${companyId} AND p."active"=true`;
      if(!row||!owner[0])continue;
      await replaceStoredBarcode(tx,companyId,row,[keep]);moved.push({productId,before:row.barcode,after:keep,shared,ownerId});
    }
    const renamed=moved.some(row=>row.ownerId===veevX)?await tx.$executeRaw`UPDATE "Product" SET "name"=${VEEV_X},"updatedAt"=NOW() WHERE "id"=${veevX} AND "companyId"=${companyId} AND "name"=${VEEV_OLD}`:0;
    for(const productId of merged)cleaned+=await cleanCardBarcodes(tx,companyId,productId);
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${id},${companyId},${storeId},NULL,${MARKER},'PRODUCT_BARCODES_SPLIT',${JSON.stringify({moved,cleaned,renamed:renamed?{productId:veevX,before:VEEV_OLD,after:VEEV_X}:null,reason:'Έγκριση ιδιοκτήτη 26/12/2026: κάθε barcode στη δική του κάρτα.'})}::jsonb)`;
    total.moved+=moved.length;total.renamed+=renamed;total.cleaned+=cleaned;
  }
  return total;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixSharedBarcodes,{maxWait:5000,timeout:60000});
    console.log(`Shared barcodes 26/12: ${result.moved} corrected, ${result.renamed} renamed, ${result.cleaned} cleaned.`);
  }catch(error){console.error('Shared barcodes 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
