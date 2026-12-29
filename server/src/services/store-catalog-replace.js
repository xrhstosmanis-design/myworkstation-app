// Super Admin: replace a destination store's whole catalogue with the active
// catalogue of a source store that belongs to a different company.
//
// Owner decisions (18/12/2026, Δράκου ← Διαδόχου):
// - the destination company's products are deleted permanently; a product that
//   the database refuses to delete (RESTRICT/NO ACTION reference) is archived
//   instead: inactive, without SKU/barcodes, unlinked from the POS;
// - VAT departments always come from the destination company and are matched
//   by legacy Kiosk VAT code (never by rate alone, because several departments
//   share 0% and 24%); any product without an exact match blocks the commit;
// - the destination store keeps its previous sale price where the same barcode
//   existed there; otherwise the source price is used;
// - the new store stock starts at 0 (stocktake afterwards).
//
// The preview is read-only. The commit recomputes the plan inside one
// transaction, requires the preview token to match and stores an audit row
// with a JSON snapshot of every deleted product before deleting anything.
import crypto from "node:crypto";

export class CatalogReplaceError extends Error{
  constructor(message,status=409,details=null){super(message);this.status=status;this.details=details;}
}

const OPTIONAL_PRODUCT_COLUMNS=["description","isService","freeSalePrice","allowDiscount","allowPosPriceChange",
  "negativeStockWarning","capacity","minOrderQuantity","staffPrice"];
const num=value=>value===null||value===undefined||value===""?null:Number(value);
const money=value=>{const n=num(value);return n===null||!Number.isFinite(n)?null:Math.round(n*10000)/10000;};
const code=value=>{const text=String(value??"").trim();return text===""?null:text;};
const sameRate=(a,b)=>Math.abs(Number(a)-Number(b))<0.0005;
const q=(db,sql,...params)=>db.$queryRawUnsafe(sql,...params);
const x=(db,sql,...params)=>db.$executeRawUnsafe(sql,...params);
const quoteIdent=name=>`"${String(name).replaceAll('"','""')}"`;

// Audits use the reviewed internal relation of the catalogue transfer: a new
// relation would be refused by the lifecycle relation check at deploy.
export const catalogReplaceAuditDDL=`CREATE TABLE IF NOT EXISTS "PlatformStoreCatalogTransferAudit" (
  "id" TEXT PRIMARY KEY,"actorId" TEXT,"companyId" TEXT NOT NULL,"sourceStoreId" TEXT NOT NULL,
  "destinationStoreId" TEXT NOT NULL,"productIdsJson" JSONB NOT NULL,"createdCount" INTEGER NOT NULL DEFAULT 0,
  "updatedCount" INTEGER NOT NULL DEFAULT 0,"excludedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`;

async function columns(db,table){
  const rows=await q(db,`SELECT column_name AS name FROM information_schema.columns
    WHERE table_schema=current_schema() AND table_name=$1`,table);
  return new Set(rows.map(row=>row.name));
}

// Every foreign key that would make a DELETE of "Product" fail.
export async function blockingProductIds(db,productIds){
  if(!productIds.length)return new Map();
  const refs=await q(db,`SELECT c.conrelid::regclass::text AS tbl,quote_ident(a.attname) AS col
    FROM pg_constraint c
    CROSS JOIN LATERAL unnest(c.conkey,c.confkey) AS k(con,conf)
    JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.con
    JOIN pg_attribute fa ON fa.attrelid=c.confrelid AND fa.attnum=k.conf
    WHERE c.contype='f' AND c.confrelid=to_regclass('"Product"') AND fa.attname='id'
      AND c.confdeltype IN ('a','r') AND c.conrelid<>c.confrelid
    ORDER BY 1,2`);
  const blocked=new Map();
  for(const ref of refs){
    const rows=await q(db,`SELECT DISTINCT ${ref.col}::text AS id FROM ${ref.tbl} WHERE ${ref.col}=ANY($1::text[])`,productIds);
    for(const row of rows){const list=blocked.get(row.id)||[];list.push(ref.tbl.replaceAll('"',""));blocked.set(row.id,list);}
  }
  return blocked;
}

