// 26/12/2026, owner approval: six October/November invoices of Διαδόχου, entered today without stock, replaced the current
// product costs with the old ones. Each cost returns to its value before that entry, only while it is still exactly the
// value those invoices wrote. The six posted documents also take the invoice date instead of the entry date, so reports do
// not read them as the latest purchase. Runs once. A problem is logged and never stops the start. Stock, prices and invoices stay.
import {PrismaClient} from '@prisma/client';
import {pathToFileURL} from 'node:url';

export const MARKER='diadoxou-old-invoice-costs-20261226';
export const SCOPE={companyId:'cmulmjjoa000oqlbfyi0h53ju',storeId:'cmulmjjoc000qqlbf2bn2ifj0'};
export const INVOICES=['405f64b2-96ad-4c86-b3fa-326a57fc4596','a45f85ed-246e-46df-8ed2-5daba19c339c','dc3732b4-5582-4858-b94c-3738dab38b0f',
  '7d55a7ef-ecff-4fbd-a55f-55954137c3b4','7c8080ac-6a4c-4c3a-8c9f-f86767665ce9','1aea2baa-fece-468f-8650-db6336c1bf81'];
// [product, cost written by the old invoices, cost before them] per piece, without VAT.
export const COSTS=[
  ["098889e2-4c08-40f4-adb9-b89bc1585961",0.518333,0.545],
  ["0b1f4759-b7ac-425c-bb2c-e1f49ad0d8dc",1.7025,1.79],
  ["0b7f90d3-0686-4dbd-995e-55d8e2d132fc",1.335,1.333333],
  ["18cddef0-d119-40d3-af82-7a3ffcbf679d",1.13,1.19],
  ["21f34a23-723f-4412-a768-4f7addf6991d",1.495,1.76],
  ["26ab961b-093a-4d0b-ad95-1d9eea7b3444",1.037917,1.040833],
  ["28f33105-f665-4df6-9b97-4268a79a8a5b",1.8925,1.99],
  ["2b9c2e00-4110-4a98-9ddf-b0e88a4e4f7d",1.106667,1.04],
  ["306c1837-ffc2-453b-ac60-3c1ccc1fbe0b",0.551667,0.58],
  ["31229d4a-3e70-4de1-9999-148604e34dc6",0.518333,0.545],
  ["36323545-04ea-4888-919d-fb172220fa7f",1.335,1.57],
  ["45f43705-15b2-4128-8d3a-bba085861ea3",0.44,0.45],
  ["5072b7a5-433c-424b-9445-55e96385f909",0.44,0.45],
  ["54ebed20-eb5e-4535-8242-c0b6cfe1fc7b",0.483333,0.506667],
  ["55d52586-1388-4873-bf70-7bd1e2256660",0.535,0.58],
  ["60ba086e-31d1-494e-bf04-afd32fd761f0",0.44,0.52],
  ["628cd53a-36e7-4674-b5c7-4bd825b9beef",0.518333,0.545],
  ["62c5684c-9fd4-426d-be6c-4d306a917450",0.701667,0.733333],
  ["64f4ea2a-6b6b-42ed-8fa3-0533fd4172a0",1.605,1.69],
  ["6696ec7f-585e-4adc-8a7b-9a4dd913e9b7",1.083333,1.14],
  ["6c2920b1-1ace-48ac-aa45-4df9b9157f26",0.551667,0.58],
  ["716bc1a4-b557-447a-8a09-de7ed4d15127",0.563333,0.590417],
  ["741aa3be-f0ee-40fc-b921-dc9dbd015983",3.231667,3.48375],
  ["7667d8a8-d969-4a2a-9f56-86d6316354b2",0.75,0.83],
  ["78e70b7a-2667-4cc9-9a64-ff4ad27474dc",0.95,0.9],
  ["81d6361c-fba4-4f5d-b886-0b29060a622b",1.89,1.99],
  ["85359961-2d9c-4e45-a8bc-cee8a9a5d997",0.723889,0.755],
  ["981fe5ee-23b3-47b9-8a8c-4088ec53cd4a",0.44,0.45],
  ["9e9edd6f-9e69-4b93-9226-be60a3b30fb7",1.27375,1.2725],
  ["a3adc4bb-fc29-4a0f-9e48-9ba2d07ccab5",0.563333,0.590417],
  ["ab8a89b5-4e1b-4380-9c48-d3ca557cdd7c",0.679167,0.67875],
  ["afca6e65-02a6-4e5f-9b52-b5afe2cb55af",0.44,0.52],
  ["b624242b-b8d1-4f70-9f6f-c275fc005766",1.196667,1.276667],
  ["b9fcff1c-66ab-44b0-ba53-50b25fbbafcc",0.888333,2.412941],
  ["ba453cff-c4db-4c3f-a317-cb9b73c7292a",0.449167,0.449583],
  ["ba9cd760-1ccb-4a20-a33f-3306b90bc674",0.568333,0.590833],
  ["badcf76d-ad88-4d19-b32e-6b58adf2462a",0.82125,0.820833],
  ["be75a357-e73f-4aee-86b6-315566ef5008",0.75,0.83],
  ["c0cb64ca-106a-4d45-8bfe-b731366f71c0",0.715,0.8375],
  ["c363696e-8e5b-4d75-bd56-db03efafc80a",0.698056,0.8],
  ["c8bd36e6-08a4-4e8c-83cc-0dd023a1bedc",0.928611,1.156667],
  ["cbf3c923-dab8-42dd-bc60-e83579290832",2.46,2.59],
  ["cdf90dfd-5f0f-432e-9f3e-3e09913873db",1.106667,1.1067],
  ["d4aa5504-3dbb-4839-87ce-0e8904212989",0.733333,0.755],
  ["de855a22-c20a-4c19-83ac-ec5a43857a1d",1.605,1.69],
  ["e1b4688d-040b-4a4e-85dd-301b2b7e4eca",2.42,3.11],
  ["e4cd0541-57ac-46bb-880c-3dc490432858",0.999583,1.243333],
  ["f8688fc3-966a-4766-a12c-d80b6fadf8aa",1.057083,1.391667],
  ["fcff7c02-2a7d-4d7e-a2e3-4b7337c8427b",1.189167,1.185833]
];

