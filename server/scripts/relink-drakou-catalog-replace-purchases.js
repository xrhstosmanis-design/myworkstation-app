// 26/12/2026, owner «Διόρθωσέ τα»: the catalogue replacement of 19/12 (Δράκου ← Διαδόχου) deleted the old
// products. Seven purchase documents invoiced before it (1/12–17/12) kept lines pointing to deleted products,
// their document lines lost the product and their stock movements cascaded away. Each such line is linked to
// the current card (supplier-code mapping, or the same product by name), the document lines follow, and the
// stock is posted again exactly as an approval would (PURCHASE / SUPPLIER_RETURN), so a later correction or
// reopen of the invoice works. The credit ΠΤΔ26391 1025 also gets its supplier (Δεληδάκη, from myDATA).
// Runs once, all or nothing. Never stops the start.
import crypto from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';
import {lockInvoiceStore} from '../src/lib/invoice-common-draft.js';

export const MARKER='owner-drakou-catalog-replace-purchase-relink-20261226';
export const SCOPE={companyId:'cmw86fj7e000so6g3jiqxwsch',storeId:'cmw86fj7h000uo6g35hfqox8s'};
export const CREDIT_SUPPLIER={orderId:'add9d9d3-87a6-4172-b275-6455b2f8028b',supplierId:'7ebfea09-e768-43d6-b2ed-d693fca8f395'};
// [orderId, lineId, current productId]
export const RELINK=[
  ['17960d35-b238-4a91-8d40-3d31bad634c3','6a311a0e-b0f6-4e6e-8a02-39e188b2bd3f','bc529234-71c4-429d-b1ef-42f60ac6d11d'],
  ['17960d35-b238-4a91-8d40-3d31bad634c3','d42fa4f5-81b3-4a64-b89e-915bb1b7ec50','7bbeb0ac-7f54-4f8c-8d56-aa62f3b67b39'],
  ['17960d35-b238-4a91-8d40-3d31bad634c3','e1e2c7f8-399f-4208-9fb2-e9965feb05ce','116b854c-4550-4099-ac29-5f66f268edb5'],
  ['17960d35-b238-4a91-8d40-3d31bad634c3','ecc35220-028e-4418-b74a-417838736ca1','00e4b65b-e29c-48bb-a779-dc44bd6dce74'],
  ['74479e91-9a43-4d87-97b7-d99b1baf0410','323c8e17-9a5c-498e-a5e0-6ed233cf34cf','3bc00936-04a0-4f7f-a463-0cca4ed2cf28'],
  ['74479e91-9a43-4d87-97b7-d99b1baf0410','bbeaae02-d371-4f5e-af6d-324a4a607d2e','6396a193-98dc-4462-9c76-d34407aecbe4'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','00bf1e09-2b65-4c93-b467-423ff829df6c','8499daeb-0402-4e41-bda9-c77b59f33aea'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','013832a1-f3c1-4f97-ac91-a79d8f246da3','dbb3efef-2d28-4ab3-bf53-e80544883613'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','12046c50-e67d-4d57-a78e-6b5436de86d9','757cd05c-4933-426f-89dd-3a8bae710886'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','2a8201d9-28c6-4dc9-8600-498f9b87ae8e','87a77740-98d9-4505-9c2b-e5946bd874a9'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','2c296dab-6cba-4fd7-9893-a6bc2d3fbc7b','87186ce9-5d58-4d09-bdeb-0b73f4309a4e'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','55f52e9c-b848-4197-9d4c-c4441a23ebc6','4e598ee1-d9a6-47ed-bdb0-faa069b4b1f4'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','56594854-2677-488b-8de7-16aa9f4e69a1','740e465a-57e0-4b87-bd3d-1f811b5f06c8'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','6305bc0b-f5c6-49db-a561-910ae9baaa97','92da960d-13fc-4e55-9e51-b8b2ef0f9e7d'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','66d3fe18-e9c5-4968-a513-070012962357','573b2ca1-1545-48bf-a396-9a5bc0e9cee9'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','82a2f1ef-aaae-4bd1-9cbc-377836cb1529','4d5c9521-976e-478e-b78f-bbc10020afa9'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','941ee831-2d9e-4369-bf74-a0e1fa9dafb0','d60c552e-66f1-494a-9631-f5228f58d005'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','ae36643f-ba52-4b13-9c89-9adf16b906cd','711f2b15-fb87-49a2-a5fb-ee8844bacfbd'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','c5c5bce9-5671-4b6f-8261-2626ea927eca','e8b1d3e1-4917-4d6a-80ef-25b8c3ee072b'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','cf388d36-0a09-453e-87c3-abf13066df34','7a4e0820-2c38-4931-98e2-3e0bc2b3be46'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','d92d52e3-0ed4-4af4-9ade-fbaf055e6802','1bfe7b69-6001-4da3-a183-0dcb37d168bd'],
  ['80f25f7c-0445-4bc1-a63e-f7bd8d5415ef','dbfe2458-89fa-4429-8a6b-0d48bc4e30fc','738733dd-a8c7-45be-b615-0e0c2cc6ac30'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','2b5f3e95-7c0c-4cdf-b627-d344459ea443','ff9c00ab-b5f1-4496-a2db-9badbae15797'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','67316381-b0bd-46f0-be17-106daa138e2b','4edbd2e0-2449-4097-8a1c-3ba994d8a559'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','89711339-f08c-48f9-8b39-62ac9a54f7d8','29782318-335b-49a4-8ad5-f842cd3a61b7'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','8e03afd4-4de2-4a22-bca2-d3030f92cdff','adc6d2f9-3715-4a33-8594-aaada71b479e'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','9d193fc6-d00c-405b-b287-907631d708f1','3236bf08-f854-405e-8ccb-7fb3a3a4fab1'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','c1618fb9-542f-4d8e-bfb2-997eca5fdc52','47f2045f-8714-4e6f-91ce-ec9b3ff11c7a'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','d4905167-d487-4fb1-a167-8e0fade32c9f','8e1aea23-50d2-407a-9545-7bf0018f78a1'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','e906a5c8-1b54-4559-b910-4ca4a750852e','83fca9b5-27bc-48ee-be2a-dc68d9fcaa17'],
  ['ab1a6ccf-cae5-4b8b-91eb-4d715c0b6873','f5fbffe5-e876-4a37-8b2c-4dce90898817','07afe5cc-5af3-4875-b9b2-a5d43ca58139'],
  ['add9d9d3-87a6-4172-b275-6455b2f8028b','b0364ae8-8325-43d6-89d2-b7706c67323d','42bdbc26-2fa6-4b04-9c4f-5fd0e9d0967e'],
  ['c6de6ca3-2de0-4b16-9014-f4148b408e27','cbcc6df2-b93b-46fa-a574-7e525e7b8db6','07afe5cc-5af3-4875-b9b2-a5d43ca58139'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','05cc4141-80d2-4056-b0e0-6a1056926790','757cd05c-4933-426f-89dd-3a8bae710886'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','0b699216-6086-4854-8134-c75e8e7c0c50','c1253e54-9847-466f-a5a1-12ecfcf3b9da'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','1e2fef65-a90d-4333-9ce0-238fc7c0234d','48d21679-07f5-45a5-9985-3cfa29b19be9'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','2204e466-d30f-40a7-86de-ba290510aa3a','87a77740-98d9-4505-9c2b-e5946bd874a9'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','473b4fe7-92f5-42c1-9c70-3e4516a82b20','7a4e0820-2c38-4931-98e2-3e0bc2b3be46'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','4ec96fd7-4d04-4735-b368-f9b65fb1e31c','92da960d-13fc-4e55-9e51-b8b2ef0f9e7d'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','51bf11cd-ee3d-40a0-b21a-a15524854128','ad7385bd-f9ce-43dc-bf32-f5ccc95b6d78'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','704e37f9-284d-4a66-abd2-ca8afaa321d6','282fa15d-d420-433a-a4ed-285a15173ea3'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','7aa4c18d-a298-4948-bdce-ee129df5d10d','573b2ca1-1545-48bf-a396-9a5bc0e9cee9'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','8c1d252d-7b2e-4be5-a034-af01f8f59200','e8b1d3e1-4917-4d6a-80ef-25b8c3ee072b'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','8d4e1315-1534-461b-ad10-6cc270d7b7dc','73870bce-03fd-4eaf-bf05-42d19b21d04c'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','8f116ef7-2ac9-4506-ad28-d60c35ab8673','740e465a-57e0-4b87-bd3d-1f811b5f06c8'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','a06cae6d-23d2-4997-a512-fdc39ee5dd80','738733dd-a8c7-45be-b615-0e0c2cc6ac30'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','afca56ad-7573-4772-8f59-f9637d50585c','41f5c26d-b34f-4d18-9246-b216f593338f'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','bd3eee05-a1b0-429f-a1a8-314c8b591087','ab619d69-3183-4757-937c-b158afcbbaef'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','c488c040-623e-47bc-acb5-83856273e787','58bbe70f-afdf-4917-ba58-c2cf99bdba60'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','d02b9f1d-501d-480e-855b-e6fa30ba81b0','f94a6801-6c80-46ae-b944-450219a514e6'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','d1c38105-acd1-41ef-b0d9-fa7425a40886','2d38535a-26a4-49fb-81e6-16cea40b5d9b'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','d46c7f23-b77f-42b1-b8a2-5bee0745b9c6','91c59236-2214-41f1-9625-3157e01a8ddd'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','e4949321-50f0-4518-984e-8134e0b81874','4b6646e0-38c0-4f25-8203-399a1e11ae3f'],
  ['e08fc020-ab38-45c5-badd-802d2d6eced9','fff8a196-a21a-409a-8d2f-1221be09d552','56420394-2386-407b-8787-c6ff01f99576']
];
const n=v=>Number(v??0),r4=v=>Math.round(v*10000)/10000;

export async function relinkDrakouPurchases(tx){
  const {companyId,storeId}=SCOPE;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='30s'`);
  await lockInvoiceStore(tx,companyId,storeId);
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,orders:0,lines:0};
  const byOrder=new Map();for(const [o,l,p] of RELINK){if(!byOrder.has(o))byOrder.set(o,new Map());byOrder.get(o).set(l,p);}
  const targets=[...new Set(RELINK.map(x=>x[2]))];
  const ok=await tx.$queryRawUnsafe(`SELECT p."id" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=$2 WHERE p."companyId"=$1 AND p."id"=ANY($3::text[])`,companyId,storeId,targets);
  if(ok.length!==targets.length)throw new Error('A target card is missing; nothing was corrected.');
  const report=[];
  for(const [orderId,map] of byOrder){
    const [order]=await tx.$queryRawUnsafe(`SELECT o."id",o."invoiceNumber",o."supplierId",p."purchaseDocumentId" AS posted,d."documentType" AS type,d."status"
      FROM "PurchaseOrder" o JOIN "PurchaseOrderPosting" p ON p."orderId"=o."id" AND p."companyId"=o."companyId"
      JOIN "PurchaseDocument" d ON d."id"=p."purchaseDocumentId"
      WHERE o."id"=$1 AND o."companyId"=$2 AND o."storeId"=$3 AND o."status"='INVOICED' FOR UPDATE OF o`,orderId,companyId,storeId);
    if(!order||order.status!=='APPROVED'||!['INVOICE','CREDIT_NOTE'].includes(order.type))throw new Error(`Order ${orderId} changed; nothing was corrected.`);
    const credit=order.type==='CREDIT_NOTE',sourceType=credit?'CREDIT_NOTE_APPROVAL':'PURCHASE_ORDER',sourceId=credit?order.posted:order.id;
    const moved=await tx.$queryRawUnsafe(`SELECT 1 FROM "StockMovement" WHERE "storeId"=$1 AND "sourceId"=ANY($2::text[]) LIMIT 1`,storeId,[order.id,order.posted]);
    if(moved.length)throw new Error(`Order ${order.invoiceNumber} already has stock; nothing was corrected.`);
    const lines=await tx.$queryRawUnsafe(`SELECT l."id",l."productId",l."description",l."quantity",l."netAmount",l."stockUnitsPerInvoiceUnit",(p."id" IS NOT NULL) AS alive
      FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" WHERE l."orderId"=$1 ORDER BY l."id" FOR UPDATE OF l`,orderId);
    if(lines.some(l=>!l.productId)||lines.some(l=>!l.alive&&!map.has(l.id))||[...map.keys()].some(id=>!lines.find(l=>l.id===id&&!l.alive)))
      throw new Error(`Order ${order.invoiceNumber}: lines changed; nothing was corrected.`);
    const docLines=await tx.$queryRawUnsafe(`SELECT "id","description","quantity","netAmount","productId" FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=$1 FOR UPDATE`,order.posted);
    if(docLines.length!==lines.length)throw new Error(`Order ${order.invoiceNumber}: document lines differ; nothing was corrected.`);
    const used=new Set();
    for(const line of lines){
      const productId=map.get(line.id)||line.productId;
      if(map.has(line.id))await tx.$executeRawUnsafe(`UPDATE "PurchaseOrderLine" SET "productId"=$2,"updatedAt"=NOW() WHERE "id"=$1`,line.id,productId);
      const doc=docLines.find(d=>!used.has(d.id)&&(d.productId===line.productId||!d.productId&&String(d.description).trim()===String(line.description).trim()&&Math.abs(n(d.quantity)-n(line.quantity))<1e-6&&Math.abs(n(d.netAmount)-n(line.netAmount))<0.005));
      if(!doc)throw new Error(`Order ${order.invoiceNumber}: document line for «${line.description}» not found; nothing was corrected.`);
      used.add(doc.id);
      if(doc.productId!==productId)await tx.$executeRawUnsafe(`UPDATE "PurchaseDocumentLine" SET "productId"=$2 WHERE "id"=$1`,doc.id,productId);
      const qty=r4(n(line.quantity)*(n(line.stockUnitsPerInvoiceUnit)||1));
      if(!(qty>0))continue;
      const signed=credit?-qty:qty,cost=r4(n(line.netAmount)/qty);
      await tx.$executeRawUnsafe(`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId")
        VALUES ($1,$2,$3,$4,$5::numeric,$6::numeric,$7,$8,$9,NULL)`,crypto.randomUUID(),storeId,productId,credit?'SUPPLIER_RETURN':'PURCHASE',String(signed),String(cost),sourceType,sourceId,
        `${credit?'Πιστωτικό προμηθευτή':'Οριστικοποίηση αγοράς'} ${order.invoiceNumber} (επανασύνδεση μετά την αντικατάσταση καταλόγου 19/12)`);
      const [sp]=await tx.$queryRawUnsafe(`UPDATE "StoreProduct" SET "currentStock"="currentStock"+$3::numeric,"updatedAt"=NOW() WHERE "storeId"=$1 AND "productId"=$2 RETURNING "id"`,storeId,productId,String(signed));
      if(!sp)throw new Error('Store product not found; nothing was corrected.');
    }
    if(orderId===CREDIT_SUPPLIER.orderId&&!order.supplierId){
      const s=CREDIT_SUPPLIER.supplierId;
      await tx.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "supplierId"=$2,"updatedAt"=NOW() WHERE "id"=$1 AND "supplierId" IS NULL`,orderId,s);
      await tx.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "supplierId"=$2,"updatedAt"=NOW() WHERE "id"=$1 AND "supplierId" IS NULL`,order.posted,s);
      await tx.$executeRawUnsafe(`UPDATE "PurchaseOrderPosting" SET "supplierId"=$2,"updatedAt"=NOW() WHERE "orderId"=$1 AND "supplierId" IS NULL`,orderId,s);
    }
    report.push({orderId,invoiceNumber:order.invoiceNumber,relinked:map.size,lines:lines.length,credit});
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${companyId},${storeId},NULL,${MARKER},'PURCHASE_CATALOG_REPLACE_RELINK',${JSON.stringify({orders:report,reason:'Ιδιοκτήτης 26/12/2026: επανασύνδεση τιμολογίων μετά την αντικατάσταση καταλόγου 19/12 και καταχώριση αποθέματος.'})}::jsonb)`;
  return {done:false,orders:report.length,lines:RELINK.length};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(relinkDrakouPurchases,{maxWait:5000,timeout:60000});
    console.log(result.done?'Δράκου relink 26/12: already done.':`Δράκου relink 26/12: ${result.orders} orders, ${result.lines} lines.`);
  }catch(error){console.error('Δράκου relink 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