export function matchDepartment(source,destination){
  if(!source?.id)return {reason:"Χωρίς τμήμα ΦΠΑ στο κατάστημα προέλευσης"};
  const sourceCode=code(source.code);
  let candidates=destination.filter(d=>code(d.code)===sourceCode&&sameRate(d.vatRate,source.vatRate));
  if(!sourceCode&&candidates.length>1)
    candidates=candidates.filter(d=>num(d.register)!==null&&num(d.register)===num(source.register));
  if(candidates.length===1)return {department:candidates[0]};
  return {reason:candidates.length?"Περισσότερα από ένα τμήματα προορισμού ταιριάζουν":
    `Δεν υπάρχει τμήμα προορισμού με κωδικό ${sourceCode??"(κενό)"} και ΦΠΑ ${Number(source.vatRate)}%`};
}

// Catalogue transfer (platform-bulk-catalog): same Kiosk-code rule per row.
export function transferVatDepartment(row,departments){
  const source=row.sourceVatDepartmentId?{id:row.sourceVatDepartmentId,code:row.sourceVatCode,vatRate:row.sourceVatRate,register:row.sourceVatRegister}:null;
  const match=matchDepartment(source,departments);
  if(match.department&&!sameRate(row.vatRate,source.vatRate))return {reason:`ΦΠΑ είδους ${Number(row.vatRate)}% διαφέρει από το τμήμα ${Number(source.vatRate)}%`};
  return match;
}

