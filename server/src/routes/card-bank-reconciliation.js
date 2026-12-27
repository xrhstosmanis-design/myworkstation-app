import {Router} from "express";
import * as XLSX from "../lib/xlsx.js";
import {z} from "zod";
import {requireStoreModule} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {CARD_BANK_DEFAULTS,cardDayRange,cardDaysFromShifts,decodeBankCsv,isCardCredit,parseCsvText,parseBankStatement,reconcileCardsWithBank} from "../lib/card-bank-reconciliation.js";

export const CARD_BANK_MODULE="CASH_CONTROL";
const schema=z.object({
  storeId:z.string().trim().min(1),
  filename:z.string().trim().min(1).max(180),
  dataBase64:z.string().min(20).max(11500000),
  includeAllCredits:z.boolean().optional(),
  maxFeePct:z.number().min(0).max(10).optional(),
  maxLagDays:z.number().int().min(0).max(10).optional()
});

// Μόνο ανάγνωση βαρδιών του επιλεγμένου καταστήματος (storeId + companyId).
export function readCardShifts(db,{storeId,companyId,from,to}){
  return db.$queryRaw`
    SELECT s."id",to_char(s."openedAt" AT TIME ZONE 'Europe/Athens','YYYY-MM-DD') AS "day",s."openedAt",s."status",
      s."terminalPos",COALESCE(NULLIF(s."openedByName",''),s."closedByName") AS "operatorName",
      s."cardSales"::float8 AS "cardSales",s."eftposTotal"::float8 AS "eftposTotal"
    FROM "CashShiftSession" s
    WHERE s."storeId"=${storeId} AND s."companyId"=${companyId}
      AND s."openedAt">=((${from}::date)::timestamp AT TIME ZONE 'Europe/Athens')
      AND s."openedAt"<(((${to}::date)+1)::timestamp AT TIME ZONE 'Europe/Athens')
    ORDER BY s."openedAt"`;
}

const router=Router();
router.post("/card-bank/preview",requireStoreModule(CARD_BANK_MODULE),async(req,res,next)=>{
  try{
    res.set("Cache-Control","no-store");
    if((req.user?.staffAccess===true&&req.staffOwnerAction!=="payments.card-bank")||req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Ο έλεγχος καρτών με την τράπεζα είναι διαθέσιμος μόνο σε ιδιοκτήτη, υπεύθυνο ή Super Admin.",code:"ROLE_MODULE_DENIED"});
    const parsed=schema.safeParse(req.body||{});
    if(!parsed.success)return res.status(400).json({error:"Επίλεξε κατάστημα και αρχείο κινήσεων τράπεζας."});
    const body=parsed.data;
    if(!/\.(xlsx|xls|csv)$/i.test(body.filename))return res.status(400).json({error:"Επίλεξε Excel (.xlsx/.xls) ή CSV από την τράπεζα."});
    const bytes=Buffer.from(body.dataBase64,"base64");
    if(bytes.length<20||bytes.length>8*1024*1024)return res.status(400).json({error:"Το αρχείο πρέπει να είναι έως 8 MB."});
    let matrix;
    try{
      if(/\.csv$/i.test(body.filename))matrix=parseCsvText(decodeBankCsv(bytes));
      else{
      const workbook=XLSX.read(bytes,{type:"buffer",cellDates:true});
      const sheet=workbook.SheetNames[0];
      if(!sheet)return res.status(400).json({error:"Το αρχείο δεν έχει φύλλο δεδομένων."});
      matrix=XLSX.utils.sheet_to_json(workbook.Sheets[sheet],{header:1,defval:"",raw:true,blankrows:false});
      }
    }catch{return res.status(400).json({error:"Το αρχείο δεν διαβάστηκε ως Excel/CSV."})}
    let statement;
    try{statement=parseBankStatement(matrix)}catch(error){return res.status(400).json({error:error.message})}
    const options={...CARD_BANK_DEFAULTS,...(body.maxFeePct!=null?{maxFeePct:body.maxFeePct}:{}),...(body.maxLagDays!=null?{maxLagDays:body.maxLagDays}:{})};
    const cardCredits=statement.credits.filter(c=>isCardCredit(c.description));
    const credits=body.includeAllCredits?statement.credits:cardCredits;
    const range=cardDayRange(statement.credits,options);
    if(range.error)return res.status(400).json({error:range.error});
    const {id:storeId,companyId}=req.targetStore;
    const shifts=await readCardShifts(prisma,{storeId,companyId,from:range.from,to:range.to});
    const cardDays=cardDaysFromShifts(shifts);
    const result=reconcileCardsWithBank({cardDays,credits,statementFrom:range.statementFrom,statementTo:range.statementTo,options});
    res.json({
      previewOnly:true,storeId,filename:body.filename,headerRow:statement.headerRow,
      statementFrom:range.statementFrom,statementTo:range.statementTo,shiftsFrom:range.from,shiftsTo:range.to,
      creditsInFile:statement.credits.length,cardCreditsInFile:cardCredits.length,otherCredits:statement.credits.length-cardCredits.length,
      includeAllCredits:Boolean(body.includeAllCredits),skippedRows:statement.skipped,
      cardDays,
      ...result
    });
  }catch(error){next(error)}
});
export default router;
