import {randomUUID} from 'node:crypto';
// SupplierProductLink is unique per company/supplier/product. Coalesce only
// compatible codes; retain redundant source rows as inactive historical links.
export const supplierMergeCode=value=>String(value??'').trim().toLocaleUpperCase('el-GR').replace(/\s+/g,'');
export function inventorySupplierMergePlan(links,targetId){
 const groups=new Map();
 for(const link of links){const group=groups.get(link.supplierId)||[];group.push(link);groups.set(link.supplierId,group);}
 return [...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([supplierId,group])=>{
  const sorted=[...group].sort((a,b)=>a.id.localeCompare(b.id));
  const keeper=sorted.find(row=>row.productId===targetId)||sorted[0];
  const codes=[...new Set(sorted.map(row=>supplierMergeCode(row.supplierCode)).filter(Boolean))].sort();
  const codeSource=supplierMergeCode(keeper.supplierCode)?keeper:sorted.find(row=>supplierMergeCode(row.supplierCode));
  return {supplierId,keepId:keeper.id,archiveIds:sorted.filter(row=>row.id!==keeper.id).map(row=>row.id),supplierCode:codeSource?.supplierCode??null,active:sorted.some(row=>row.active===true),codes};
 });
}
export async function applyInventorySupplierMerge(tx,companyId,targetId,plan){
 for(const group of plan){
  if(group.codes.length>1&&group.codesKept!==true)throw Object.assign(new Error('Διαφορετικοί κωδικοί στον ίδιο προμηθευτή. Απαιτείται έλεγχος αντιστοίχισης.'),{status:409});
  if(group.archiveIds.length)await tx.$executeRaw`UPDATE "SupplierProductLink" SET "active"=false,"updatedAt"=NOW()
   WHERE "companyId"=${companyId} AND "supplierId"=${group.supplierId} AND "id"=ANY(${group.archiveIds}::text[])`;
  await tx.$executeRaw`UPDATE "SupplierProductLink" SET "productId"=${targetId},"supplierCode"=${group.supplierCode},"active"=${group.active},"updatedAt"=NOW()
   WHERE "companyId"=${companyId} AND "supplierId"=${group.supplierId} AND "id"=${group.keepId}`;
 }
}
// The link row holds one code per supplier/product, but SupplierProductMapping holds every code. Two different codes
// lose nothing when each has its permanent mapping; a missing one is taken from the last posted purchase line of the
// same card and code. A code with neither still needs review.
export async function keepInventorySupplierCodes(tx,companyId,storeId,productIds,links,plan){
 const inserts=[];
 for(const group of plan){
  if(group.codes.length<2)continue;
  const mapped=await tx.$queryRaw`SELECT "supplierItemCode" FROM "SupplierProductMapping"
   WHERE "companyId"=${companyId} AND "supplierId"=${group.supplierId} AND "productId"=ANY(${productIds}::text[])`;
  const known=new Set(mapped.map(row=>supplierMergeCode(row.supplierItemCode))),found=[];
  for(const code of group.codes){
   if(known.has(code))continue;
   const owners=links.filter(row=>row.supplierId===group.supplierId&&supplierMergeCode(row.supplierCode)===code);
   const [line]=await tx.$queryRaw`SELECT l."supplierCode",l."description",l."unitCost",CASE WHEN l."invoiceUnit"='PACKAGE' THEN l."stockUnitsPerInvoiceUnit" ELSE 1 END AS "units"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."supplierId"=${group.supplierId} AND o."status" IN ('FINAL','INVOICED')
     AND l."productId"=ANY(${owners.map(row=>row.productId)}::text[]) AND TRIM(l."supplierCode")=ANY(${owners.map(row=>row.supplierCode.trim())}::text[])
     AND l."stockUnitsPerInvoiceUnit">0
    ORDER BY o."createdAt" DESC,l."id" LIMIT 1`;
   if(!line)break;
   found.push({supplierId:group.supplierId,code:line.supplierCode.trim(),units:Number(line.units),description:line.description,unitCost:Number(line.unitCost)});
   known.add(code);
  }
  if(group.codes.every(code=>known.has(code))){group.codesKept=true;inserts.push(...found);}
 }
 return inserts;
}
export async function insertInventorySupplierCodes(tx,companyId,targetId,userId,inserts){
 for(const item of inserts)await tx.$executeRaw`INSERT INTO "SupplierProductMapping" ("id","companyId","supplierId","supplierItemCode","productId","lastDescription","unitsPerPackage","lastUnitCost","usageCount","confirmedByUserId")
  VALUES (${randomUUID()},${companyId},${item.supplierId},${item.code},${targetId},${item.description},${item.units},${item.unitCost},0,${userId})
  ON CONFLICT ("companyId","supplierId","supplierItemCode") DO NOTHING`;
}