// options.createMissingDepartments: a source department whose Kiosk code does
//   not exist at all in the destination (and whose register number is free)
//   is created in the destination with the same code/register/rate.
// options.overrides: {sourceProductId: destinationDepartmentId|"SKIP"} chosen
//   explicitly by the Super Admin for items that cannot be mapped automatically.
export async function buildCatalogReplacePlan(db,{sourceStoreId,destinationStoreId,createMissingDepartments=false,overrides={}}){
  if(!sourceStoreId||!destinationStoreId||sourceStoreId===destinationStoreId)
    throw new CatalogReplaceError("Επιλέξτε δύο διαφορετικά καταστήματα.",400);
  const stores=await q(db,`SELECT s."id",s."name",s."active",s."companyId",c."name" AS "companyName"
    FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" WHERE s."id"=ANY($1::text[])`,[sourceStoreId,destinationStoreId]);
  const source=stores.find(s=>s.id===sourceStoreId),destination=stores.find(s=>s.id===destinationStoreId);
  if(!source||!destination||!source.active||!destination.active)throw new CatalogReplaceError("Τα καταστήματα πρέπει να υπάρχουν και να είναι ενεργά.",400);
  if(source.companyId===destination.companyId)
    throw new CatalogReplaceError("Τα δύο καταστήματα ανήκουν στην ίδια εταιρεία· η διαγραφή θα έσβηνε και τα είδη προέλευσης.",400);
  const blockers=[];
  const otherStores=await q(db,`SELECT s."id",s."name",s."active" FROM "Store" s
    WHERE s."companyId"=$1 AND s."id"<>$2 AND (s."active" OR EXISTS(SELECT 1 FROM "StoreProduct" sp WHERE sp."storeId"=s."id"))
    ORDER BY s."name"`,destination.companyId,destinationStoreId);
  if(otherStores.length)blockers.push(`Η εταιρεία προορισμού έχει και άλλα καταστήματα (${otherStores.map(s=>s.name).join(", ")}). Τα είδη είναι κοινά ανά εταιρεία, οπότε η διαγραφή θα τα επηρέαζε.`);

  const deptCols=await columns(db,"ManagementVatDepartment");
  const exemption=deptCols.has("exemptionCode")?`,"exemptionCode","exemptionDescription"`:"";
  const departments=await q(db,`SELECT "id","description","legacyVatCode" AS code,"vatRate"::float8 AS "vatRate",
      "cashRegisterDepartment" AS register,"companyId"${exemption}
    FROM "ManagementVatDepartment" WHERE "companyId"=ANY($1::text[]) AND "active"=true ORDER BY "description"`,
    [source.companyId,destination.companyId]);
  const destinationDepartments=departments.filter(d=>d.companyId===destination.companyId);
  const sourceDepartments=new Map(departments.filter(d=>d.companyId===source.companyId).map(d=>[d.id,d]));
  const existingDestination=[...destinationDepartments];
  const newDepartments=[];
  if(createMissingDepartments){
    for(const sd of [...sourceDepartments.values()].sort((a,b)=>(num(a.register)??99)-(num(b.register)??99))){
      const sourceCode=code(sd.code);
      if(!sourceCode||matchDepartment(sd,destinationDepartments).department)continue;
      if(destinationDepartments.some(d=>code(d.code)===sourceCode))continue;
      if(num(sd.register)!==null&&destinationDepartments.some(d=>num(d.register)===num(sd.register)))continue;
      const planned={id:`new:${sd.id}`,isNew:true,description:sd.description,code:sourceCode,vatRate:Number(sd.vatRate),register:num(sd.register),
        exemptionCode:sd.exemptionCode??null,exemptionDescription:sd.exemptionDescription??null,companyId:destination.companyId};
      newDepartments.push(planned);destinationDepartments.push(planned);
    }
  }
  const destinationById=new Map(destinationDepartments.map(d=>[d.id,d]));

  const sourceRows=await q(db,`SELECT p."id",p."sku",p."name",p."vatRate"::float8 AS "vatRate",
      COALESCE(sp."salePrice",p."salePrice")::float8 AS price,
      COALESCE(sp."vatDepartmentIdOverride",p."vatDepartmentId") AS "departmentId",
      pc."name" AS "categoryName",ps."name" AS "subcategoryName",
      COALESCE((SELECT json_agg(b."barcode" ORDER BY b."barcode") FROM "ProductBarcode" b WHERE b."productId"=p."id"),'[]'::json) AS barcodes
    FROM "Product" p
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=$1 AND sp."active"=true
    LEFT JOIN "ProductCategory" pc ON pc."id"=p."categoryId"
    LEFT JOIN "ProductSubcategory" ps ON ps."id"=p."subcategoryId"
    WHERE p."companyId"=$2 AND p."active"=true ORDER BY p."name",p."id"`,sourceStoreId,source.companyId);

  const destinationRows=await q(db,`SELECT p."id",p."sku",p."name",p."active",p."salePrice"::float8 AS "productPrice",
      sp."salePrice"::float8 AS "storePrice",sp."active" AS "storeActive",sp."currentStock"::float8 AS stock,
      p."vatDepartmentId" AS "departmentId",
      COALESCE((SELECT json_agg(json_build_object('barcode',b."barcode",'unitMultiplier',b."unitMultiplier"::float8) ORDER BY b."barcode")
        FROM "ProductBarcode" b WHERE b."productId"=p."id"),'[]'::json) AS barcodes
    FROM "Product" p LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=$1
    WHERE p."companyId"=$2 ORDER BY p."name",p."id"`,destinationStoreId,destination.companyId);

  // Previous destination price per barcode: only active store items with a positive price.
  const oldPrices=new Map();
  for(const row of destinationRows){
    const price=money(row.storePrice??row.productPrice);
    if(!row.active||row.storeActive!==true||!(price>0))continue;
    for(const item of row.barcodes||[]){const set=oldPrices.get(item.barcode)||new Set();set.add(price);oldPrices.set(item.barcode,set);}
  }

  const mappingByDepartment=new Map(),unmapped=[],items=[];
  let keptDestinationPrice=0,priceConflicts=0;
  const skipped=[];
  for(const row of sourceRows){
    const sourceDepartment=sourceDepartments.get(row.departmentId);
    const override=overrides?.[row.id];
    if(override==="SKIP"){skipped.push({id:row.id,sku:row.sku,name:row.name});continue;}
    if(override){
      const chosen=destinationById.get(override);
      if(!chosen){unmapped.push({id:row.id,sku:row.sku,name:row.name,reason:"Το επιλεγμένο τμήμα δεν ανήκει στον προορισμό"});continue;}
      const matchedPrices=new Set();for(const barcode of row.barcodes||[])for(const price of oldPrices.get(barcode)||[])matchedPrices.add(price);
      let price=money(row.price)??0,priceSource="SOURCE";
      if(matchedPrices.size===1){price=[...matchedPrices][0];priceSource="DESTINATION";keptDestinationPrice++;}else if(matchedPrices.size>1)priceConflicts++;
      items.push({sourceProductId:row.id,sku:row.sku,name:row.name,categoryName:row.categoryName||null,subcategoryName:row.subcategoryName||null,
        departmentId:chosen.id,vatRate:Number(chosen.vatRate),price,priceSource,override:true});
      continue;
    }
    if(!mappingByDepartment.has(row.departmentId||""))mappingByDepartment.set(row.departmentId||"",{source:sourceDepartment||null,...matchDepartment(sourceDepartment,destinationDepartments),count:0});
    const mapping=mappingByDepartment.get(row.departmentId||"");mapping.count++;
    if(!mapping.department){unmapped.push({id:row.id,sku:row.sku,name:row.name,reason:mapping.reason});continue;}
    if(!sameRate(row.vatRate,sourceDepartment.vatRate)){unmapped.push({id:row.id,sku:row.sku,name:row.name,reason:`ΦΠΑ είδους ${row.vatRate}% διαφέρει από το τμήμα ${sourceDepartment.vatRate}%`});continue;}
    const matched=new Set();for(const barcode of row.barcodes||[])for(const price of oldPrices.get(barcode)||[])matched.add(price);
    let price=money(row.price)??0,priceSource="SOURCE";
    if(matched.size===1){price=[...matched][0];priceSource="DESTINATION";keptDestinationPrice++;}
    else if(matched.size>1)priceConflicts++;
    items.push({sourceProductId:row.id,sku:row.sku,name:row.name,categoryName:row.categoryName||null,subcategoryName:row.subcategoryName||null,
      departmentId:mapping.department.id,vatRate:Number(mapping.department.vatRate),price,priceSource});
  }
  if(unmapped.length)blockers.push(`${unmapped.length} είδη προέλευσης δεν αντιστοιχίζονται με βεβαιότητα σε τμήμα ΦΠΑ προορισμού.`);
  if(!sourceRows.length)blockers.push("Το κατάστημα προέλευσης δεν έχει ενεργά είδη.");

  const destinationIds=destinationRows.map(row=>row.id);
  const blocked=await blockingProductIds(db,destinationIds);
  const departmentMap=[...mappingByDepartment.values()].map(m=>({
    sourceDepartment:m.source?{id:m.source.id,description:m.source.description,code:code(m.source.code),vatRate:Number(m.source.vatRate),register:num(m.source.register)}:null,
    destinationDepartment:m.department?{isNew:m.department.isNew===true,id:m.department.id,description:m.department.description,code:code(m.department.code),vatRate:Number(m.department.vatRate),register:num(m.department.register)}:null,
    reason:m.reason||null,count:m.count}));
  const counts=await q(db,`SELECT
      (SELECT COUNT(*)::int FROM "ProductBarcode" b WHERE b."productId"=ANY($1::text[])) AS barcodes,
      (SELECT COUNT(*)::int FROM "StoreProduct" sp WHERE sp."productId"=ANY($1::text[])) AS "storeLinks",
      (SELECT COALESCE(SUM(sp."currentStock"),0)::float8 FROM "StoreProduct" sp WHERE sp."productId"=ANY($1::text[]) AND sp."storeId"=$2) AS "stockUnits"`,
    destinationIds,destinationStoreId);
  const fingerprint={source:sourceStoreId,destination:destinationStoreId,
    sourceItems:items.map(i=>[i.sourceProductId,i.departmentId,i.price]),unmapped:unmapped.map(u=>u.id),skipped:skipped.map(u=>u.id),
    newDepartments:newDepartments.map(d=>[d.id,d.code,d.register,d.vatRate]),
    destinationProducts:destinationRows.map(r=>[r.id,r.sku,money(r.storePrice??r.productPrice)]),blocked:[...blocked.keys()].sort()};
  const token=crypto.createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex");
  return {
    token,ready:blockers.length===0,blockers,
    sourceStore:{id:source.id,name:source.name,companyId:source.companyId,companyName:source.companyName},
    destinationStore:{id:destination.id,name:destination.name,companyId:destination.companyId,companyName:destination.companyName},
    otherDestinationStores:otherStores,
    destination:{products:destinationRows.length,activeProducts:destinationRows.filter(r=>r.active).length,
      barcodes:counts[0].barcodes,storeLinks:counts[0].storeLinks,stockUnits:Number(counts[0].stockUnits||0),
      toDelete:destinationRows.length-blocked.size,toArchive:blocked.size,
      archived:destinationRows.filter(r=>blocked.has(r.id)).slice(0,200).map(r=>({id:r.id,sku:r.sku,name:r.name,references:blocked.get(r.id)}))},
    source:{products:sourceRows.length,toCopy:items.length,keptDestinationPrice,priceConflicts,unmapped:unmapped.slice(0,500),skipped,
      overridden:items.filter(i=>i.override).map(i=>({id:i.sourceProductId,sku:i.sku,name:i.name,departmentId:i.departmentId}))},
    departmentMap,
    newDepartments:newDepartments.map(({id,description,code,vatRate,register,exemptionCode})=>({id,description,code,vatRate,register,exemptionCode})),
    destinationDepartments:existingDestination.map(d=>({id:d.id,description:d.description,code:code(d.code),vatRate:Number(d.vatRate),register:num(d.register)})),
    internal:{items,destinationRows,blocked,newDepartments}
  };
}

