// 26/12/2026: κανόνας προμηθευτή «πάντα έξοδο, όχι εμπόρευμα» — βλ. lib/supplier-expense-rule.js.
// Μόνο Ιδιοκτήτης ή Super Admin (ο κανόνας δημιουργεί αυτόματα εγκεκριμένα έξοδα).
import {z} from "zod";
import {prisma} from "../prisma.js";
import {SUPPLIER_EXPENSE_CATEGORIES,listSupplierExpenseRules,setSupplierExpenseRule} from "../lib/supplier-expense-rule.js";

const roles=new Set(["SUPER_ADMIN","OWNER"]);
export const maySetSupplierExpenseRule=req=>req.user?.staffAccess!==true&&req.user?.tokenType!=="STORE_OPERATOR"&&roles.has(req.user?.role);
const body=z.object({storeId:z.string().min(1).max(180),supplierId:z.string().min(1).max(180),
  category:z.enum(Object.keys(SUPPLIER_EXPENSE_CATEGORIES)).optional(),reason:z.string().trim().min(3).max(140).optional(),remove:z.boolean().optional()})
  .strict().refine(b=>b.remove===true||(b.category&&b.reason),{message:"Χρειάζεται κατηγορία και αιτιολογία."});

export function createSupplierExpenseRuleHandlers({db=prisma}={}){
  return {
    async list(req,res,next){try{
      if(!maySetSupplierExpenseRule(req))return res.sendStatus(403);
      const supplierId=typeof req.query.supplierId==="string"&&req.query.supplierId.length<=180?req.query.supplierId:null;
      const [supplier]=supplierId?await db.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${supplierId} AND "companyId"=${req.user.companyId} LIMIT 1`:[];
      res.json({rules:await listSupplierExpenseRules(db,req.user.companyId),categories:SUPPLIER_EXPENSE_CATEGORIES,...(supplierId?{supplier:supplier||null}:{})});
    }catch(e){next(e)}},
    async set(req,res,next){try{
      if(!maySetSupplierExpenseRule(req))return res.sendStatus(403);
      const b=body.parse(req.body||{});
      const [store]=await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${b.storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
      if(!store)return res.sendStatus(404);
      const r=await setSupplierExpenseRule(db,req,{storeId:b.storeId,supplierId:b.supplierId,category:b.category,reason:b.reason,remove:b.remove===true});
      res.status(r.ok?200:r.status||400).json(r);
    }catch(e){next(e)}}
  };
}
