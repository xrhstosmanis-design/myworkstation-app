import {randomUUID,createHash} from 'node:crypto';
import {z} from 'zod';
import {resolveProductCardVat} from './product-card-vat.js';
import {inventorySupplierMergePlan,applyInventorySupplierMerge,keepInventorySupplierCodes,insertInventorySupplierCodes} from './inventory-supplier-merge.js';
import {cleanCardBarcodes} from './product-barcode-codes.js';
import {remapMergedPosButtons} from './inventory-merge-pos-layout.js';
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const selection=z.object({storeId:z.string().min(1),productIds:z.array(z.string().min(1)).min(2).max(4),targetId:z.string().min(1)});
const blockerDetailLimit=20;
// A cold database cache must not turn a valid merge into an internal error.
const mergeTransaction={maxWait:10000,timeout:25000};
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function access(user,body,scope){const operatorAllowed=user?.tokenType==='STORE_OPERATOR'&&scope?.kind==='POS_INVENTORY'&&scope.capabilities.merge===true&&scope.actorId===user.id&&scope.companyId===user.companyId&&scope.storeId===body.storeId;
 if(!user?.companyId||(!operatorAllowed&&(user.tokenType==='STORE_OPERATOR'||!['OWNER','SUPER_ADMIN'].includes(user.role)))||(user.storeId&&user.storeId!==body.storeId))fail('Δεν επιτρέπεται η συγχώνευση στο κατάστημα.',403);if(new Set(body.productIds).size!==body.productIds.length||!body.productIds.includes(body.targetId))fail('Επίλεξε 2–4 διαφορετικά είδη και ποιο θα κρατηθεί.',400)}

/** A posted POS source remains historical evidence, not unfinished stock work.
 * Require reciprocal identity and the actual approved posting; status alone
 * must never turn a genuine draft into an eligible merge.
 */
export async function pendingInventoryPurchaseDocuments(tx,companyId,storeId,productIds){
 return tx.$queryRaw`SELECT DISTINCT d."id",l."productId",NULLIF(to_jsonb(d)->>'documentNumber','') AS "number"
 FROM "PurchaseDocumentLine" l
 JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
 WHERE d."companyId"=${companyId} AND d."storeId"=${storeId}
  AND d."status"='DRAFT' AND l."productId"=ANY(${productIds}::text[])
  AND NOT EXISTS (
   SELECT 1 FROM "PurchaseOrder" o
   JOIN "PurchaseOrderPosting" posting ON posting."orderId"=o."id" AND posting."companyId"=o."companyId"
   JOIN "PurchaseDocument" approved ON approved."id"=posting."purchaseDocumentId"
    AND approved."companyId"=o."companyId" AND approved."storeId"=o."storeId" AND approved."status"='APPROVED'
   WHERE o."id"=d."purchaseOrderId" AND o."sourceDocumentId"=d."id"
    AND o."companyId"=d."companyId" AND o."storeId"=d."storeId"
    AND d."sourceType"='POS_OCR_DRAFT' AND o."sourceType"='POS_OCR_DRAFT'
    AND o."status" IN ('FINAL','INVOICED')
  ) ORDER BY d."id",l."productId" LIMIT ${blockerDetailLimit+1}`;
}

