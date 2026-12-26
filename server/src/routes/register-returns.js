import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {runSchemaBootstrap} from "../hot-table-schema.js";
import {ensureRegisterReturnSchema,readRegisterReturns,recordRegisterReturnAction,settleRegisterReturnsSchema,reopenRegisterReturnSchema} from "../services/register-returns.js";

const router=Router();
const dateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const route=handler=>async(req,res)=>{
  try{await handler(req,res)}
  catch(error){
    if(error?.name==="ZodError")return res.status(400).json({error:"Το διάστημα δεν είναι έγκυρο."});
    if(error?.status)return res.status(error.status).json({error:error.message});
    console.error("Register returns:",error?.code||error?.name);res.status(500).json({error:"Δεν ολοκληρώθηκε η ενέργεια. Ανανέωσε τη λίστα πριν δοκιμάσεις ξανά."});
  }
};
async function ownedStore(id,companyId){
  const store=await prisma.store.findFirst({where:{id,companyId,active:true},select:{id:true}});
  if(!store)throw Object.assign(new Error("Δεν βρέθηκε ενεργό κατάστημα."),{status:404});
  return store;
}
// Returns the fiscal register never received. BackOffice only; staff grants and till operators stay out.
function requireRegisterReturns(req,{write=false}={}){
  const roles=write?["OWNER","ADMIN"]:["OWNER","ADMIN","MANAGER"];
  if(req.user?.staffAccess===true||req.user?.tokenType==="STORE_OPERATOR"||!roles.includes(req.user?.role))throw Object.assign(new Error(write?"Μόνο ο Ιδιοκτήτης μπορεί να τακτοποιήσει επιστροφές.":"Δεν έχεις δικαίωμα προβολής επιστροφών."),{status:403});
}
router.get("/stores/:storeId/register-returns",route(async(req,res)=>{
  requireRegisterReturns(req);
  const from=dateSchema.parse(req.query.from),to=dateSchema.parse(req.query.to);
  if(from>to)return res.status(400).json({error:"Το διάστημα δεν είναι έγκυρο."});
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  res.json({from,to,storeId:store.id,canSettle:["OWNER","ADMIN"].includes(req.user.role),...await readRegisterReturns(prisma,{companyId:req.user.companyId,storeId:store.id,from,to})});
}));
for(const [path,action,schema] of [["settle","SETTLED",settleRegisterReturnsSchema],["reopen","REOPENED",reopenRegisterReturnSchema]])router.post(`/stores/:storeId/register-returns/${path}`,route(async(req,res)=>{
  requireRegisterReturns(req,{write:true});
  const parsed=schema.safeParse(req.body||{});
  if(!parsed.success)return res.status(400).json({error:parsed.error.issues.find(issue=>issue.code==="custom"&&issue.message!=="Invalid input")?.message||"Συμπλήρωσε σωστά τα στοιχεία της τακτοποίησης."});
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  await ensureRegisterReturnSchema(prisma,runSchemaBootstrap);
  res.status(201).json(await recordRegisterReturnAction(prisma,{companyId:req.user.companyId,storeId:store.id,actor:{id:req.user.id,name:req.user.fullName||req.user.email||"Ιδιοκτήτης"}},action,parsed.data));
}));

export default router;
