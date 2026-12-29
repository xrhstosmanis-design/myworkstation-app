// 21/12/2026 (λίστα ιδιοκτήτη §6): ορισμός/διόρθωση αντιστοίχισης «κωδικός προμηθευτή → είδος».
// Ίδιος πίνακας και ίδια κανονικοποίηση κωδικού με την έγκριση τιμολογίου (commerce-invoice-draft-approval):
// UNIQUE ("companyId","supplierId","supplierItemCode"). Έως 100 μαζί, σε μία συναλλαγή.
// Κάθε αλλαγή (νέα ή αλλαγή είδους) καταγράφεται στο "StoreOperatorAudit" με το προηγούμενο είδος.
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";

export const normalizeSupplierItemCode=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const allowed=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const body=z.object({
  storeId:z.string().min(1).max(180),
  reason:z.string().trim().min(3).max(300),
  mappings:z.array(z.object({
    supplierId:z.string().min(1).max(180),
    supplierItemCode:z.string().trim().min(1).max(120),
    productId:z.string().min(1).max(180),
    unitsPerPackage:z.number().positive().max(100000).nullable().optional()
  }).strict()).min(1).max(100)
}).strict();

export function createSupplierItemMappingSetHandler({db=prisma}={}){
  return async(req,res,next)=>{try{
    if(!allowed(req))return res.sendStatus(403);
    const input=body.parse(req.body||{}),companyId=req.user.companyId;
    const keys=input.mappings.map(m=>`${m.supplierId}|${normalizeSupplierItemCode(m.supplierItemCode)}`);
    if(new Set(keys).size!==keys.length)return res.status(400).json({error:"Ο ίδιος κωδικός προμηθευτή υπάρχει δύο φορές."});
    const [store]=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${input.storeId} AND "companyId"=${companyId} LIMIT 1`;
    if(!store)return res.sendStatus(404);
    const results=await db.$transaction(async tx=>{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId+':supplier-item-mapping'}))`;
      const out=[];
      for(const m of input.mappings){
        const code=normalizeSupplierItemCode(m.supplierItemCode);
        const [supplier]=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${m.supplierId} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;
        if(!supplier){out.push({supplierId:m.supplierId,supplierItemCode:code,ok:false,reason:"SUPPLIER_NOT_FOUND"});continue}
        const [product]=await tx.$queryRaw`SELECT "id","name" FROM "Product" WHERE "id"=${m.productId} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;
        if(!product){out.push({supplierId:m.supplierId,supplierItemCode:code,ok:false,reason:"PRODUCT_NOT_FOUND"});continue}
        const [current]=await tx.$queryRaw`SELECT "id","productId","unitsPerPackage" FROM "SupplierProductMapping"
          WHERE "companyId"=${companyId} AND "supplierId"=${m.supplierId} AND "supplierItemCode"=${code} FOR UPDATE`;
        const units=m.unitsPerPackage===undefined?(current?.unitsPerPackage==null?null:Number(current.unitsPerPackage)):m.unitsPerPackage;
        if(current&&current.productId===m.productId&&(current.unitsPerPackage==null?null:Number(current.unitsPerPackage))===units){
          // Ίδια αντιστοίχιση, αλλά την επιβεβαίωσε άνθρωπος: γράφεται, ώστε να σταματήσει η ερώτηση «δεν μοιάζει η κάρτα» (30/12/2026).
          await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
            VALUES (${crypto.randomUUID()},${companyId},${input.storeId},${req.user.operatorId||null},${req.user.id},'SUPPLIER_ITEM_MAPPING_SET',
              ${JSON.stringify({supplierId:m.supplierId,supplierItemCode:code,productId:m.productId,previousProductId:m.productId,unitsPerPackage:units,reason:input.reason,confirmedUnchanged:true,stockChanged:false})}::jsonb)`;
          out.push({supplierId:m.supplierId,supplierItemCode:code,productId:m.productId,ok:true,unchanged:true});continue}
        if(current)await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "productId"=${m.productId},"unitsPerPackage"=${units},
            "confirmedByUserId"=${req.user.id},"confirmedAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${current.id}`;
        else await tx.$executeRaw`INSERT INTO "SupplierProductMapping" ("id","companyId","supplierId","supplierItemCode","productId","lastDescription","unitsPerPackage","usageCount","confirmedByUserId","confirmedAt","lastSeenAt","createdAt","updatedAt")
            VALUES (${crypto.randomUUID()},${companyId},${m.supplierId},${code},${m.productId},${product.name},${units},0,${req.user.id},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`;
        await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
          VALUES (${crypto.randomUUID()},${companyId},${input.storeId},${req.user.operatorId||null},${req.user.id},'SUPPLIER_ITEM_MAPPING_SET',
            ${JSON.stringify({supplierId:m.supplierId,supplierItemCode:code,productId:m.productId,previousProductId:current?.productId||null,unitsPerPackage:units,reason:input.reason,stockChanged:false})}::jsonb)`;
        out.push({supplierId:m.supplierId,supplierItemCode:code,productId:m.productId,ok:true,...(current?{previousProductId:current.productId}:{created:true})});
      }
      return out;
    },{timeout:60000});
    res.json({ok:results.every(r=>r.ok),done:results.filter(r=>r.ok&&!r.unchanged).length,unchanged:results.filter(r=>r.unchanged).length,refused:results.filter(r=>!r.ok).length,results});
  }catch(error){next(error)}};
}