export async function restoreDiadoxouCosts(tx){
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout='5s'`);
  await tx.$executeRawUnsafe(`SET LOCAL statement_timeout='15s'`);
  await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${MARKER},0))`;
  if((await tx.$queryRaw`SELECT "id" FROM "StoreOperatorAudit" WHERE "id"=${MARKER} LIMIT 1`)[0])return {done:true,restored:0,dated:0};
  const products=[];
  for(const [productId,wrong,cost] of COSTS){
    const changed=await tx.$executeRaw`UPDATE "Product" SET "costPrice"=${cost},"updatedAt"=NOW()
      WHERE "id"=${productId} AND "companyId"=${SCOPE.companyId} AND ROUND("costPrice"::numeric,6)=${wrong}::numeric`;
    if(changed===1)products.push({productId,costBefore:wrong,costAfter:cost});
  }
  let dated=0;
  for(const orderId of INVOICES)dated+=await tx.$executeRaw`UPDATE "PurchaseDocument" posted SET "documentDate"=source."documentDate","updatedAt"=NOW()
    FROM "PurchaseOrder" o JOIN "PurchaseDocument" source ON source."id"=o."sourceDocumentId" AND source."companyId"=o."companyId"
    WHERE posted."id"=${orderId} AND o."id"=posted."id" AND o."companyId"=${SCOPE.companyId} AND posted."companyId"=o."companyId"
      AND o."storeId"=${SCOPE.storeId} AND o."status"='INVOICED' AND source."documentDate" IS NOT NULL AND posted."documentDate">=DATE '2026-12-26'`;
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${MARKER},${SCOPE.companyId},${SCOPE.storeId},NULL,${MARKER},'PRODUCT_COST_RESTORED',${JSON.stringify({products,invoices:INVOICES,invoicesDated:dated,reason:'Έγκριση ιδιοκτήτη 26/12/2026: παλιά τιμολόγια είχαν αντικαταστήσει το τρέχον κόστος.',stockChanged:false})}::jsonb)`;
  return {done:false,restored:products.length,dated};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const prisma=new PrismaClient();
  try{
    const result=await prisma.$transaction(restoreDiadoxouCosts,{maxWait:5000,timeout:30000});
    console.log(result.done?'Diadoxou costs 26/12: already restored.':`Diadoxou costs 26/12: ${result.restored} restored, ${result.dated} invoice dates.`);
  }catch(error){console.error('Diadoxou costs 26/12 skipped:',error?.message||error)}
  finally{try{await prisma.$disconnect()}catch{}}
}
