import crypto from 'node:crypto';
import {z} from 'zod';

// Κανόνας κατηγορίας: κάθε είδος της κατηγορίας φέρνει μόνο του στο ταμείο ένα συνοδευτικό είδος
// (π.χ. ΚΑΡΤΕΣ → ΠΑΡΟΧΗ 0,50 €). Ισχύει ανά κατάστημα και για κάθε νέα κάρτα της κατηγορίας,
// χωρίς να γράφεται τίποτα στα ίδια τα είδη, ώστε η συγχώνευση και η επιστροφή τους να μένουν ανοιχτές.
export const companionStatement=`CREATE TABLE IF NOT EXISTS "StoreCategoryCompanion" ("companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"categoryId" TEXT NOT NULL,"relatedProductId" TEXT NOT NULL,"quantity" NUMERIC(14,4) NOT NULL DEFAULT 1 CHECK("quantity">0),"updatedBy" TEXT NOT NULL,"updatedByName" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY("storeId","categoryId"))`;
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const readSchema=z.object({storeId:z.string().min(1).max(200),categoryId:z.string().min(1).max(200)});
const saveSchema=readSchema.extend({relatedProductId:z.string().min(1).max(200).nullable(),quantity:z.number().finite().positive().max(100).default(1),confirmed:z.literal(true)}).strict();

async function tableExists(db){return Boolean((await db.$queryRaw`SELECT to_regclass('"StoreCategoryCompanion"')::text AS name`)[0]?.name)}
function assertOwner(user){
 if(!user?.companyId||!user.id||user.staffAccess||user.tokenType==='STORE_OPERATOR'||!['OWNER','SUPER_ADMIN'].includes(user.role))fail('Η ρύθμιση γίνεται από Ιδιοκτήτη ή Super Admin.',403);
}

/** Adds the companion to the POS catalog rows. A product's own SET link to the same companion wins. */
export async function companionCatalog(db,{companyId,storeId},products){
 if(!products?.length||!await tableExists(db))return products;
 const rows=await db.$queryRaw`SELECT member."productId",r."quantity",p."id",p."name",p."sku",p."negativeStockWarning",COALESCE(sp."salePrice",p."salePrice") AS "salePrice",COALESCE(sp."currentStock",0) AS "currentStock"
  FROM "StoreCategoryCompanion" r
  JOIN "ProductCategory" c ON c."id"=r."categoryId" AND c."companyId"=r."companyId"
  JOIN "Product" p ON p."id"=r."relatedProductId" AND p."companyId"=r."companyId" AND p."active"=true
  JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=r."storeId" AND sp."active"=true
  JOIN (SELECT ms."storeId",ms."productId",COALESCE(ms."categoryIdOverride",mp."categoryId") AS "categoryId" FROM "StoreProduct" ms JOIN "Product" mp ON mp."id"=ms."productId" WHERE ms."storeId"=${storeId} AND mp."companyId"=${companyId}) member ON member."storeId"=r."storeId" AND member."categoryId"=r."categoryId" AND member."productId"<>r."relatedProductId"
  WHERE r."companyId"=${companyId} AND r."storeId"=${storeId}`;
 const byId=new Map(rows.map(row=>[row.productId,row]));
 return products.map(product=>{
  const row=byId.get(product.id);
  if(!row)return product;
  const own=product.isSet&&Array.isArray(product.setItems)?product.setItems:[];
  const mark=item=>({...item,autoCompanion:true});
  if(own.some(item=>item.id===row.id))return {...product,setItems:own.map(item=>item.id===row.id?mark(item):item)};
  return {...product,isSet:true,setItems:[...own,mark({id:row.id,name:row.name,sku:row.sku,quantity:Number(row.quantity),salePrice:Number(row.salePrice||0),currentStock:Number(row.currentStock||0),freeSalePrice:false,negativeStockWarning:Boolean(row.negativeStockWarning)})]};
 });
}

