// 25/12/2026, owner approval: 34 purchase lines of Ριζαρείου (invoices 11–14/11, posted 12 and 16/11) got the pack
// conversion twice, e.g. 4 × 24 waters entered as 188 instead of 96. The extra pieces leave the stock.
// Skipped: a card that was counted after the posting, or whose stock would turn negative (it needs a count).
// Three Διαδόχου cards with no stock still carried the cost of a carton. Runs once. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';

export const MARKER='owner-double-pack-stock-20261225';
export const RIZAREIOU={companyId:'cmvgtyt64000vh7gt7vfad3h5',storeId:'cmvgtyt6d000zh7gtbsp1en3p'};
export const DIADOXOU={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
// [order, product, pieces that entered, pieces on the invoice, piece cost]
export const LINES=[
  // 0 28382
  ['3fd57304-436e-498b-92a2-c9f286300e99','c6b140f2-7212-4679-8453-0e6e86f41713',5,3,0.9651],
  ['3fd57304-436e-498b-92a2-c9f286300e99','f14cacb0-90d0-48ba-bb2a-af1115f8e9b9',5,3,0.9651],
  // 2 120729
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','bdf7e5a6-cb2f-45ed-bf8e-68b496d7c923',14,8,0.72],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','027577ec-1698-4ca7-bca9-127cab00c93a',22,12,0.565],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','a1270d1f-f81b-4f07-a982-d0e09b66562d',11,6,0.43],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','bc790496-8362-4061-bc1a-ab6a269897fc',42,24,0.34],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','0941c9e9-2d3d-42fd-91c5-2713779a6f92',11,6,0.41],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','52972fe9-49fc-4062-a015-7d2db24be777',22,12,0.39],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','cf81f893-e3ac-49f7-8625-a66bbc3dd4c8',22,12,0.44],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','e5b0455c-eafc-4774-99ca-82a70a20ccba',22,12,0.44],
  ['87ba2a28-2943-4fcb-9d1e-46038ffe4548','5a46f1b6-f28a-42c9-867e-c1f853031666',42,24,0.42],
  // Ζ16-ΤΔ 32371
  ['a51e9e19-f1c9-45a3-aacb-0e630dd5a8ff','db59b879-6195-4ff5-a6a6-440621fc5c58',14,8,1.1138],
  ['a51e9e19-f1c9-45a3-aacb-0e630dd5a8ff','95add51c-d59d-488a-8188-f08260fa857c',7,4,1.1125],
  ['a51e9e19-f1c9-45a3-aacb-0e630dd5a8ff','d1b1803b-df69-43a9-b562-fc9fda4ac3bf',11,6,1.065],
  ['a51e9e19-f1c9-45a3-aacb-0e630dd5a8ff','49ddb122-8edf-4472-91b7-4e8bf3641d83',5,3,1.2533],
  ['a51e9e19-f1c9-45a3-aacb-0e630dd5a8ff','067f332f-7ac3-4b8e-a209-f2e4b68b5840',5,3,1.5667],
  // ΛΝ 000067796
  ['29de8087-dd25-4110-b178-5585e6a9a572','86acfa82-e92e-4e04-9a69-46ce3ffc7d22',39,20,0.4865],
  ['29de8087-dd25-4110-b178-5585e6a9a572','d29f6685-007e-4326-9376-bc2c08640bc9',39,20,0.427],
  // ΤΔΑ 9915
  ['eafa29fc-2155-4368-a0b8-5f611257f8ee','c4893361-82b0-4a11-8403-bbd5774482a4',199,100,0.152],
  ['eafa29fc-2155-4368-a0b8-5f611257f8ee','2c1d44f3-78a4-484d-81f3-793a61ded4a0',199,100,0.152],
  // ΤΔΑΑ 44713
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','1798d187-0be5-40c3-896c-04fe2e1ddf9d',11,6,1.23],
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','50ced9d3-e481-4fc0-a2a4-8dfcd8ff1c99',47,24,0.5704],
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','498d9e31-93e7-4dd3-9b1c-bb19391d0b54',47,24,0.7296],
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','a91446c0-2fda-4090-a925-6bfec90a3f61',39,20,1.351],
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','0c9f62a3-8908-4874-afed-605d586fe7c5',23.5,12,1.1808],
  ['be1e772c-2262-4cd0-9b98-16d2568cfa6f','a4980cce-1ab4-4034-8c90-852ea209a942',47,24,1.0333],
  // ΤΔΑΒ 79521
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','7ffaaff4-e126-4e77-b452-4ae98d07ad92',23.5,12,0.7125],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','94de01ba-bd37-4125-a17e-541a148fbc2f',11,6,1.2233],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','c830f0a0-59f4-495f-8d15-72bb1074334e',23.5,12,1.2367],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','0d5a46e6-3dbc-45b4-92f2-821de2fa9157',47,24,0.8208],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','ab50d30f-50f8-4b58-9304-8c505f3f2b46',11,6,0.56],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','2cf47351-3fad-4898-8262-047201eec560',39,20,1.199],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','03be210f-e1fa-4930-9005-9c829d893b02',188,96,0.1044],
  ['aea71e6c-80eb-4c39-ab3a-7d475b901324','f24796f7-9d70-4d5c-ac80-ca8861d7fda8',44,24,0.2575]
];
export const COSTS=[
  // ΛΕΥΚΑΔΙΤΗΣ ΤΔΠΤΛ 152061 (29/10): 8,33 / 12, 9,06 / 12, 11,11 / 16
  {idPrefix:'0adae393-',before:8.33,cost:0.694167},
  {idPrefix:'ac677ed4-',before:9.06,cost:0.755},
  {idPrefix:'24fa8f92-',before:11.11,cost:0.694375}
];

