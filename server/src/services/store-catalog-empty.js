// Super Admin: empty a store's whole catalogue so it can be handed over blank.
//
// Owner request (28/12/2026, Πανόρμου): permanent deletion of every product of
// the company with its barcodes, prices, stock and stock movements. Suppliers,
// categories, VAT departments, myDATA documents and purchase drafts stay.
// Same safety model as the catalogue replacement: read-only preview, token,
// one transaction, JSON snapshot of every product before anything is deleted,
// and products the database refuses to delete are archived instead.
import crypto from "node:crypto";
import {CatalogReplaceError,blockingProductIds} from "./store-catalog-replace.js";

const q=(db,sql,...params)=>db.$queryRawUnsafe(sql,...params);
const x=(db,sql,...params)=>db.$executeRawUnsafe(sql,...params);
export const EMPTY_CONFIRMATION="ΔΙΑΓΡΑΦΗ ΟΛΩΝ";
export const RECENT_SALES_DAYS=7;
const hasTable=async(db,name)=>Boolean((await q(db,`SELECT to_regclass($1)::text AS name`,`"${name}"`))[0]?.name);

export async function buildCatalogEmptyPlan(db,{storeId}){
  const [store]=await q(db,`SELECT s."id",s."name",s."companyId",c."name" AS "companyName"
    FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" WHERE s."id"=$1 AND s."active"=true`,storeId);
  if(!store)throw new CatalogReplaceError("Το κατάστημα πρέπει να υπάρχει και να είναι ενεργό.",400);
  const blockers=[];
  const others=await q(db,`SELECT s."id",s."name" FROM "Store" s WHERE s."companyId"=$1 AND s."id"<>$2
    AND (s."active" OR EXISTS(SELECT 1 FROM "StoreProduct" sp WHERE sp."storeId"=s."id")) ORDER BY s."name"`,store.companyId,storeId);
  if(others.length)blockers.push(`Η εταιρεία έχει και άλλα καταστήματα (${others.map(s=>s.name).join(", ")}). Τα είδη είναι κοινά ανά εταιρεία, οπότε η διαγραφή θα τα επηρέαζε.`);
  const [sales]=await q(db,`SELECT COUNT(*)::int AS total,
    (COUNT(*) FILTER (WHERE "createdAt">=NOW()-make_interval(days=>${RECENT_SALES_DAYS})))::int AS recent FROM "Sale" WHERE "storeId"=$1`,storeId);
  if(sales.recent>0)blockers.push(`Το κατάστημα έχει ${sales.recent} πωλήσεις τις τελευταίες ${RECENT_SALES_DAYS} ημέρες. Το άδειασμα επιτρέπεται μόνο σε κατάστημα που δεν λειτουργεί.`);
  const rows=await q(db,`SELECT p."id",p."sku",p."name",p."active",p."unit",p."vatRate"::float8 AS "vatRate",p."salePrice"::float8 AS "productPrice",
      p."costPrice"::float8 AS "costPrice",p."categoryId",p."subcategoryId",p."vatDepartmentId" AS "departmentId",
      sp."salePrice"::float8 AS "storePrice",sp."currentStock"::float8 AS stock,sp."active" AS "storeActive",
      COALESCE((SELECT json_agg(json_build_object('barcode',b."barcode",'unitMultiplier',b."unitMultiplier"::float8,'salePrice',b."salePrice"::float8) ORDER BY b."barcode")
        FROM "ProductBarcode" b WHERE b."productId"=p."id"),'[]'::json) AS barcodes
    FROM "Product" p LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=$1
    WHERE p."companyId"=$2 ORDER BY p."id"`,storeId,store.companyId);
  // An archived product (inactive, no SKU, no barcode) is what an earlier run left behind.
  const pending=rows.filter(r=>r.active||r.storeActive===true||r.sku!==null||r.barcodes.length>0||Number(r.stock||0)!==0);
  if(!pending.length)blockers.push("Το κατάστημα είναι ήδη άδειο.");
  const blocked=await blockingProductIds(db,rows.map(r=>r.id));
  const token=crypto.createHash("sha256").update(JSON.stringify({kind:"CATALOG_EMPTY",storeId,
    rows:rows.map(r=>[r.id,r.sku,r.productPrice,r.storePrice,r.stock,r.barcodes.length]),blocked:[...blocked.keys()].sort()})).digest("hex");
  return {token,ready:blockers.length===0,blockers,
    store:{id:store.id,name:store.name,companyId:store.companyId,companyName:store.companyName},
    products:rows.length,barcodes:rows.reduce((n,r)=>n+r.barcodes.length,0),stockUnits:rows.reduce((n,r)=>n+Number(r.stock||0),0),
    sales:sales.total,toDelete:rows.length-blocked.size,toArchive:blocked.size,
    archived:rows.filter(r=>blocked.has(r.id)).slice(0,200).map(r=>({id:r.id,sku:r.sku,name:r.name,references:blocked.get(r.id)})),
    internal:{rows,blocked}};
}