export function publicPlan(plan){const {internal,...rest}=plan;return rest;}

async function ensureCategories(db,companyId,items){
  const categoryIds=new Map(),subcategoryIds=new Map();
  const names=[...new Set(items.map(i=>i.categoryName).filter(Boolean))];
  for(const name of names){
    let [row]=await q(db,`SELECT "id" FROM "ProductCategory" WHERE "companyId"=$1 AND "name"=$2 ORDER BY "active" DESC,"createdAt" LIMIT 1`,companyId,name);
    if(!row){row={id:crypto.randomUUID()};await x(db,`INSERT INTO "ProductCategory" ("id","companyId","name") VALUES ($1,$2,$3)`,row.id,companyId,name);}
    categoryIds.set(name,row.id);
  }
  const pairs=[...new Map(items.filter(i=>i.categoryName&&i.subcategoryName).map(i=>[`${i.categoryName}\u0000${i.subcategoryName}`,i])).values()];
  for(const item of pairs){
    const categoryId=categoryIds.get(item.categoryName);
    let [row]=await q(db,`SELECT "id" FROM "ProductSubcategory" WHERE "companyId"=$1 AND "categoryId"=$2 AND "name"=$3 LIMIT 1`,companyId,categoryId,item.subcategoryName);
    if(!row){row={id:crypto.randomUUID()};await x(db,`INSERT INTO "ProductSubcategory" ("id","companyId","categoryId","name") VALUES ($1,$2,$3,$4)`,row.id,companyId,categoryId,item.subcategoryName);}
    subcategoryIds.set(`${item.categoryName}\u0000${item.subcategoryName}`,row.id);
  }
  return {categoryIds,subcategoryIds};
}

