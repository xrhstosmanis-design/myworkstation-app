import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {auth} from "../middleware/auth.js";
import {buildCatalogReplacePlan,commitCatalogReplace,publicPlan,catalogReplaceAuditDDL,CatalogReplaceError} from "../services/store-catalog-replace.js";
import {buildCatalogEmptyPlan,commitCatalogEmpty,EMPTY_CONFIRMATION} from "../services/store-catalog-empty.js";

// Super Admin only: /api/platform/master-catalog/catalog-replace
const router=Router();
const allowed=req=>req.user?.isSuperAdmin===true||req.user?.platformRole==="SUPER_ADMIN";
router.use(auth);
router.use((req,res,next)=>allowed(req)?next():res.status(403).json({error:"Απαιτείται πρόσβαση Platform Super Admin."}));

let schemaReady;
router.use(async(req,res,next)=>{
  try{
    if(!schemaReady)schemaReady=prisma.$executeRawUnsafe(catalogReplaceAuditDDL).catch(error=>{schemaReady=undefined;throw error});
    await schemaReady;next();
  }catch(error){next(error)}
});

const storesSchema=z.object({sourceStoreId:z.string().min(1),destinationStoreId:z.string().min(1),
  createMissingDepartments:z.boolean().default(false),overrides:z.record(z.string().min(1),z.string().min(1)).default({})});
const commitSchema=storesSchema.extend({token:z.string().length(64),confirm:z.literal(true),destinationStoreName:z.string().min(1)});
const fail=(res,next,error)=>{
  if(error?.name==="ZodError")return res.status(400).json({error:"Η αίτηση δεν είναι έγκυρη."});
  if(error instanceof CatalogReplaceError)return res.status(error.status).json({error:error.message,plan:error.details||undefined});
  next(error);
};

router.post("/preview",async(req,res,next)=>{
  try{res.json(publicPlan(await buildCatalogReplacePlan(prisma,storesSchema.parse(req.body||{}))))}
  catch(error){fail(res,next,error)}
});

router.get("/status",async(req,res,next)=>{
  try{
    const destinationStoreId=String(req.query.destinationStoreId||""),since=new Date(String(req.query.since||""));
    if(!destinationStoreId||Number.isNaN(since.getTime()))return res.status(400).json({error:"Η αίτηση δεν είναι έγκυρη."});
    const [row]=await prisma.$queryRawUnsafe(`SELECT "id","productIdsJson" AS data,"createdCount","excludedCount" FROM "PlatformStoreCatalogTransferAudit"
      WHERE "destinationStoreId"=$1 AND "createdAt">=$2::timestamptz AND "productIdsJson"->>'kind'='CATALOG_REPLACE' ORDER BY "createdAt" DESC LIMIT 1`,destinationStoreId,since.toISOString());
    if(!row)return res.json({done:false});
    const destination=row.data?.summary?.destination||{},source=row.data?.summary?.source||{};
    res.json({done:true,result:{ok:true,auditId:row.id,createdProducts:Number(row.createdCount||0),skippedProducts:Number(row.excludedCount||0),
      deletedProducts:Number(destination.toDelete||0),archivedProducts:Number(destination.toArchive||0),keptDestinationPrice:Number(source.keptDestinationPrice||0),
      createdDepartments:(row.data?.summary?.newDepartments||[]).length}});
  }catch(error){next(error)}
});

router.post("/commit",async(req,res,next)=>{
  try{
    const body=commitSchema.parse(req.body||{});
    const result=await prisma.$transaction(async tx=>{
      const [store]=await tx.$queryRawUnsafe(`SELECT "name" FROM "Store" WHERE "id"=$1`,body.destinationStoreId);
      if(!store||store.name.trim()!==body.destinationStoreName.trim())
        throw new CatalogReplaceError("Το όνομα του καταστήματος προορισμού δεν ταιριάζει.",400);
      return commitCatalogReplace(tx,{...body,actorId:req.user?.id});
    },{maxWait:20000,timeout:600000});
    res.json(result);
  }catch(error){fail(res,next,error)}
});

// Empty a store's catalogue (hand over blank): preview, commit, status.
const emptySchema=z.object({storeId:z.string().min(1)});
const emptyCommitSchema=emptySchema.extend({token:z.string().length(64),storeName:z.string().min(1),confirmation:z.literal(EMPTY_CONFIRMATION)});

router.post("/empty/preview",async(req,res,next)=>{
  try{res.json(publicPlan(await buildCatalogEmptyPlan(prisma,emptySchema.parse(req.body||{}))))}
  catch(error){fail(res,next,error)}
});

router.get("/empty/status",async(req,res,next)=>{
  try{
    const storeId=String(req.query.storeId||""),since=new Date(String(req.query.since||""));
    if(!storeId||Number.isNaN(since.getTime()))return res.status(400).json({error:"Η αίτηση δεν είναι έγκυρη."});
    const [row]=await prisma.$queryRawUnsafe(`SELECT "id","productIdsJson"->'summary' AS summary FROM "PlatformStoreCatalogTransferAudit"
      WHERE "destinationStoreId"=$1 AND "createdAt">=$2::timestamptz AND "productIdsJson"->>'kind'='CATALOG_EMPTY' ORDER BY "createdAt" DESC LIMIT 1`,storeId,since.toISOString());
    if(!row)return res.json({done:false});
    res.json({done:true,result:{ok:true,auditId:row.id,store:row.summary?.store,deletedProducts:Number(row.summary?.toDelete||0),
      archivedProducts:Number(row.summary?.toArchive||0),deletedBarcodes:Number(row.summary?.barcodes||0)}});
  }catch(error){next(error)}
});

router.post("/empty/commit",async(req,res,next)=>{
  try{
    const body=emptyCommitSchema.parse(req.body||{});
    const result=await prisma.$transaction(async tx=>{
      const [store]=await tx.$queryRawUnsafe(`SELECT "name" FROM "Store" WHERE "id"=$1`,body.storeId);
      if(!store||store.name.trim()!==body.storeName.trim())throw new CatalogReplaceError("Το όνομα του καταστήματος δεν ταιριάζει.",400);
      return commitCatalogEmpty(tx,{storeId:body.storeId,token:body.token,actorId:req.user?.id});
    },{maxWait:20000,timeout:600000});
    res.json(result);
  }catch(error){fail(res,next,error)}
});

export default router;