async function preview(tx,user,body){
 const company=user.companyId,ids=[...body.productIds].sort();
 if(!await tx.store.findFirst({where:{id:body.storeId,companyId:company,active:true},select:{id:true}}))fail('Μη έγκυρο κατάστημα.',403);
 const rows=await tx.$queryRaw`SELECT p."id",p."name",p."sku",p."unit",p."vatDepartmentId",p."vatRate",p."costPrice",p."trackStock",p."isSet",p."isRecipe",p."eDeliveryEnabled",p."efoodEnabled",p."woltEnabled",p."updatedAt",sp."updatedAt" AS "storeUpdatedAt",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice",sp."currentStock" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${body.storeId} WHERE p."companyId"=${company} AND p."id"=ANY(${ids}::text[]) AND p."active"=true AND sp."active"=true ORDER BY p."id" FOR UPDATE OF p,sp`;
 if(rows.length!==ids.length)fail('Η επιλογή άλλαξε ή περιέχει ανενεργό είδος. Ανανέωσε.');
 const target=rows.find(r=>r.id===body.targetId),blockers=[],blockerDetails=[];
 function addBlockerDetails(message,kind,entries){
  if(!entries.length)return;
  blockers.push(message);
  blockerDetails.push({message,kind,entries:entries.slice(0,blockerDetailLimit),hasMore:entries.length>blockerDetailLimit});
 }
 const department=target.vatDepartmentId?await resolveProductCardVat(tx,company,target.vatDepartmentId,Number(target.vatRate)):null;
 if(!department)blockers.push('Συμπλήρωσε πρώτα ενεργό Τμήμα ΦΠΑ στο είδος που κρατάς.');
 if(rows.some(r=>r.unit!==target.unit||Number(r.vatRate)!==Number(target.vatRate)||(r.vatDepartmentId&&r.vatDepartmentId!==target.vatDepartmentId)))blockers.push('Τα είδη πρέπει να έχουν ίδια μονάδα και συμβατό Τμήμα ΦΠΑ.');
 if(rows.some(r=>r.trackStock!==target.trackStock||r.isSet||r.isRecipe||r.eDeliveryEnabled||r.efoodEnabled||r.woltEnabled))blockers.push('Δεν υποστηρίζονται διαφορετική παρακολούθηση stock, SET, συνταγές ή είδη delivery.');
 const others=await tx.$queryRaw`SELECT "productId","storeId" FROM "StoreProduct" WHERE "productId"=ANY(${ids}::text[]) AND "storeId"<>${body.storeId}`;
 if(others.length)blockers.push('Υπάρχει σύνδεση με άλλο κατάστημα. Η συγχώνευση αυτής της επιλογής χρειάζεται κεντρικό έλεγχο.');
 const composition=await tx.$queryRaw`SELECT "id" FROM "ProductSetItem" WHERE "companyId"=${company} AND ("productId"=ANY(${ids}::text[]) OR "relatedProductId"=ANY(${ids}::text[])) UNION ALL SELECT "id" FROM "PreparationRecipeLine" WHERE "companyId"=${company} AND ("productId"=ANY(${ids}::text[]) OR "ingredientProductId"=ANY(${ids}::text[]))`;
 if(composition.length)blockers.push('Υπάρχει σύνθεση ή συνταγή που χρησιμοποιεί επιλεγμένο είδος.');
 if((await tx.$queryRaw`SELECT to_regclass('"StoreCategoryCompanion"')::text AS "tableName"`)[0]?.tableName&&(await tx.$queryRaw`SELECT "categoryId" FROM "StoreCategoryCompanion" WHERE "companyId"=${company} AND "relatedProductId"=ANY(${ids}::text[]) LIMIT 1`).length)blockers.push('Επιλεγμένο είδος μπαίνει αυτόματα μαζί με τα είδη μιας κατηγορίας. Άλλαξε πρώτα τη ρύθμιση της κατηγορίας.');
 // Open shifts are normal in 24-hour stores; only selected-product work blocks.
 if((await tx.$queryRaw`SELECT l."id" FROM "StocktakeLine" l JOIN "Stocktake" s ON s."id"=l."stocktakeId" WHERE s."companyId"=${company} AND s."storeId"=${body.storeId} AND s."status"='DRAFT' AND l."productId"=ANY(${ids}::text[]) LIMIT 1`).length)blockers.push('Υπάρχει ανοικτή απογραφή με επιλεγμένο είδος.');
 const drafts=await pendingInventoryPurchaseDocuments(tx,company,body.storeId,ids);
 addBlockerDetails('Υπάρχει πρόχειρο παραστατικό με επιλεγμένο είδος.','PURCHASE_DRAFT',drafts);
 const orders=await tx.$queryRaw`
  SELECT DISTINCT o."id",l."productId",COALESCE(NULLIF(to_jsonb(o)->>'invoiceNumber',''),NULLIF(to_jsonb(o)->>'documentNumber','')) AS "number"
  FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
  WHERE o."companyId"=${company} AND o."storeId"=${body.storeId}
    AND o."status" NOT IN ('FINAL','INVOICED','CANCELLED') AND l."productId"=ANY(${ids}::text[])
  ORDER BY o."id",l."productId" LIMIT ${blockerDetailLimit+1}`;
 addBlockerDetails('Υπάρχει ανοικτή παραγγελία με επιλεγμένο είδος.','PURCHASE_ORDER',orders);
 const barcodes=await tx.$queryRaw`SELECT "id","productId","barcode","unitMultiplier","salePrice","updatedAt" FROM "ProductBarcode" WHERE "productId"=ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
 if(barcodes.some(b=>Number(b.unitMultiplier)!==1))blockers.push('Υπάρχει barcode συσκευασίας. Απαιτείται έλεγχος μετατροπής μονάδων.');
 if(new Set(barcodes.map(b=>b.barcode)).size!==barcodes.length)blockers.push('Υπάρχουν ίδια barcode σε διαφορετικές καρτέλες. Διόρθωσέ τα πρώτα.');
 const foreignBarcodes=barcodes.length?await tx.$queryRaw`SELECT pb."id" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${company} AND NOT (p."id"=ANY(${ids}::text[])) AND pb."barcode"=ANY(${barcodes.map(b=>b.barcode)}::text[]) LIMIT 1`:[];
 if(foreignBarcodes.length)blockers.push('Barcode χρησιμοποιείται σε τρίτη καρτέλα.');
 const suppliers=await tx.$queryRaw`SELECT "id","productId","supplierId","supplierCode","active","updatedAt" FROM "SupplierProductLink" WHERE "companyId"=${company} AND "productId"=ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
 const supplierPlan=inventorySupplierMergePlan(suppliers,body.targetId);
 const supplierCodeInserts=await keepInventorySupplierCodes(tx,company,body.storeId,ids,suppliers,supplierPlan);
 const conflictingSupplierIds=supplierPlan.filter(group=>group.codes.length>1&&!group.codesKept).map(group=>group.supplierId);
 if(conflictingSupplierIds.length){
  const names=await tx.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "companyId"=${company} AND "id"=ANY(${conflictingSupplierIds}::text[])`;
  const nameById=new Map(names.map(row=>[row.id,row.name]));
  const conflictingIds=new Set(conflictingSupplierIds);
  addBlockerDetails('Υπάρχουν διαφορετικοί κωδικοί στον ίδιο προμηθευτή. Απαιτείται έλεγχος αντιστοίχισης.','SUPPLIER_CODE',
   suppliers.filter(row=>conflictingIds.has(row.supplierId)&&row.supplierCode?.trim()).map(row=>({
    id:row.id,productId:row.productId,supplier:nameById.get(row.supplierId)||row.supplierId,code:row.supplierCode
   })));
 }
 const conflictingSupplierCodes=await tx.$queryRaw`SELECT m."id" FROM "SupplierProductMapping" m
 JOIN "SupplierProductLink" link ON link."companyId"=m."companyId" AND link."supplierId"=m."supplierId"
  AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(link."supplierCode",'')),'[[:space:]]+','','g'))=UPPER(REGEXP_REPLACE(TRIM(m."supplierItemCode"),'[[:space:]]+','','g'))
 WHERE link."companyId"=${company} AND link."productId"=ANY(${ids}::text[])
  AND NULLIF(TRIM(link."supplierCode"),'') IS NOT NULL AND NOT(m."productId"=ANY(${ids}::text[]))
 LIMIT 1 FOR UPDATE OF m`;
 if(conflictingSupplierCodes.length)blockers.push('Κωδικός προμηθευτή αντιστοιχεί σε τρίτη καρτέλα. Απαιτείται έλεγχος αντιστοίχισης.');
 const mappings=await tx.$queryRaw`SELECT "id","productId","supplierId","supplierItemCode","updatedAt" FROM "SupplierProductMapping" WHERE "companyId"=${company} AND "productId"=ANY(${ids}::text[]) ORDER BY "id" FOR UPDATE`;
 if((await tx.$queryRaw`SELECT l."id" FROM "OnlineOrderLine" l JOIN "OnlineOrder" o ON o."id"=l."orderId" WHERE o."companyId"=${company} AND o."storeId"=${body.storeId} AND o."status" NOT IN ('DELIVERED','CANCELLED') AND l."productId"=ANY(${ids}::text[]) LIMIT 1`).length)blockers.push('Υπάρχει ανοικτή online παραγγελία με επιλεγμένο είδος.');
 if((await tx.$queryRaw`SELECT to_regclass('"TableOrder"')::text AS "tableName"`)[0]?.tableName&&(await tx.$queryRaw`SELECT l."id" FROM "TableOrderLine" l JOIN "TableOrder" o ON o."id"=l."orderId" WHERE o."companyId"=${company} AND o."storeId"=${body.storeId} AND o."status" NOT IN ('PAID','CANCELLED') AND l."productId"=ANY(${ids}::text[]) LIMIT 1`).length)blockers.push('Υπάρχει ανοικτή παραγγελία τραπεζιού με επιλεγμένο είδος.');
 if((await tx.$queryRaw`SELECT "productId" FROM "StoreBakedBalance" WHERE "companyId"=${company} AND "storeId"=${body.storeId} AND "productId"=ANY(${ids}::text[]) AND "enabled"=true LIMIT 1`).length)blockers.push('Υπάρχει ενεργή διαχείριση ψημένων ειδών.');
 // Name the open statuses (the table's CHECK constraint lists every status) so
 // the ("storeId","status","createdAt") index is used. NOT IN read the store's
 // whole receipt history: up to 28 seconds from disk.
 if((await tx.$queryRaw`SELECT to_regclass('"RbsCapDriverV1Request"')::text AS "tableName"`)[0]?.tableName&&(await tx.$queryRaw`SELECT r."id" FROM "RbsCapDriverV1Request" r WHERE r."companyId"=${company} AND r."storeId"=${body.storeId} AND r."status" IN ('PREPARED','CLAIMED','DISPATCHED','OPERATOR_CONFIRMED','REQUIRES_CHECK') AND EXISTS (SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(r."checkoutJson"->'items')='array' THEN r."checkoutJson"->'items' ELSE '[]'::jsonb END || CASE WHEN jsonb_typeof(r."checkoutJson"->'resolvedItems')='array' THEN r."checkoutJson"->'resolvedItems' ELSE '[]'::jsonb END) item WHERE item->>'productId'=ANY(${ids}::text[])) LIMIT 1`).length)blockers.push('Εκκρεμεί πληρωμή ή έκδοση απόδειξης για επιλεγμένο είδος. Ολοκλήρωσε πρώτα τη συναλλαγή.');
 const stock=rows.reduce((sum,r)=>sum+Number(r.currentStock||0),0);
 if(!Number.isFinite(stock))fail('Μη έγκυρο απόθεμα.');
 const state={storeId:body.storeId,targetId:body.targetId,rows,barcodes,suppliers,supplierPlan,supplierCodeInserts,mappings,blockers};
 return {rows:rows.map(r=>({...r,salePrice:Number(r.salePrice),currentStock:Number(r.currentStock||0),vatRate:Number(r.vatRate)})),barcodes:barcodes.map(b=>({barcode:b.barcode,productId:b.productId,salePrice:b.salePrice==null?null:Number(b.salePrice)})),targetId:target.id,combinedStock:stock,blockers,blockerDetails,previewHash:hash(state),state};
}
export async function previewInventoryMerge(db,user,input,scope){const body=selection.strict().parse(input);access(user,body,scope);return db.$transaction(async tx=>{const {state,...result}=await preview(tx,user,body);return result},mergeTransaction)}
async function serializable(db,operation){
 for(let attempt=0;;attempt++){
  try{return await db.$transaction(operation,{...mergeTransaction,isolationLevel:'Serializable'})}
  catch(error){if(attempt>=2||!(error.code==='P2034'||error.code==='P2010'&&['40001','40P01'].includes(error.meta?.code)))throw error;}
 }
}
export async function confirmInventoryMerge(db,user,input,scope){
 const body=selection.extend({requestId:z.string().uuid(),previewHash:z.string().length(64),confirm:z.literal(true),reason:z.string().trim().min(3).max(300)}).strict().parse(input);access(user,body,scope);
 const fingerprint=hash({...body,productIds:[...body.productIds].sort()});
 return serializable(db,async tx=>{
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.companyId+':product-sku'}))`;
  const previous=(await tx.$queryRaw`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=${user.companyId} AND "storeId"=${body.storeId} AND "eventType"='INVENTORY_PRODUCT_MERGE' AND "details"->>'requestId'=${body.requestId} LIMIT 1`)[0];
  if(previous){if(previous.details.fingerprint!==fingerprint||previous.details.actorId!==user.id)fail('Το αίτημα συγχώνευσης έχει διαφορετικά στοιχεία.');return {...previous.details.result,idempotent:true};}
  const p=await preview(tx,user,body);
  if(p.blockers.length)fail(p.blockers.join(' '));
  if(p.previewHash!==body.previewHash)fail('Τα στοιχεία άλλαξαν. Άνοιξε ξανά την προεπισκόπηση.');
  const sources=p.state.rows.filter(r=>r.id!==body.targetId),sourceIds=sources.map(r=>r.id),mergeId=randomUUID();
  for(const source of sources){
   const quantity=Number(source.currentStock||0);
   await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"=0,"active"=false,"updatedAt"=NOW() WHERE "storeId"=${body.storeId} AND "productId"=${source.id}`;
   await tx.$executeRaw`UPDATE "Product" SET "active"=false,"updatedAt"=NOW() WHERE "companyId"=${user.companyId} AND "id"=${source.id}`;
   if(quantity!==0){
    await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${randomUUID()},${body.storeId},${source.id},'ADJUSTMENT',${-quantity},${Number(source.costPrice||0)},'PRODUCT_MERGE',${mergeId+":"+source.id},${body.reason},${user.tokenType==='STORE_OPERATOR'?null:user.id})`;
    await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${randomUUID()},${body.storeId},${body.targetId},'ADJUSTMENT',${quantity},${Number(source.costPrice||0)},'PRODUCT_MERGE',${mergeId+":"+source.id},${body.reason},${user.tokenType==='STORE_OPERATOR'?null:user.id})`;
   }
  }
  await tx.$executeRaw`UPDATE "StoreProduct" SET "currentStock"=${p.combinedStock},"updatedAt"=NOW() WHERE "storeId"=${body.storeId} AND "productId"=${body.targetId}`;
  await tx.$executeRaw`UPDATE "ProductBarcode" SET "productId"=${body.targetId},"updatedAt"=NOW() WHERE "productId"=ANY(${sourceIds}::text[])`;
  await cleanCardBarcodes(tx,user.companyId,body.targetId);
  await applyInventorySupplierMerge(tx,user.companyId,body.targetId,p.state.supplierPlan);
  await insertInventorySupplierCodes(tx,user.companyId,body.targetId,user.id,p.state.supplierCodeInserts);
  await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "productId"=${body.targetId},"updatedAt"=NOW() WHERE "companyId"=${user.companyId} AND "productId"=ANY(${sourceIds}::text[])`;
  // Τα πλήκτρα του POS ακολουθούν το είδος που μένει.
  const posButtonsUpdated=await remapMergedPosButtons(tx,user.companyId,body.storeId,user.id,sources,p.state.rows.find(r=>r.id===body.targetId));
  const result={ok:true,posButtonsUpdated,targetId:body.targetId,merged:sourceIds.length,combinedStock:p.combinedStock,mergeId};
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${randomUUID()},${user.companyId},${body.storeId},${user.id},${user.id},'INVENTORY_PRODUCT_MERGE',${JSON.stringify({requestId:body.requestId,fingerprint,actorId:user.id,sourceIds,reason:body.reason,before:p.state,result,historyPreserved:true})}::jsonb)`;
  return result;
 });
}