export async function readCategoryCompanion(db,user,input){
 assertOwner(user);
 const {storeId,categoryId}=readSchema.parse(input),company=user.companyId;
 const [scope]=await db.$queryRaw`SELECT c."id",c."name" FROM "ProductCategory" c JOIN "Store" s ON s."id"=${storeId} AND s."companyId"=c."companyId" AND s."active"=true WHERE c."id"=${categoryId} AND c."companyId"=${company} AND c."active"=true`;
 if(!scope)fail('Δεν βρέθηκε η κατηγορία στο κατάστημα.',404);
 const products=await db.$queryRaw`SELECT p."id",p."name",p."sku",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice" FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" WHERE sp."storeId"=${storeId} AND p."companyId"=${company} AND sp."active"=true AND p."active"=true AND COALESCE(sp."categoryIdOverride",p."categoryId")=${categoryId} ORDER BY p."name",p."id"`;
 const current=await tableExists(db)?(await db.$queryRaw`SELECT r."relatedProductId",r."quantity",p."name" FROM "StoreCategoryCompanion" r LEFT JOIN "Product" p ON p."id"=r."relatedProductId" AND p."companyId"=r."companyId" WHERE r."companyId"=${company} AND r."storeId"=${storeId} AND r."categoryId"=${categoryId}`)[0]:null;
 return {category:scope,current:current?{relatedProductId:current.relatedProductId,name:current.name,quantity:Number(current.quantity)}:null,products:products.map(row=>({...row,salePrice:Number(row.salePrice)}))};
}

export async function saveCategoryCompanion(db,user,input){
 assertOwner(user);
 const body=saveSchema.parse(input),company=user.companyId;
 await db.$executeRawUnsafe(companionStatement);
 return db.$transaction(async tx=>{
  await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`category-companion:${body.storeId}`})) IS NULL) AS locked`;
  const {category,current,products}=await readCategoryCompanion(tx,user,{storeId:body.storeId,categoryId:body.categoryId});
  let cleaned=[];
  if(!body.relatedProductId)await tx.$executeRaw`DELETE FROM "StoreCategoryCompanion" WHERE "companyId"=${company} AND "storeId"=${body.storeId} AND "categoryId"=${body.categoryId}`;
  else{
   const [related]=await tx.$queryRaw`SELECT p."id",p."name",p."isSet",p."isRecipe",p."freeSalePrice",COALESCE(sp."salePrice",p."salePrice",0) AS "salePrice" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${body.storeId} AND sp."active"=true WHERE p."id"=${body.relatedProductId} AND p."companyId"=${company} AND p."active"=true FOR SHARE OF p,sp`;
   if(!related||related.isSet||related.isRecipe||related.freeSalePrice)fail('Επίλεξε ενεργό απλό συνοδευτικό του ίδιου καταστήματος, με σταθερή τιμή.');
   if(products.some(row=>row.id===related.id))fail('Το συνοδευτικό δεν μπορεί να ανήκει στην ίδια κατηγορία.');
   await tx.$executeRaw`INSERT INTO "StoreCategoryCompanion"("companyId","storeId","categoryId","relatedProductId","quantity","updatedBy","updatedByName") VALUES(${company},${body.storeId},${body.categoryId},${related.id},${body.quantity},${user.id},${user.fullName||null}) ON CONFLICT("storeId","categoryId") DO UPDATE SET "relatedProductId"=EXCLUDED."relatedProductId","quantity"=EXCLUDED."quantity","updatedBy"=EXCLUDED."updatedBy","updatedByName"=EXCLUDED."updatedByName","updatedAt"=NOW()`;
   // Own links that say exactly the same thing are now covered by the rule. Only products of this one store.
   const ids=products.map(row=>row.id);
   cleaned=await tx.$queryRaw`DELETE FROM "ProductSetItem" i WHERE i."companyId"=${company} AND i."productId"=ANY(${ids}::text[]) AND i."relatedProductId"=${related.id} AND i."quantity"=${body.quantity} AND (i."salePrice" IS NULL OR i."salePrice"=${related.salePrice}) AND NOT EXISTS(SELECT 1 FROM "StoreProduct" o WHERE o."productId"=i."productId" AND o."storeId"<>${body.storeId}) RETURNING i."productId",i."quantity",i."salePrice"`;
   if(cleaned.length)await tx.$executeRaw`UPDATE "Product" p SET "isSet"=false,"updatedAt"=NOW() WHERE p."companyId"=${company} AND p."id"=ANY(${cleaned.map(row=>row.productId)}::text[]) AND NOT EXISTS(SELECT 1 FROM "ProductSetItem" i WHERE i."companyId"=p."companyId" AND i."productId"=p."id")`;
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${company},${body.storeId},${user.id},${user.id},'CATEGORY_COMPANION_SET',${JSON.stringify({categoryId:body.categoryId,categoryName:category.name,before:current,relatedProductId:body.relatedProductId,quantity:body.quantity,products:products.length,cleaned})}::jsonb)`;
  return {ok:true,category,relatedProductId:body.relatedProductId,products:products.length,cleaned:cleaned.length};
 });
}
