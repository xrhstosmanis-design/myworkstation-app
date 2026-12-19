import {Router} from "express";
import {z} from "zod";
import {requireStoreModule} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {readOperatorAnomalyRows} from "../services/operator-anomalies-source.js";
import {buildOperatorAnomalies,resolveAnomalyRange} from "../lib/operator-anomalies.js";

export const OPERATOR_ANOMALIES_MODULE="OPERATOR_ANOMALIES";
const dateRe=/^\d{4}-\d{2}-\d{2}$/;
const querySchema=z.object({
  storeId:z.string().trim().min(1),
  from:z.string().regex(dateRe).optional(),
  to:z.string().regex(dateRe).optional()
});

// Η ανάγνωση (μόνο SELECT, storeId+companyId) ζει στο services/operator-anomalies-source.js:
// a."storeId"=${storeId} AND a."companyId"=${companyId}
export {readOperatorAnomalyRows};

const router=Router();
router.get("/operator-anomalies",requireStoreModule(OPERATOR_ANOMALIES_MODULE),async(req,res,next)=>{
  try{
    res.set("Cache-Control","no-store");
    // Οικονομική/αξιολογική πληροφορία: μόνο ιδιοκτήτης, υπεύθυνος, Super Admin.
    if(req.user?.staffAccess===true||req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Η προβολή είναι διαθέσιμη μόνο σε ιδιοκτήτη, υπεύθυνο ή Super Admin.",code:"ROLE_MODULE_DENIED"});
    const parsed=querySchema.safeParse(req.query);
    if(!parsed.success)return res.status(400).json({error:"Συμπλήρωσε κατάστημα και ημερομηνίες στη μορφή ΕΕΕΕ-ΜΜ-ΗΗ."});
    const range=resolveAnomalyRange(parsed.data);
    if(range.error)return res.status(400).json({error:range.error});
    const {id:storeId,companyId}=req.targetStore;
    const rows=await readOperatorAnomalyRows(prisma,{storeId,companyId,from:range.from,to:range.to});
    res.json({storeId,from:range.from,to:range.to,days:range.days,timeZone:"Europe/Athens",generatedAt:new Date().toISOString(),...buildOperatorAnomalies(rows)});
  }catch(error){next(error)}
});
export default router;