// Runs inside the caller's transaction.
export async function commitCatalogEmpty(db,{storeId,token,actorId}){
  await q(db,`SELECT (pg_advisory_xact_lock(hashtext($1)) IS NULL) AS locked`,`store-catalog-replace:${storeId}`);
  const plan=await buildCatalogEmptyPlan(db,{storeId}),{internal,...summary}=plan;
  if(!plan.ready)throw new CatalogReplaceError(plan.blockers.join(" "),409);
  if(!token||token!==plan.token)throw new CatalogReplaceError("Τα δεδομένα άλλαξαν μετά την προεπισκόπηση. Κάντε ξανά προεπισκόπηση.",409);
  const {rows,blocked}=internal,companyId=plan.store.companyId;
  const archiveIds=rows.filter(r=>blocked.has(r.id)).map(r=>r.id),deleteIds=rows.filter(r=>!blocked.has(r.id)).map(r=>r.id);
  // Purchase lines have no foreign key: remember the link, then clear it so no line points to a missing product.
  const lineTables=[];for(const table of ["PurchaseOrderLine","PurchaseDocumentLine","SaleLine"])if(await hasTable(db,table))lineTables.push(table);
  const links={};
  for(const table of lineTables)links[table]=(await q(db,`SELECT "id","productId" FROM "${table}" WHERE "productId"=ANY($1::text[])`,deleteIds)).map(r=>[r.id,r.productId]);
  const auditId=crypto.randomUUID();
  await x(db,`INSERT INTO "PlatformStoreCatalogTransferAudit" ("id","actorId","companyId","sourceStoreId","destinationStoreId","productIdsJson","createdCount","updatedCount","excludedCount")
    VALUES ($1,$2,$3,$4,$4,$5::jsonb,0,0,0)`,auditId,actorId||null,companyId,storeId,
    JSON.stringify({kind:"CATALOG_EMPTY",planToken:plan.token,summary:{...summary,archived:undefined},lineLinks:links,
      deletedProducts:rows.map(r=>({...r,archivedBy:blocked.get(r.id)||null}))}));
  if(archiveIds.length){
    await x(db,`DELETE FROM "ProductBarcode" WHERE "productId"=ANY($1::text[])`,archiveIds);
    await x(db,`UPDATE "Product" SET "active"=false,"sku"=NULL,"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=$1 AND "id"=ANY($2::text[])`,companyId,archiveIds);
    await x(db,`UPDATE "StoreProduct" SET "active"=false,"currentStock"=0,"updatedAt"=CURRENT_TIMESTAMP WHERE "productId"=ANY($1::text[])`,archiveIds);
  }
  if(await hasTable(db,"StoreStockPackage"))await x(db,`DELETE FROM "StoreStockPackage" WHERE "productId"=ANY($1::text[]) OR "baseProductId"=ANY($1::text[])`,deleteIds);
  if(lineTables.includes("PurchaseOrderLine"))await x(db,`UPDATE "PurchaseOrderLine" SET "productId"=NULL,
    "resolutionStatus"=CASE WHEN "resolutionStatus"='MATCHED' THEN 'UNRESOLVED' ELSE "resolutionStatus" END WHERE "productId"=ANY($1::text[])`,deleteIds);
  for(let i=0;i<deleteIds.length;i+=1000)
    await x(db,`DELETE FROM "Product" WHERE "companyId"=$1 AND "id"=ANY($2::text[])`,companyId,deleteIds.slice(i,i+1000));
  return {ok:true,auditId,store:plan.store,deletedProducts:deleteIds.length,archivedProducts:archiveIds.length,deletedBarcodes:plan.barcodes};
}