export async function fixDoublePacks(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  for(const scope of [DIADOXOU,RIZAREIOU])await lockInvoiceStore(tx,scope.companyId,scope.storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${`${MARKER}:0`} LIMIT 1`)[0])return {done:true,fixed:0,skipped:0,costs:0};
  const {storeId}=RIZAREIOU,fixed=[],skipped=[],costs=[];
  for(const [orderId,productId,entered,wanted,unitCost] of LINES){
    const extra=entered-wanted;
    const [stock]=await tx.$queryRaw`SELECT "currentStock" FROM "StoreProduct" WHERE "storeId"=${storeId} AND "productId"=${productId} FOR UPDATE`;
    const [state]=await tx.$queryRaw`SELECT SUM(m."quantity") AS "entered",
      EXISTS (SELECT 1 FROM "StocktakeLine" sl JOIN "Stocktake" st ON st."id"=sl."stocktakeId" WHERE st."storeId"=${storeId} AND st."status"='FINALIZED'
        AND sl."productId"=${productId} AND sl."countedQuantity" IS NOT NULL AND st."finalizedAt">=MIN(m."createdAt")) AS "counted"
      FROM "StockMovement" m WHERE m."storeId"=${storeId} AND m."sourceId"=${orderId} AND m."productId"=${productId}`;
    const reason=!stock||Number(state.entered)!==entered?'CHANGED':state.counted?'COUNTED':Number(stock.currentStock)<extra?'WOULD_BE_NEGATIVE':null;
    if(reason){skipped.push({orderId,productId,extra,reason,stock:stock?Number(stock.currentStock):null});continue}
    await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"="currentStock"-${extra},"updatedAt"=NOW() WHERE "storeId"=${storeId} AND "productId"=${productId}`;
    await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId","idempotencyKey")
      VALUES (${crypto.randomUUID()},${storeId},${productId},'PURCHASE_PACK_CORRECTION',${-extra},${unitCost},'PURCHASE_ORDER',${orderId},'Η μετατροπή ΚΒ→ΤΜΧ είχε γίνει δύο φορές: αφαίρεση των επιπλέον τεμαχίων',NULL,${`${MARKER}:${orderId}:${productId}`})`;
    fixed.push({orderId,productId,extra,stockAfter:Number(stock.currentStock)-extra});
  }
  for(const item of COSTS){
    const count=await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${item.cost},"updatedAt"=NOW() WHERE "id" LIKE ${`${item.idPrefix}%`} AND "companyId"=${DIADOXOU.companyId} AND "costPrice"=${item.before}`;
    if(count===1)costs.push(item);
  }
  for(const [index,[scope,details]] of [[RIZAREIOU,{fixed,skipped}],[DIADOXOU,{costs}]].entries())
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${`${MARKER}:${index}`},${scope.companyId},${scope.storeId},NULL,${MARKER},'PURCHASE_PACK_UNITS_CORRECTED',${JSON.stringify({...details,reason:'Έγκριση ιδιοκτήτη 25/12/2026.'})}::jsonb)`;
  return {done:false,fixed:fixed.length,skipped:skipped.length,costs:costs.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(fixDoublePacks,{maxWait:5000,timeout:60000});
    console.log(result.done?'Double packs 25/12: already corrected.':`Double packs 25/12: ${result.fixed} corrected, ${result.skipped} skipped, ${result.costs} costs.`);
  }catch(error){console.error('Double packs 25/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
