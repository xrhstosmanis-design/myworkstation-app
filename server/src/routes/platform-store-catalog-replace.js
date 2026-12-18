import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {auth} from "../middleware/auth.js";
import {buildCatalogReplacePlan,commitCatalogReplace,publicPlan,catalogReplaceAuditDDL,CatalogReplaceError} from "../services/store-catalog-replace.js";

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

export default router;