// Runs inside the caller's transaction.
export async function commitCatalogReplace(db,{sourceStoreId,destinationStoreId,token,actorId,createMissingDepartments=false,overrides={}}){
  await q(db,`SELECT (pg_advisory_xact_lock(hashtext($1)) IS NULL) AS locked`,`store-catalog-replace:${destinationStoreId}`);
  const plan=await buildCatalogReplacePlan(db,{sourceStoreId,destinationStoreId,createMissingDepartments,overrides});
  if(!plan.ready)throw new CatalogReplaceError(plan.blockers.join(" "),409,publicPlan(plan));
  if(!token||token!==plan.token)throw new CatalogReplaceError("Τα δεδομένα άλλαξαν μετά την προεπισκόπηση. Κάντε ξανά προεπισκόπηση.",409);
  const {items,destinationRows,blocked,newDepartments}=plan.internal,companyId=plan.destinationStore.companyId;
  const destinationIds=destinationRows.map(r=>r.id),archiveIds=destinationIds.filter(id=>blocked.has(id)),deleteIds=destinationIds.filter(id=>!blocked.has(id));
  const barcodeCols=await columns(db,"ProductBarcode");
  const oldBarcodePrices=barcodeCols.has("salePrice")?await q(db,`SELECT b."barcode",b."salePrice"::float8 AS price
    FROM "ProductBarcode" b JOIN "Product" p ON p."id"=b."productId"
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=$2 AND sp."active"=true
    WHERE p."id"=ANY($1::text[]) AND p."active"=true AND b."salePrice" IS NOT NULL`,destinationIds,destinationStoreId):[];

  const auditId=crypto.randomUUID();
  await x(db,`INSERT INTO "PlatformStoreCatalogTransferAudit" ("id","actorId","companyId","sourceStoreId","destinationStoreId","productIdsJson","createdCount","updatedCount","excludedCount")
    VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,0,$8)`,auditId,actorId||null,companyId,sourceStoreId,destinationStoreId,
    JSON.stringify({kind:"CATALOG_REPLACE",planToken:plan.token,
      summary:{destination:{...plan.destination,archived:undefined},source:{...plan.source,unmapped:undefined},departmentMap:plan.departmentMap,newDepartments:plan.newDepartments,skipped:plan.source.skipped,overridden:plan.source.overridden,options:{createMissingDepartments,overrides}},
      deletedProducts:destinationRows.map(r=>({id:r.id,sku:r.sku,name:r.name,active:r.active,productPrice:r.productPrice,storePrice:r.storePrice,
        stock:r.stock,departmentId:r.departmentId,barcodes:r.barcodes,archivedBy:blocked.get(r.id)||null}))}),
    items.length,plan.source.skipped.length);

  // 0. Departments created from the source definition (same code/register/rate).
  const createdDepartmentIds=new Map();
  if(newDepartments.length){
    const deptCols=await columns(db,"ManagementVatDepartment"),withExemption=deptCols.has("exemptionCode");
    for(const d of newDepartments){
      const id=crypto.randomUUID();
      if(withExemption)await x(db,`INSERT INTO "ManagementVatDepartment" ("id","companyId","legacyVatCode","cashRegisterDepartment","description","vatRate","active","exemptionCode","exemptionDescription")
        VALUES ($1,$2,$3,$4,$5,$6::numeric,true,$7,$8)`,id,companyId,d.code,d.register,d.description,String(d.vatRate),d.exemptionCode,d.exemptionDescription);
      else await x(db,`INSERT INTO "ManagementVatDepartment" ("id","companyId","legacyVatCode","cashRegisterDepartment","description","vatRate","active")
        VALUES ($1,$2,$3,$4,$5,$6::numeric,true)`,id,companyId,d.code,d.register,d.description,String(d.vatRate));
      createdDepartmentIds.set(d.id,id);
    }
    for(const item of items)if(createdDepartmentIds.has(item.departmentId))item.departmentId=createdDepartmentIds.get(item.departmentId);
  }
  // 1. Products the database will not delete: archive them out of the catalogue.
  if(archiveIds.length){
    await x(db,`DELETE FROM "ProductBarcode" WHERE "productId"=ANY($1::text[])`,archiveIds);
    await x(db,`UPDATE "Product" SET "active"=false,"sku"=NULL,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=$1 AND "id"=ANY($2::text[])`,companyId,archiveIds);
    await x(db,`UPDATE "StoreProduct" SET "active"=false,"updatedAt"=CURRENT_TIMESTAMP WHERE "productId"=ANY($1::text[])`,archiveIds);
  }
  // 2. Permanent deletion of the rest (barcodes, store links, movements cascade).
  // Invoice history: document lines lose the product on delete (SET NULL), so remember them first.
  const [pdlTable]=await q(db,`SELECT to_regclass('"PurchaseDocumentLine"')::text AS name`);
  const oldDocLines=deleteIds.length&&pdlTable?.name?await q(db,`SELECT "id","productId" FROM "PurchaseDocumentLine" WHERE "productId"=ANY($1::text[])`,deleteIds):[];
  if(deleteIds.length){
    for(const table of ["StoreStockPackage"]){
      const [exists]=await q(db,`SELECT to_regclass($1)::text AS name`,`"${table}"`);
      if(exists?.name)await x(db,`DELETE FROM ${quoteIdent(table)} WHERE "productId"=ANY($1::text[]) OR "baseProductId"=ANY($1::text[])`,deleteIds);
    }
    await x(db,`DELETE FROM "Product" WHERE "companyId"=$1 AND "id"=ANY($2::text[])`,companyId,deleteIds);
  }
  // 3. Copy the source catalogue.
  const {categoryIds,subcategoryIds}=await ensureCategories(db,companyId,items);
  const productCols=await columns(db,"Product"),optional=OPTIONAL_PRODUCT_COLUMNS.filter(c=>productCols.has(c));
  const ids=items.map(()=>crypto.randomUUID());
  const optionalInsert=optional.map(c=>`,${quoteIdent(c)}`).join(""),optionalSelect=optional.map(c=>`,src.${quoteIdent(c)}`).join("");
  const chunk=500;
  for(let i=0;i<items.length;i+=chunk){
    const part=items.slice(i,i+chunk),partIds=ids.slice(i,i+chunk);
    await x(db,`INSERT INTO "Product" ("id","companyId","categoryId","subcategoryId","vatDepartmentId","sku","name","unit","vatRate","salePrice","costPrice","trackStock","active"${optionalInsert})
      SELECT m.nid,$1,NULLIF(m.cat,''),NULLIF(m.sub,''),m.dept,src."sku",src."name",src."unit",m.rate::numeric,m.price::numeric,src."costPrice",src."trackStock",true${optionalSelect}
      FROM unnest($2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[]) AS m(src,nid,cat,sub,dept,rate,price)
      JOIN "Product" src ON src."id"=m.src`,
      companyId,part.map(p=>p.sourceProductId),partIds,part.map(p=>categoryIds.get(p.categoryName)??""),
      part.map(p=>subcategoryIds.get(`${p.categoryName}\u0000${p.subcategoryName}`)??""),part.map(p=>p.departmentId),
      part.map(p=>String(p.vatRate)),part.map(p=>String(p.price)));
    const extra=["name","salePrice"].filter(c=>barcodeCols.has(c)),extraInsert=extra.map(c=>`,${quoteIdent(c)}`).join(""),extraSelect=extra.map(c=>`,b.${quoteIdent(c)}`).join("");
    await x(db,`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier"${extraInsert})
      SELECT gen_random_uuid()::text,m.nid,b."barcode",b."unitMultiplier"${extraSelect}
      FROM unnest($1::text[],$2::text[]) AS m(src,nid) JOIN "ProductBarcode" b ON b."productId"=m.src`,
      part.map(p=>p.sourceProductId),partIds);
    // No store-level VAT override: the POS prefers the override over the
    // product department, so a later BackOffice department fix would not apply.
    await x(db,`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active")
      SELECT gen_random_uuid()::text,$1,m.nid,m.price::numeric,0,true
      FROM unnest($2::text[],$3::text[]) AS m(nid,price)`,
      destinationStoreId,partIds,part.map(p=>String(p.price)));
  }
  // 3b. Keep purchase history linked (Δράκου 26/12/2026): a purchase line of a deleted product points to the
  // new product with the same barcode, only when exactly one new product carries it. Stock is not reposted
  // (the new store stock starts at 0 by owner decision); the line just stays readable and correctable.
  let relinkedLines=0;
  if(deleteIds.length&&ids.length){
    const newBarcodes=await q(db,`SELECT "productId","barcode" FROM "ProductBarcode" WHERE "productId"=ANY($1::text[])`,ids);
    const byBarcode=new Map();for(const b of newBarcodes){const set=byBarcode.get(b.barcode)||new Set();set.add(b.productId);byBarcode.set(b.barcode,set);}
    const deleted=new Set(deleteIds),relink=new Map();
    for(const row of destinationRows){
      if(!deleted.has(row.id))continue;
      const found=new Set();for(const b of row.barcodes||[])for(const id of byBarcode.get(b.barcode)||[])found.add(id);
      if(found.size===1)relink.set(row.id,[...found][0]);
    }
    if(relink.size){
      const olds=[...relink.keys()],news=olds.map(id=>relink.get(id));
      const [polTable]=await q(db,`SELECT to_regclass('"PurchaseOrderLine"')::text AS name`);
      const polCount=!polTable?.name?0:await x(db,`UPDATE "PurchaseOrderLine" l SET "productId"=m.nid FROM unnest($1::text[],$2::text[]) AS m(oid,nid) WHERE l."productId"=m.oid`,olds,news);
      relinkedLines+=Number(polCount)||0;
      const docs=oldDocLines.filter(d=>relink.has(d.productId));
      if(docs.length)relinkedLines+=Number(await x(db,`UPDATE "PurchaseDocumentLine" d SET "productId"=m.nid FROM unnest($1::text[],$2::text[]) AS m(lid,nid) WHERE d."id"=m.lid AND d."productId" IS NULL`,
        docs.map(d=>d.id),docs.map(d=>relink.get(d.productId))))||0;
    }
  }
  // 4. Keep the destination's own barcode-level prices for the same barcodes.
  // Where the product price came from the destination, a single-unit source
  // barcode price must not override it at the POS.
  const keptIds=ids.filter((_,i)=>items[i].priceSource==="DESTINATION");
  if(barcodeCols.has("salePrice")&&keptIds.length)
    await x(db,`UPDATE "ProductBarcode" SET "salePrice"=NULL WHERE "productId"=ANY($1::text[]) AND "unitMultiplier"=1`,keptIds);
  if(oldBarcodePrices.length){
    await x(db,`UPDATE "ProductBarcode" b SET "salePrice"=m.price::numeric FROM unnest($1::text[],$2::text[]) AS m(barcode,price)
      WHERE b."barcode"=m.barcode AND b."productId"=ANY($3::text[])`,
      oldBarcodePrices.map(r=>r.barcode),oldBarcodePrices.map(r=>String(r.price)),ids);
  }
  return {ok:true,auditId,createdDepartments:newDepartments.length,skippedProducts:plan.source.skipped.length,deletedProducts:deleteIds.length,archivedProducts:archiveIds.length,createdProducts:items.length,
    keptDestinationPrice:plan.source.keptDestinationPrice,priceConflicts:plan.source.priceConflicts,stock:0,relinkedPurchaseLines:relinkedLines,
    sourceStore:plan.sourceStore,destinationStore:plan.destinationStore};
}
