import {runSchemaBootstrap} from "../hot-table-schema.js";
import {readCashExpenseEvidence,cashExpenseFindings} from "../services/cash-expense-evidence.js";
import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {readCashReviewEvidence} from "../services/cash-review-evidence.js";
import {effectiveModuleEnabled} from "../middleware/module-access.js";
import {declaredEftpos} from "../../../shared/declared-eftpos.mjs";
import {confirmedExplanationBalance,readCashReviewSnapshot,sameCashReviewSnapshot} from "../services/cash-review-balance.js";
import {partitionCashAuditEvents} from "../services/cash-audit-association.js";
import {resolveCashReportPeriod} from "../services/cash-report-period.js";
import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { auth } from "../middleware/auth.js";
import { sendEmail } from "../services/mail.js";
import {ensurePosSaleSafetySchema} from "../pos-sale-safety.js";
import {buildKatShiftReconciliation} from "../kat-shift-reconciliation.js";
import {readReceiptNumbering} from "../services/cash-receipt-numbering.js";
import {readPendingInvoices,checkClosePendingInvoices,recordClosePendingInvoices} from "../services/pos-pending-invoices.js";
import {verifyShiftCloseCredential} from "../services/shift-close-card.js";
import {requireStaffAction} from '../services/backoffice-staff-access.js';
import {casualOperatorExpired} from "../services/casual-shift.js";
import {normalizeWorkCard} from "../workforce-card-code.js";
import {legacyCashControlRule as legacyStoreRule} from "../services/cash-control-rules.js";

const router = Router();
let tablesPromise;

const tableStatements = [
  `CREATE TABLE IF NOT EXISTS "CashShiftSession" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalPos" TEXT NOT NULL DEFAULT 'MAIN',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "shiftLabel" TEXT NOT NULL DEFAULT 'Βάρδια',
    "openedBy" TEXT NOT NULL,
    "openedByName" TEXT,
    "openedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "openingDrawer" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "openingCustody" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "openingCoins" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "openingSafe" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "openingOperational" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "expectedOpeningOperational" NUMERIC(14,2) DEFAULT 0,
    "openingVariance" NUMERIC(14,2) DEFAULT 0,
    "openingNote" TEXT,
    "closedBy" TEXT,
    "closedByName" TEXT,
    "closedAt" TIMESTAMPTZ,
    "cashSales" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "cardSales" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "eftposTotal" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "cardVariance" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "duplicateReviewJson" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "expenses" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "closingDrawer" NUMERIC(14,2),
    "closingCustody" NUMERIC(14,2),
    "closingCoins" NUMERIC(14,2),
    "closingSafe" NUMERIC(14,2),
    "expectedOperational" NUMERIC(14,2),
    "actualOperational" NUMERIC(14,2),
    "variance" NUMERIC(14,2),
    "nextOpeningTotal" NUMERIC(14,2),
    "closingNote" TEXT,
    "closeReconciliationStatus" TEXT,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "openedByName" TEXT`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "closedByName" TEXT`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "expectedOpeningOperational" NUMERIC(14,2) DEFAULT 0`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "openingVariance" NUMERIC(14,2) DEFAULT 0`,
  `ALTER TABLE "CashShiftSession" ALTER COLUMN "expectedOpeningOperational" DROP NOT NULL, ALTER COLUMN "openingVariance" DROP NOT NULL`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "eftposTotal" NUMERIC(14,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "cardVariance" NUMERIC(14,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "closeReconciliationStatus" TEXT`,
  `ALTER TABLE "CashShiftSession" ALTER COLUMN "eftposTotal" DROP NOT NULL, ALTER COLUMN "cardVariance" DROP NOT NULL`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "duplicateReviewJson" JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "terminalPos" TEXT NOT NULL DEFAULT 'MAIN'`,
  `DROP INDEX IF EXISTS "CashShiftSession_one_open_per_store_idx"`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CashShiftSession_one_open_per_terminal_idx" ON "CashShiftSession" ("storeId","terminalPos") WHERE "status"='OPEN'`,
  `CREATE INDEX IF NOT EXISTS "CashShiftSession_store_opened_idx" ON "CashShiftSession" ("storeId", "openedAt" DESC)`,
  `CREATE TABLE IF NOT EXISTS "CashControlStoreRule" (
    "storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"mode" TEXT NOT NULL DEFAULT 'FULL',
    "deliveryTerminalPattern" TEXT NOT NULL DEFAULT 'DELIVERY',"carryOverEnabled" BOOLEAN NOT NULL DEFAULT true,
    "posEftposEnabled" BOOLEAN NOT NULL DEFAULT true,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS "CashControlReview" (
    "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"sessionId" TEXT NOT NULL,
    "decision" TEXT NOT NULL,"amount" NUMERIC(14,2) NOT NULL DEFAULT 0,"note" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,"snapshotJson" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE "CashControlReview" ADD COLUMN IF NOT EXISTS "snapshotJson" JSONB NOT NULL DEFAULT '{}'::jsonb`,
  `CREATE INDEX IF NOT EXISTS "CashControlReview_session_idx" ON "CashControlReview" ("sessionId","createdAt")`,
  `CREATE TABLE IF NOT EXISTS "StoreTransaction" (
    "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"sessionId" TEXT,
    "type" TEXT NOT NULL,"amount" NUMERIC(14,2) NOT NULL,"description" TEXT,"supplierName" TEXT,
    "subtractFromShift" BOOLEAN NOT NULL DEFAULT false,"actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "reversedAt" TIMESTAMPTZ,"reversedBy" TEXT,"reversedByName" TEXT,"reversalReason" TEXT
  )`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "subtractFromShift" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentData" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentMimeType" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentFilename" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentChecksum" TEXT`,
  `CREATE TABLE IF NOT EXISTS "PaymentDeviceRouteAttempt" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"saleId" TEXT NOT NULL,"sessionId" TEXT NOT NULL,"terminalPos" TEXT NOT NULL,"channel" TEXT NOT NULL,"fiscalDeviceCode" TEXT NOT NULL,"eftposDeviceCode" TEXT NOT NULL,"role" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'PLANNED',"fallbackUsed" BOOLEAN NOT NULL DEFAULT FALSE,"amount" NUMERIC(14,2) NOT NULL,"idempotencyKey" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),UNIQUE("storeId","idempotencyKey"))`
];

async function ensureTables(){
  if(!tablesPromise){tablesPromise=(async()=>{await runSchemaBootstrap(prisma,tableStatements,{lockTimeout:"3s"})})().catch(error=>{tablesPromise=undefined;throw error})}
  return tablesPromise;
}

export async function ensureCashControlSchema(){return ensureTables()}

async function requireCashAccess(req,res,next){
  if(req.user?.staffAccess===true&&req.method==='GET'&&req.staffGrant?.capability==='shifts.read'){
    const target=req.path.match(/^\/stores\/([^/]+)\/reporting-overview$/);
    if(target&&target[1]===req.user.storeId)return next();
  }
  if(req.user?.staffAccess===true&&req.method==='GET'&&req.staffGrant?.capability==='sales.read')return next();
  if(req.user?.staffAccess===true&&req.method==='GET'&&req.staffGrant?.capability==='shifts.close'&&req.path.endsWith('/close-context'))return next();
  if(req.user?.staffAccess===true&&req.method==='POST'&&req.staffGrant?.capability==='shifts.close')return next();
  const backoffice=req.user?.tokenType!=="STORE_OPERATOR"&&["OWNER","ADMIN","MANAGER"].includes(req.user?.role);
  if(backoffice)return next();
  if(req.user?.tokenType!=="STORE_OPERATOR")return res.status(403).json({error:"Δεν έχεις δικαίωμα πρόσβασης στον Έλεγχο Ταμείου."});
  const permissions=req.user?.permissions||[],path=String(req.originalUrl||"").split("?")[0];
  if(req.method==="POST"&&/\/stores\/[^/]+\/attendance-(?:card\/scan|pin\/submit)$/.test(path))return next();
  // POS needs only the status of its bound terminal's shift, not cash totals.
  if(req.method==="GET"&&/\/api\/(?:cash|cash-control)\/stores\/[^/]+\/shift-status$/.test(path))return next();
  if(req.method==="GET"&&/\/api\/(?:cash|cash-control)\/stores\/[^/]+\/overview$/.test(path)&&permissions.includes("CASH_OVERVIEW"))return next();
  if(req.method==="POST"&&/\/stores\/[^/]+\/sessions\/open$/.test(path)){
    const rows=await prisma.$queryRaw`SELECT COALESCE(p."permissions",'{}'::jsonb) AS "permissions" FROM "StoreOperatorCredential" c LEFT JOIN "StoreOperatorProfile" p ON p."storeId"=c."storeId" AND p."employeeId"=c."employeeId" WHERE c."id"=${req.user.operatorId||req.user.id} AND c."companyId"=${req.user.companyId} AND c."active"=TRUE LIMIT 1`;
    const profile=rows[0]?.permissions&&typeof rows[0].permissions==="object"?rows[0].permissions:{};
    if(profile.initialCash===true)return next();
    return res.status(403).json({error:"Δεν έχεις δικαίωμα «με αρχικό Ταμείο» από το BackOffice."});
  }
  if(req.method==="POST"&&/\/sessions\/[^/]+\/close$/.test(path)){
    const rows=await prisma.$queryRaw`
      SELECT COALESCE(p."permissions",'{}'::jsonb) AS "permissions"
      FROM "StoreOperatorCredential" c
      LEFT JOIN "StoreOperatorProfile" p
        ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
      WHERE c."id"=${req.user.operatorId||req.user.id} AND c."companyId"=${req.user.companyId} AND c."active"=TRUE
      LIMIT 1
    `;
    const profile=rows[0]?.permissions&&typeof rows[0].permissions==="object"?rows[0].permissions:{};
    if(profile.closeShift===true)return next();
    return res.status(403).json({error:"Δεν έχεις δικαίωμα «Κλείσιμο βάρδιας (PoS)» από το BackOffice."});
  }
  if(permissions?.includes("CASH_CONTROL"))return next();
  return res.status(403).json({error:"Δεν έχεις δικαίωμα πρόσβασης στον Έλεγχο Ταμείου."});
}
function assertStoreAccess(req,storeId){if((req.user?.tokenType==="STORE_OPERATOR"||req.user?.staffAccess===true)&&req.user.storeId!==storeId){const error=new Error("Ο προσωπικός κωδικός ισχύει μόνο για το δικό σου κατάστημα.");error.status=403;throw error}}
async function ownedStore(storeId,companyId,db=prisma){const store=await db.store.findFirst({where:{id:storeId,companyId,active:true}});if(!store){const error=new Error("Δεν βρέθηκε ενεργό κατάστημα.");error.status=404;throw error}return store}
async function requestTerminal(req){
  const testTerminal=(process.env.CI==="true"||process.env.NODE_ENV==="test"||process.env.MWS_E2E_TERMINAL_OVERRIDE==="1")?String(req.query?.mwsTerminal||req.headers?.["x-mws-terminal-pos"]||req.body?.terminalPos||"").trim():"";
  if(testTerminal)return testTerminal.toUpperCase().slice(0,120);
  if(req.user?.tokenType==="STORE_OPERATOR"){
    const liveTerminal=String(req.user?.terminalPos||"").trim();
    if(liveTerminal)return liveTerminal.toUpperCase().slice(0,120);
    const rows=await prisma.$queryRaw`SELECT COALESCE(NULLIF(TRIM(p."terminalPos"),''),'MAIN') AS "terminalPos" FROM "StoreOperatorProfile" p WHERE p."companyId"=${req.user.companyId} AND p."storeId"=${req.user.storeId} AND p."employeeId"=${req.user.employeeId} LIMIT 1`;
    return String(rows[0]?.terminalPos||rows[0]?.terminalpos||"MAIN").trim().toUpperCase().slice(0,120)||"MAIN";
  }
  return String(req.headers?.["x-mws-terminal-pos"]||"MAIN").trim().toUpperCase().slice(0,120)||"MAIN";
}

const amount=z.coerce.number().finite().min(0).max(999999999).default(0);
const openSchema=z.object({shiftLabel:z.string().trim().min(2).max(80).default("Βάρδια"),drawer:amount,custody:amount,coins:amount,safe:amount,note:z.string().trim().max(1000).optional().nullable(),safeReason:z.string().trim().max(1000).optional().nullable()});
// Net ledger totals may be negative after returns; physical counts remain nonnegative.
const ledgerAmount=z.coerce.number().finite().min(-999999999).max(999999999).default(0);
const closeSchema=z.object({pendingInvoiceAcknowledged:z.boolean().optional().default(false),pendingInvoiceFingerprint:z.string().regex(/^[0-9a-f]{64}$/).optional(),cardCode:z.string().max(120).optional(),pin:z.string().regex(/^\d{4,8}$/).optional(),closeCredentialMethod:z.enum(["CARD","PIN"]).optional(),cashSales:ledgerAmount,cardSales:ledgerAmount,eftposTotal:z.preprocess(value=>declaredEftpos(value)??NaN,z.number().finite().min(0).max(999999999)),expenses:ledgerAmount,drawer:amount,custody:amount,coins:amount,safe:amount,note:z.string().trim().max(1000).optional().nullable(),safeReason:z.string().trim().max(1000).optional().nullable(),forceCloseWithShortage:z.boolean().optional().default(false)}).superRefine((body,ctx)=>{if((body.pin&&String(body.cardCode||"").trim())||(body.pin&&body.closeCredentialMethod!=="PIN")||(body.closeCredentialMethod==="PIN"&&!body.pin))ctx.addIssue({code:z.ZodIssueCode.custom,path:["closeCredentialMethod"],message:"Επίλεξε μόνο κάρτα ή προσωπικό PIN για το κλείσιμο."})});
const reportDateSchema=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const reviewSchema=z.object({decision:z.enum(["EXPLANATION","CONFIRMED_SHORTAGE","REVIEWED_NO_CHANGE"]),amount:z.coerce.number().finite().min(0).max(999999999).default(0),note:z.string().trim().min(5).max(1000)}).superRefine((value,ctx)=>{if(value.decision==="EXPLANATION"&&value.amount<=0)ctx.addIssue({code:z.ZodIssueCode.custom,path:["amount"],message:"Η εξήγηση χρειάζεται θετικό ποσό."})});

function money(value){return Number(value||0)}
function normalize(row){
  if(!row)return null;
  const fields=["openingDrawer","openingCustody","openingCoins","openingSafe","openingOperational","expectedOpeningOperational","openingVariance","cashSales","cardSales","eftposTotal","cardVariance","expenses","closingDrawer","closingCustody","closingCoins","closingSafe","expectedOperational","actualOperational","variance","nextOpeningTotal"];
  const result={...row};for(const field of fields)result[field]=row[field]==null?null:money(row[field]);result.duplicateReview=Array.isArray(row.duplicateReviewJson)?row.duplicateReviewJson:[];return result;
}

async function findConsecutiveDuplicateSales(db,companyId,storeId,from,to){
  const rows=await db.$queryRaw`
    SELECT s."id",s."occurredAt",s."total",l."productId",l."description",l."quantity",l."unitPrice",l."discount",l."lineTotal"
    FROM "Sale" s JOIN "SaleLine" l ON l."saleId"=s."id"
    WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED' AND s."occurredAt">=${from} AND s."occurredAt"<=${to}
    ORDER BY s."occurredAt",s."id",COALESCE(l."productId",''),l."description",l."id"`;
  const sales=[];for(const row of rows){let sale=sales[sales.length-1];if(!sale||sale.id!==row.id){sale={id:row.id,occurredAt:row.occurredAt,total:money(row.total),lines:[]};sales.push(sale)}sale.lines.push({productId:row.productId||null,description:row.description,quantity:money(row.quantity),unitPrice:money(row.unitPrice),discount:money(row.discount),lineTotal:money(row.lineTotal)})}
  const signature=sale=>JSON.stringify({total:sale.total,lines:sale.lines.map(line=>[line.productId||line.description,line.quantity,line.unitPrice,line.discount,line.lineTotal])}),matches=[];
  for(let index=1;index<sales.length;index++){const previous=sales[index-1],current=sales[index];if(signature(previous)!==signature(current))continue;matches.push({firstSaleId:previous.id,secondSaleId:current.id,firstAt:previous.occurredAt,secondAt:current.occurredAt,total:current.total,products:current.lines.map(line=>`${line.description} × ${line.quantity}`)})}
  return matches;
}

async function authoritativeShiftTotals(db,companyId,storeId,sessionId){
  const rows=await db.$queryRaw`
    SELECT COALESCE(SUM("amount") FILTER (WHERE "type" IN ('SALE_CASH','CUSTOMER_RECEIPT_CASH') AND "reversedAt" IS NULL),0) AS "cashSales",
      COALESCE(SUM("amount") FILTER (WHERE "type" IN ('SALE_CARD','SALE_IRIS','CUSTOMER_RECEIPT_CARD') AND "reversedAt" IS NULL),0) AS "cardSales",
      COALESCE(SUM("amount") FILTER (WHERE "type"='TRANSFER_AMOUNT' AND "reversedAt" IS NULL),0) AS "transferIn",
      COALESCE(SUM("amount") FILTER (WHERE "type"='TRANSFER_OUT' AND "reversedAt" IS NULL),0) AS "transferOut",
      COALESCE(SUM("amount") FILTER (WHERE "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE','BANK_DEPOSIT') AND "subtractFromShift"=true AND "reversedAt" IS NULL),0) AS "expenses"
    FROM "StoreTransaction" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "sessionId"=${sessionId}`;
  return {cashSales:money(rows[0]?.cashSales),cardSales:money(rows[0]?.cardSales),transferIn:money(rows[0]?.transferIn),transferOut:money(rows[0]?.transferOut),expenses:money(rows[0]?.expenses)};
}
async function existingAuditTables(db){
  // Prisma cannot deserialize the regclass type; read the names as text.
  const rows=await db.$queryRaw`SELECT to_regclass('"StoreOperatorAudit"')::text AS "operator",to_regclass('"PosSaleActionAudit"')::text AS "actions",to_regclass('"PosSaleSafetyAudit"')::text AS "safety"`;
  return rows[0]||{};
}
async function cashControlRule(store,companyId,db=prisma){
  const rows=await db.$queryRaw`SELECT "mode","deliveryTerminalPattern","carryOverEnabled","posEftposEnabled" FROM "CashControlStoreRule" WHERE "storeId"=${store.id} AND "companyId"=${companyId} LIMIT 1`;
  return rows[0]?{...rows[0],source:"CONFIGURED"}:legacyStoreRule(store);
}
async function reviewSnapshot(companyId,storeId,sessionId,db=prisma){return readCashReviewSnapshot(db,companyId,storeId,sessionId)}
function sameSnapshot(left,right){return sameCashReviewSnapshot(left,right)}
function suspiciousOperatorEvent(eventType){return /CANCEL|RETURN|VOID|REVERSE|DUPLICATE|DELAY|OVERRIDE|CREDENTIAL|PERMISSION|LOGOUT/i.test(String(eventType||""))}
function auditAmount(details){for(const key of ["reversalTotal","originalTotal","total","amount"]){const value=Number(details?.[key]);if(Number.isFinite(value)&&value!==0)return value}return null}
function route(handler){return async(req,res)=>{try{await ensureTables();await handler(req,res)}catch(error){console.error("Cash Control:",error);if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε τα ποσά και τα στοιχεία της φόρμας.",details:error.issues});if(error?.code==="23505"||error?.meta?.code==="23505")return res.status(409).json({error:"Υπάρχει ήδη ανοιχτή βάρδια για το κατάστημα."});if(["P2028","P2024"].includes(error?.code))return res.status(503).json({code:"CASH_CONTROL_BUSY",error:"Το σύστημα ήταν απασχολημένο και η ενέργεια δεν ολοκληρώθηκε. Περίμενε λίγα δευτερόλεπτα και ξαναδοκίμασε."});return res.status(error?.status||500).json({error:error?.message||"Σφάλμα στον Έλεγχο Ταμείου."})}}}


const workforceDate=value=>new Date(value).toISOString().slice(0,10);
const workforceDayStart=value=>new Date(`${value}T00:00:00.000Z`);
const workforceShiftMinutes=template=>{const [sh,sm]=template.startTime.split(":").map(Number),[eh,em]=template.endTime.split(":").map(Number),raw=eh*60+em-sh*60-sm;return raw<=0?raw+1440:raw};
const workforceShiftAt=(date,time)=>new Date(`${date}T${time}:00.000Z`);

async function syncOperatorWorkforceAttendance(tx,req,storeId,eventType,cashSessionId,options={}){
  if(req.user?.tokenType!=="STORE_OPERATOR")return {status:"SKIPPED",reason:"NOT_STORE_OPERATOR"};
  const legacyEmployeeId=options.legacyEmployeeId||req.user?.employeeId;
  if(!legacyEmployeeId)return {status:"SKIPPED",reason:"EMPLOYEE_NOT_IDENTIFIED"};
  const employee=await tx.workforceEmployee.findFirst({where:{companyId:req.user.companyId,legacyEmployeeId,active:true,OR:[{baseStoreId:storeId},{storeAccess:{some:{storeId,active:true}}}]}});
  if(!employee)return {status:"SKIPPED",reason:"WORKFORCE_EMPLOYEE_NOT_LINKED"};
  await tx.$queryRaw`SELECT "id" FROM "WorkforceEmployee" WHERE "id"=${employee.id} AND "companyId"=${req.user.companyId} FOR UPDATE`;
  const now=new Date(),date=workforceDate(now);
  const [open]=await tx.$queryRaw`SELECT * FROM "WorkforceAttendanceSession" WHERE "companyId"=${req.user.companyId} AND "storeId"=${storeId} AND "employeeId"=${employee.id} AND "status"='OPEN' ORDER BY "startedAt" DESC LIMIT 1 FOR UPDATE`;
  const resolvedEventType=eventType==="TOGGLE"?(open?"OUT":"IN"):eventType;
  if(resolvedEventType==="IN"&&open)return {status:"ALREADY_OPEN",sessionId:open.id,employeeName:employee.fullName,eventType:"IN"};
  if(resolvedEventType==="OUT"&&!open)return {status:"NO_OPEN_SESSION",employeeName:employee.fullName,eventType:"OUT"};
  if(resolvedEventType==="OUT"&&now-new Date(open.startedAt)<60000){const error=new Error("Η προσέλευση μόλις καταχωρίστηκε. Περίμενε ένα λεπτό πριν από νέα καταχώρηση.");error.status=409;throw error}
  const method=options.method||"POS_SHIFT",operatorId=req.user.operatorId||req.user.id||null;
  if(resolvedEventType==="IN"){
    const assignment=await tx.workforceScheduleAssignment.findFirst({where:{employeeId:employee.id,date:workforceDayStart(date),schedule:{companyId:req.user.companyId,storeId,status:"PUBLISHED"}},include:{shiftTemplate:true},orderBy:{createdAt:"desc"}});
    const note=method==="POS_CARD"?"Σάρωση κάρτας εργασίας από το POS":method==="POS_PIN"?"Προσωπικό PIN εργασίας από το POS":`Αυτόματη έναρξη από άνοιγμα POS ${cashSessionId}`;
    const entry=await tx.workforceTimeClockEntry.create({data:{companyId:req.user.companyId,storeId,employeeId:employee.id,eventType:"IN",method,occurredAt:now,sourceShiftId:assignment?.id||null,note,createdByUserId:null}});
    const expected=assignment?workforceShiftAt(date,assignment.shiftTemplate.startTime):null,late=expected?Math.max(0,Math.round((now-expected)/60000)):0;
    const session=await tx.workforceAttendanceSession.create({data:{companyId:req.user.companyId,storeId,employeeId:employee.id,scheduledAssignmentId:assignment?.id||null,clockInEntryId:entry.id,startedAt:now,lateMinutes:late,status:"OPEN",issueJson:late?{issues:[{code:"LATE_ARRIVAL",message:`Καθυστέρηση ${late} λεπτών.`}]}:{issues:[]}}});
    await tx.workforceAuditLog.create({data:{companyId:req.user.companyId,storeId,actorUserId:null,action:"WORKFORCE_CLOCK_IN",entityType:"WORKFORCE_ATTENDANCE_SESSION",entityId:session.id,afterJson:{employeeId:employee.id,date,eventType:"IN",cashSessionId:cashSessionId||null,method,scannedByOperatorId:method==="POS_CARD"?operatorId:null,verifiedByOperatorId:method==="POS_PIN"?operatorId:null},reason:method==="POS_CARD"?"Προσέλευση με σάρωση προσωπικής κάρτας στο POS":method==="POS_PIN"?"Προσέλευση με προσωπικό PIN στο POS":"Αυτόματη έναρξη παρουσίας με το άνοιγμα της βάρδιας POS",deviceName:req.user.terminalPos||null,userAgent:String(req.headers?.["user-agent"]||"").slice(0,500)||null}});
    return {status:"CLOCKED_IN",sessionId:session.id,employeeName:employee.fullName,eventType:"IN",occurredAt:now};
  }
  const assignment=open.scheduledAssignmentId?await tx.workforceScheduleAssignment.findUnique({where:{id:open.scheduledAssignmentId},include:{shiftTemplate:true}}):null;
  const note=method==="POS_CARD"?"Σάρωση κάρτας εργασίας κατά την αποχώρηση από το POS":method==="POS_PIN"?"Προσωπικό PIN εργασίας κατά την αποχώρηση από το POS":`Αυτόματη λήξη από κλείσιμο POS ${cashSessionId}`;
  const entry=await tx.workforceTimeClockEntry.create({data:{companyId:req.user.companyId,storeId,employeeId:employee.id,eventType:"OUT",method,occurredAt:now,sourceShiftId:assignment?.id||null,note,createdByUserId:null}});
  const worked=Math.max(0,Math.round((now-new Date(open.startedAt))/60000));
  const expectedEnd=assignment?new Date(workforceShiftAt(workforceDate(assignment.date),assignment.shiftTemplate.startTime).getTime()+workforceShiftMinutes(assignment.shiftTemplate)*60000):null;
  const scheduled=assignment?workforceShiftMinutes(assignment.shiftTemplate):null,early=expectedEnd?Math.max(0,Math.round((expectedEnd-now)/60000)):0,over=scheduled===null?0:Math.max(0,worked-scheduled);
  const issues=[];if(worked>480)issues.push({code:"OVER_8_HOURS",message:`Υπέρβαση ορίου 8 ωρών: ${worked-480} λεπτά.`});if(open.lateMinutes)issues.push({code:"LATE_ARRIVAL",message:`Καθυστέρηση ${open.lateMinutes} λεπτών.`});if(early)issues.push({code:"EARLY_DEPARTURE",message:`Πρόωρη αποχώρηση ${early} λεπτών.`});if(over)issues.push({code:"OVERTIME",message:`Υπέρβαση ${over} λεπτών.`});
  const status=worked>480?"NEEDS_APPROVAL":(open.lateMinutes||early||over)?"NEEDS_REVIEW":"CLOSED";
  const session=await tx.workforceAttendanceSession.update({where:{id:open.id},data:{clockOutEntryId:entry.id,endedAt:now,workedMinutes:worked,earlyLeaveMinutes:early,overtimeMinutes:over,status,issueJson:{issues}}});
  await tx.workforceAuditLog.create({data:{companyId:req.user.companyId,storeId,actorUserId:null,action:"WORKFORCE_CLOCK_OUT",entityType:"WORKFORCE_ATTENDANCE_SESSION",entityId:session.id,beforeJson:{status:"OPEN"},afterJson:{employeeId:employee.id,date,eventType:"OUT",cashSessionId:cashSessionId||null,method,scannedByOperatorId:method==="POS_CARD"?operatorId:null,verifiedByOperatorId:method==="POS_PIN"?operatorId:null,workedMinutes:worked,status},reason:method==="POS_CARD"?"Αποχώρηση με σάρωση προσωπικής κάρτας στο POS":method==="POS_PIN"?"Αποχώρηση με προσωπικό PIN στο POS":"Αυτόματη λήξη παρουσίας με το κλείσιμο της βάρδιας POS",deviceName:req.user.terminalPos||null,userAgent:String(req.headers?.["user-agent"]||"").slice(0,500)||null}});
  return {status:"CLOCKED_OUT",sessionId:session.id,employeeName:employee.fullName,eventType:"OUT",occurredAt:now,workedMinutes:worked,reviewStatus:status};
}

router.use(auth,requireCashAccess);

const attendanceCardSchema=z.object({cardCode:z.string().trim().min(3).max(120)});
const attendancePinSchema=z.object({employeeId:z.string().trim().min(2).max(120),pin:z.string().regex(/^\d{4,8}$/)});
const normalizeAttendanceCard=normalizeWorkCard;
const attendanceCardHash=value=>crypto.createHash("sha256").update(normalizeAttendanceCard(value)).digest("hex");

router.post("/stores/:storeId/attendance-card/scan",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),body=attendanceCardSchema.parse(req.body||{}),normalized=normalizeAttendanceCard(body.cardCode);
  if(normalized.length<3)return res.status(400).json({error:"Η κάρτα εργασίας δεν είναι έγκυρη."});
  const hash=attendanceCardHash(normalized);
  const credentials=await prisma.$queryRaw`SELECT "employeeId" FROM "StoreOperatorCredential" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "cardCodeHash"=${hash} AND "active"=TRUE LIMIT 1`;
  if(!credentials[0]?.employeeId)return res.status(404).json({error:"Η κάρτα δεν αντιστοιχεί σε ενεργό εργαζόμενο αυτού του καταστήματος."});
  const result=await prisma.$transaction(tx=>syncOperatorWorkforceAttendance(tx,req,store.id,"TOGGLE",null,{legacyEmployeeId:credentials[0].employeeId,method:"POS_CARD"}));
  if(result.status==="WORKFORCE_EMPLOYEE_NOT_LINKED"||result.status==="SKIPPED")return res.status(409).json({error:"Ο εργαζόμενος δεν έχει συνδεθεί ακόμη με το Workforce."});
  res.status(201).json({ok:true,...result});
}));

router.post("/stores/:storeId/attendance-pin/submit",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),body=attendancePinSchema.parse(req.body||{}),operatorId=req.user.operatorId||req.user.id,subjectKey=`ATTENDANCE_PIN:${body.employeeId}:${operatorId}`;
  const guard=(await prisma.$queryRaw`SELECT "failedCount","windowStartedAt","lockedUntil" FROM "StoreOperatorLoginGuard" WHERE "storeId"=${store.id} AND "subjectKey"=${subjectKey} LIMIT 1`)[0];
  if(guard?.lockedUntil&&new Date(guard.lockedUntil)>new Date())return res.status(429).json({error:"Πολλές λανθασμένες προσπάθειες. Δοκίμασε ξανά σε 15 λεπτά."});
  const credential=(await prisma.$queryRaw`
    SELECT c."id",c."companyId",c."storeId",c."employeeId",c."pinHash"
    FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId" AND e."storeId"=c."storeId"
    WHERE c."companyId"=${req.user.companyId} AND c."storeId"=${store.id} AND c."employeeId"=${body.employeeId}
      AND c."active"=TRUE AND e."active"=TRUE
    LIMIT 1
  `)[0];
  const valid=Boolean(credential?.pinHash&&await bcrypt.compare(body.pin,credential.pinHash)&&!await casualOperatorExpired(prisma,credential));
  if(!valid){
    const resetWindow=!guard?.windowStartedAt||Date.now()-new Date(guard.windowStartedAt).getTime()>15*60*1000,nextCount=resetWindow?1:Number(guard.failedCount||0)+1,lockedUntil=nextCount>=5?new Date(Date.now()+15*60*1000):null;
    await prisma.$executeRaw`INSERT INTO "StoreOperatorLoginGuard" ("id","storeId","subjectKey","failedCount","windowStartedAt","lockedUntil","updatedAt") VALUES (${crypto.randomUUID()},${store.id},${subjectKey},${nextCount},NOW(),${lockedUntil},NOW()) ON CONFLICT ("storeId","subjectKey") DO UPDATE SET "failedCount"=${nextCount},"windowStartedAt"=CASE WHEN ${resetWindow} THEN NOW() ELSE "StoreOperatorLoginGuard"."windowStartedAt" END,"lockedUntil"=${lockedUntil},"updatedAt"=NOW()`;
    return res.status(401).json({error:"Ο εργαζόμενος ή το προσωπικό PIN δεν είναι σωστό."});
  }
  await prisma.$executeRaw`DELETE FROM "StoreOperatorLoginGuard" WHERE "storeId"=${store.id} AND "subjectKey"=${subjectKey}`;
  const result=await prisma.$transaction(tx=>syncOperatorWorkforceAttendance(tx,req,store.id,"TOGGLE",null,{legacyEmployeeId:credential.employeeId,method:"POS_PIN"}));
  if(result.status==="WORKFORCE_EMPLOYEE_NOT_LINKED"||result.status==="SKIPPED")return res.status(409).json({error:"Ο εργαζόμενος δεν έχει συνδεθεί ακόμη με το Workforce."});
  res.status(201).json({ok:true,...result});
}));

export function shiftOpeningContinuity(previous,input,declared){
  const actual=declared.drawer+declared.custody+declared.coins;
  if(previous?.closeReconciliationStatus==="AWAITING_COUNT"){
    const missingCount=["drawer","custody","coins","safe"].some(key=>
      typeof input?.[key]!=="number"&&(typeof input?.[key]!=="string"||!input[key].trim()));
    return {missingCount,expectedOpening:null,openingVariance:null,previousSafe:null,safeDelta:null};
  }
  const expectedOpening=previous?money(previous.nextOpeningTotal):actual;
  const previousSafe=previous?money(previous.closingSafe):declared.safe;
  return {missingCount:false,expectedOpening,openingVariance:actual-expectedOpening,previousSafe,
    safeDelta:Number((declared.safe-previousSafe).toFixed(2))};
}

export function suggestedShiftOpening(previous){
  if(previous?.closeReconciliationStatus==="AWAITING_COUNT"){
    return {drawer:null,custody:null,coins:null,safe:null,operational:null,awaitingPreviousCount:true};
  }
  return {drawer:Number(previous?.closingDrawer||0),custody:Number(previous?.closingCustody||0),
    coins:Number(previous?.closingCoins||0),safe:Number(previous?.closingSafe||0),operational:Number(previous?.nextOpeningTotal||0)};
}

router.get("/stores/:storeId/shift-status",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req);
  const rows=await prisma.$queryRaw`SELECT "id","status","openedAt" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1`;
  const open=rows[0];
  const result={store:{id:store.id,name:store.name},openSession:open?{id:open.id,status:open.status,openedAt:open.openedAt}:null};
  if(req.user.tokenType!=="STORE_OPERATOR"||(req.user.permissions||[]).includes("INITIAL_CASH")){
    const closed=await prisma.$queryRaw`SELECT s."closingDrawer",s."closingCustody",s."closingCoins",s."closingSafe",s."nextOpeningTotal",to_jsonb(s)->>'closeReconciliationStatus' AS "closeReconciliationStatus" FROM "CashShiftSession" s WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='CLOSED' ORDER BY "closedAt" DESC LIMIT 1`;
    result.suggestedOpening=suggestedShiftOpening(closed[0]);
  }
  res.json(result);
}));

router.get("/stores/:storeId/overview",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req);
  await ensurePosSaleSafetySchema();
  const [openRows,recentRows,lastClosedRows,offlineRows,offlineCounts]=await Promise.all([
    prisma.$queryRaw`SELECT * FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1`,
    prisma.$queryRaw`SELECT * FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} ORDER BY "openedAt" DESC LIMIT 20`,
    prisma.$queryRaw`SELECT * FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='CLOSED' ORDER BY "closedAt" DESC LIMIT 1`,
    prisma.$queryRaw`SELECT "clientTransactionId","status","saleId","attempts","lastErrorCode","idempotentReplay","firstReportedAt","lastReportedAt","syncedAt" FROM "OfflineSaleSyncEvidence" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} ORDER BY ("status"='SYNCED'),"lastReportedAt" DESC LIMIT 50`,
    prisma.$queryRaw`SELECT COUNT(*) FILTER (WHERE "status"='PENDING')::int AS pending,COUNT(*) FILTER (WHERE "status"='FAILED')::int AS failed,COUNT(*) FILTER (WHERE "status"='SYNCED')::int AS synced,COUNT(*) FILTER (WHERE "idempotentReplay"=TRUE)::int AS replays,COUNT(*) FILTER (WHERE "status"='PENDING' AND "lastReportedAt"<NOW()-INTERVAL '24 hours')::int AS "stalePending",COUNT(*) FILTER (WHERE "status"='FAILED' AND "lastReportedAt"<NOW()-INTERVAL '24 hours')::int AS "staleFailed",MIN("firstReportedAt") FILTER (WHERE "status"<>'SYNCED' AND "lastReportedAt"<NOW()-INTERVAL '24 hours') AS "oldestStaleAt" FROM "OfflineSaleSyncEvidence" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id}`
  ]);
  const openSession=normalize(openRows[0]);
  if(req.user.staffAccess===true){
    const {grant}=await requireStaffGrant(prisma,req.user,store.id,'sales.read');
    const pendingInvoices=grant.capabilities.includes('shifts.close')&&openSession?await readPendingInvoices(prisma,{companyId:req.user.companyId,storeId:store.id,user:req.user,terminalPos,sessionId:openSession.id,sessionAll:true}):null;
    await requireStaffGrant(prisma,req.user,store.id,'sales.read');
    return res.json({pendingInvoices,store:{id:store.id,name:store.name},openSession,recent:recentRows.map(normalize)});
  }
  const pendingInvoices=openSession&&(req.user.tokenType!=="STORE_OPERATOR"||openSession.openedBy===req.user.id)?await readPendingInvoices(prisma,{companyId:req.user.companyId,storeId:store.id,user:req.user,terminalPos,sessionId:openSession.id,sessionAll:true}):null;
  const counts=offlineCounts[0]||{};res.json({pendingInvoices,store:{id:store.id,name:store.name},openSession:normalize(openRows[0]),recent:recentRows.map(normalize),offlineSync:{counts:{pending:Number(counts.pending||0),failed:Number(counts.failed||0),synced:Number(counts.synced||0),replays:Number(counts.replays||0),stalePending:Number(counts.stalePending||0),staleFailed:Number(counts.staleFailed||0),oldestStaleAt:counts.oldestStaleAt||null},rows:offlineRows},suggestedOpening:suggestedShiftOpening(lastClosedRows[0])});
}));

router.get("/stores/:storeId/close-context",route(async(req,res)=>{
  const {storeId}=req.params,{companyId}=req.user;
  if(req.user.staffAccess!==true||req.user.storeId!==storeId) return res.sendStatus(403);
  await requireStaffGrant(prisma,req.user,storeId,'shifts.close');
  if(!String(req.get('x-mws-terminal-pos')||'').trim())return res.sendStatus(400);
  const terminalPos=await requestTerminal(req);
  const [session]=await prisma.$queryRaw`SELECT "id","openingSafe","openingOperational" FROM "CashShiftSession" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "terminalPos"=${terminalPos} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1`;
  const pendingInvoices=session?await readPendingInvoices(prisma,{companyId,storeId,user:req.user,terminalPos,sessionId:session.id,sessionAll:true}):null;
  const totals=session?await authoritativeShiftTotals(prisma,companyId,storeId,session.id):null;
  await requireStaffGrant(prisma,req.user,storeId,'shifts.close');
  res.json({openSession:session?normalize(session):null,pendingInvoices,summaryBySession:session?{[session.id]:{cashSales:totals.cashSales,cardSales:totals.cardSales,expensesTotal:totals.expenses,transferIn:totals.transferIn,transferOut:totals.transferOut}}:{}});
}));

function staffShiftReportRow(row){
  const {id,terminalPos,openedByName,shiftLabel,openedAt,closedAt,status,closeReconciliationStatus,cashSales,cardSales,expenses,
    actualOperational,expectedOperational,variance,eftposTotal,cardVariance,transactionCount}=row;
  return {id,terminalPos,openedByName,shiftLabel,openedAt,closedAt,status,closeReconciliationStatus,cashSales,cardSales,expenses,
    actualOperational,expectedOperational,variance,eftposTotal,cardVariance,transactionCount};
}

router.get("/stores/:storeId/reporting-overview",route(async(req,res)=>{
  const delegated=req.user?.staffAccess===true;
  if(!delegated&&(req.user?.tokenType==="STORE_OPERATOR"||!["OWNER","ADMIN","MANAGER"].includes(req.user?.role)))return res.status(403).json({error:"Η συγκεντρωτική αναφορά βαρδιών είναι διαθέσιμη μόνο στο BackOffice."});
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  if(delegated)await requireStaffGrant(prisma,req.user,store.id,"shifts.read");
  const sessionRows=await prisma.$queryRaw`
    SELECT s.*,
      COALESCE(t."cashSales",0) AS "liveCashSales",
      COALESCE(t."cardSales",0) AS "liveCardSales",
      COALESCE(t."expenses",0) AS "liveExpenses",
      COALESCE(t."transactionCount",0)::int AS "transactionCount"
    FROM "CashShiftSession" s
    LEFT JOIN (
      SELECT "sessionId",
        SUM("amount") FILTER (WHERE "type" IN ('SALE_CASH','CUSTOMER_RECEIPT_CASH') AND "reversedAt" IS NULL) AS "cashSales",
        SUM("amount") FILTER (WHERE "type" IN ('SALE_CARD','SALE_IRIS','CUSTOMER_RECEIPT_CARD') AND "reversedAt" IS NULL) AS "cardSales",
        SUM("amount") FILTER (WHERE "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE','BANK_DEPOSIT') AND "subtractFromShift"=TRUE AND "reversedAt" IS NULL) AS "expenses",
        COUNT(*) FILTER (WHERE "reversedAt" IS NULL) AS "transactionCount"
      FROM "StoreTransaction"
      WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id}
      GROUP BY "sessionId"
    ) t ON t."sessionId"=s."id"
    WHERE s."companyId"=${req.user.companyId} AND s."storeId"=${store.id}
    ORDER BY s."openedAt" DESC LIMIT 20`;
  const sessions=sessionRows.map(row=>{
    const session=normalize(row),open=session.status==="OPEN";
    return {...session,cashSales:open?money(row.liveCashSales):session.cashSales,cardSales:open?money(row.liveCardSales):session.cardSales,expenses:open?money(row.liveExpenses):session.expenses,transactionCount:Number(row.transactionCount||0)};
  });
  const ids=sessions.map(row=>row.id);
  const recentTransactions=ids.length?await prisma.$queryRaw`
    SELECT "id","sessionId","type","amount","description","supplierName","actorName","occurredAt","reversedAt"
    FROM "StoreTransaction"
    WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "sessionId"=ANY(${ids}::text[])
    ORDER BY "occurredAt" DESC LIMIT 500`:[];
  if(delegated)await requireStaffGrant(prisma,req.user,store.id,"shifts.read");
  const recent=delegated?sessions.map(staffShiftReportRow):sessions;
  res.json({store:{id:store.id,name:store.name},timeZone:"Europe/Athens",recent,openSessions:recent.filter(row=>row.status==="OPEN"),recentTransactions:recentTransactions.map(row=>({...row,amount:money(row.amount)}))});
}));

export function periodCashTotals(sessions,rule){
  const totals={
    cashSales:0,cardSales:0,eftposTotal:0,expenses:0,variance:0,cardVariance:0,
    shortage:0,surplus:0,duplicateCandidates:0,awaitingCount:0
  };
  for(const row of sessions){
    totals.cashSales+=money(row.cashSales);
    totals.cardSales+=money(row.cardSales);
    totals.expenses+=money(row.expenses);
    totals.duplicateCandidates+=(row.duplicateReview||[]).length;
    if(row.closeReconciliationStatus==="AWAITING_COUNT"){
      totals.awaitingCount++;
      continue;
    }
    const variance=money(row.effectiveVariance);
    totals.eftposTotal+=money(row.eftposTotal);
    totals.variance+=variance;
    totals.cardVariance+=rule.posEftposEnabled?money(row.cardVariance):0;
    totals.shortage+=Math.max(0,-variance);
    totals.surplus+=Math.max(0,variance);
  }
  if(totals.awaitingCount){
    for(const key of ["eftposTotal","variance","cardVariance","shortage","surplus"])totals[key]=null;
  }
  if(sessions.some(row=>row.closeReconciliationStatus==="COUNTED"&&row.eftposTotal==null)){
    totals.eftposTotal=null;
    totals.cardVariance=null;
  }
  return totals;
}

export async function readCashDailySummary(req,{db=prisma,prepareSource=null}={}){
  const prisma=db;
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId,db);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Athens",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const date=reportDateSchema.parse(String(req.query.date||today));
  const period=resolveCashReportPeriod(req.query,date);
  if(period.sessionId)throw Object.assign(new Error("Για συγκεκριμένη βάρδια άνοιξε την Ανάλυση της βάρδιας."),{status:400});
  if(prepareSource)await prepareSource();
  const rule=await cashControlRule(store,req.user.companyId,db),[sessionRows,expenseRows,auditRows,attemptRows,fiscalRows,actionRows]=await Promise.all([
    prisma.$queryRaw`
      SELECT * FROM "CashShiftSession"
      WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "status"='CLOSED'
        AND ("closedAt" AT TIME ZONE 'Europe/Athens')::date BETWEEN ${period.from}::date AND ${period.to}::date
      ORDER BY "closedAt" ASC`,
    prisma.$queryRaw`
      SELECT t."id",t."sessionId",t."type",t."amount",t."description",t."supplierName",t."actorName",t."occurredAt",
        (t."attachmentData" IS NOT NULL) AS "hasAttachment",t."subtractFromShift",
        CASE WHEN t."attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN t."attachmentFilename" ELSE NULL END AS "purchaseDocumentId",
        t."reversedAt"
      FROM "StoreTransaction" t
      JOIN "CashShiftSession" c ON c."id"=t."sessionId" AND c."companyId"=t."companyId" AND c."storeId"=t."storeId"
      WHERE t."storeId"=${store.id} AND t."companyId"=${req.user.companyId}
        AND t."type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND t."reversedAt" IS NULL
        AND c."status"='CLOSED' AND (c."closedAt" AT TIME ZONE 'Europe/Athens')::date BETWEEN ${period.from}::date AND ${period.to}::date
      ORDER BY t."occurredAt" ASC`,
    // Only what the reconciliation reads: two months of full details once filled the server's memory (31/12/2026).
    prisma.$queryRaw`SELECT jsonb_build_object('saleId',"details"->'saleId','sessionId',"details"->'sessionId','terminalPos',"details"->'terminalPos','total',"details"->'total','onlineOrderId',"details"->'onlineOrderId','payments',"details"->'payments') AS "details","createdAt" FROM "StoreOperatorAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "eventType"='POS_SALE_COMPLETED' AND "createdAt">=(${period.from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND "createdAt"<((${period.to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens') ORDER BY "createdAt","id"`,
    prisma.$queryRaw`SELECT "id","saleId","sessionId","terminalPos","channel","role","status","eftposDeviceCode","amount","createdAt" FROM "PaymentDeviceRouteAttempt" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "createdAt">=(${period.from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND "createdAt"<((${period.to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens') ORDER BY "createdAt" DESC,"id"`,
    prisma.$queryRaw`SELECT DISTINCT s."id" AS "saleId" FROM "StoreOperatorAudit" a JOIN "Sale" s ON s."id"=a."details"->>'saleId' AND s."companyId"=a."companyId" AND s."storeId"=a."storeId" WHERE a."companyId"=${req.user.companyId} AND a."storeId"=${store.id} AND a."eventType"='POS_SALE_COMPLETED' AND a."createdAt">=(${period.from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND a."createdAt"<((${period.to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens') AND (s."fiscalStatus"='ISSUED' OR EXISTS(SELECT 1 FROM "FiscalDocument" f WHERE f."saleId"=s."id"))`,
    prisma.$queryRaw`SELECT "actionType",jsonb_build_object('reversalTotal',"details"->'reversalTotal','total',"details"->'total') AS "details","createdAt" FROM "PosSaleActionAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "actionType" ~* '(RETURN|VOID|CANCEL)' AND "createdAt">=(${period.from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND "createdAt"<((${period.to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens') ORDER BY "createdAt","id"`
  ]);
  const sessions=sessionRows.map(row=>{const session=normalize(row),delivery=String(session.terminalPos||"").toUpperCase().includes(String(rule.deliveryTerminalPattern||"DELIVERY").toUpperCase());return {...session,delivery,varianceConsidered:rule.mode!=="POS_EFTPOS_ONLY",effectiveVariance:session.closeReconciliationStatus==="AWAITING_COUNT"?null:rule.mode==="POS_EFTPOS_ONLY"?0:money(session.variance)}});
  const expenseChecks=await readCashExpenseEvidence(prisma,{companyId:req.user.companyId,storeId:store.id},expenseRows);
  const totals=periodCashTotals(sessions,rule);
  const alerts=[];
  for(const row of sessions)if(row.closeReconciliationStatus==="AWAITING_COUNT")alerts.push({type:"SHIFT_AWAITING_COUNT",sessionId:row.id,terminalPos:row.terminalPos,shiftLabel:row.shiftLabel});
  for(const row of sessions){if(rule.carryOverEnabled&&Math.abs(money(row.openingVariance))>0.009)alerts.push({type:"OPENING_CONTINUITY",sessionId:row.id,terminalPos:row.terminalPos,shiftLabel:row.shiftLabel,amount:money(row.openingVariance),scope:row.delivery?"DELIVERY_TO_DELIVERY":"SAME_POS_ONLY"});if(row.varianceConsidered&&Math.abs(money(row.variance))>0.009)alerts.push({type:money(row.variance)<0?"SHORTAGE":"SURPLUS",sessionId:row.id,terminalPos:row.terminalPos,shiftLabel:row.shiftLabel,amount:money(row.variance)});if(rule.posEftposEnabled&&Math.abs(money(row.cardVariance))>0.009)alerts.push({type:"POS_EFTPOS",sessionId:row.id,terminalPos:row.terminalPos,shiftLabel:row.shiftLabel,amount:money(row.cardVariance)});if((row.duplicateReview||[]).length)alerts.push({type:"DUPLICATE_REVIEW",sessionId:row.id,terminalPos:row.terminalPos,shiftLabel:row.shiftLabel,count:row.duplicateReview.length})}
  for(const expense of expenseChecks){if(!["MATCHED","PARTIALLY_PAID","REVERSED"].includes(expense.status))alerts.push({type:expense.status,transactionId:expense.id,sessionId:expense.sessionId,amount:expense.amount,difference:expense.difference})}
  const reconciliation=buildKatShiftReconciliation({sessions,auditEvents:auditRows,paymentAttempts:attemptRows,fiscalDocuments:fiscalRows,actionEvents:actionRows});
  const receiptNumbering=await readReceiptNumbering(prisma,{companyId:req.user.companyId,storeId:store.id,from:period.from,to:period.to});
  return ({date,...period,coverageStatus:"PROVISIONAL",timeZone:"Europe/Athens",store:{id:store.id,name:store.name},rule,status:alerts.length||reconciliation.status!=="AGREEMENT"?"NEEDS_REVIEW":"AGREEMENT",sessions,expenseChecks,totals,alerts,reconciliation,receiptNumbering,recalculatedAt:new Date()});
}

router.get("/stores/:storeId/daily-summary",route(async(req,res)=>{res.json(await readCashDailySummary(req,{prepareSource:ensurePosSaleSafetySchema}))}));

export async function readCashSessionInvestigation(req,{db=prisma}={}){
  const prisma=db;
  const found=await prisma.$queryRaw`SELECT s.* FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" WHERE s."id"=${req.params.sessionId} AND s."companyId"=${req.user.companyId} AND st."companyId"=${req.user.companyId} LIMIT 1`;
  const session=normalize(found[0]);if(!session)throw Object.assign(new Error("Δεν βρέθηκε η βάρδια."),{status:404});assertStoreAccess(req,session.storeId);const store=await ownedStore(session.storeId,req.user.companyId,db),controlRule=await cashControlRule(store,req.user.companyId,db),varianceConsidered=controlRule.mode!=="DIFFERENCE_ONLY";
  const awaitingCount=session.closeReconciliationStatus==="AWAITING_COUNT";
  const initialVariance=awaitingCount?null:session.variance;
  const cardVariance=awaitingCount?null:session.cardVariance;
  const transactions=await prisma.$queryRaw`SELECT "id","sessionId","type","amount","description","supplierName","subtractFromShift","actorId","actorName","occurredAt","reversedAt","reversedBy","reversedByName","reversalReason",("attachmentData" IS NOT NULL) AS "hasAttachment",CASE WHEN "attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN "attachmentFilename" ELSE NULL END AS "purchaseDocumentId" FROM "StoreTransaction" WHERE "companyId"=${req.user.companyId} AND "storeId"=${session.storeId} AND "sessionId"=${session.id} ORDER BY "occurredAt"`;
  const tables=await existingAuditTables(prisma),auditEvents=[],auditUntil=session.closedAt?new Date(new Date(session.closedAt).getTime()+24*60*60*1000):new Date();
  if(tables.operator){const rows=await prisma.$queryRaw`SELECT "id","eventType","actorId","operatorId","details","createdAt" FROM "StoreOperatorAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${session.storeId} AND "createdAt">=${session.openedAt} AND "createdAt"<=${auditUntil} ORDER BY "createdAt"`;for(const row of rows)if(suspiciousOperatorEvent(row.eventType))auditEvents.push({source:"STORE_OPERATOR_AUDIT",type:row.eventType,actorId:row.actorId,operatorId:row.operatorId,at:row.createdAt,details:row.details||{},amount:auditAmount(row.details)})}
  if(tables.actions){const rows=await prisma.$queryRaw`SELECT "id","saleId","relatedSaleId","actionType","reason","actorId","actorName","details","createdAt" FROM "PosSaleActionAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${session.storeId} AND "createdAt">=${session.openedAt} AND "createdAt"<=${auditUntil} ORDER BY "createdAt"`;for(const row of rows)auditEvents.push({source:"POS_ACTION_AUDIT",type:row.actionType,saleId:row.saleId,relatedSaleId:row.relatedSaleId,actorId:row.actorId,actorName:row.actorName,reason:row.reason,at:row.createdAt,details:row.details||{},amount:auditAmount(row.details)})}
  if(tables.safety){const rows=await prisma.$queryRaw`SELECT "id","saleId","relatedSaleId","eventType","actorId","actorName","details","createdAt" FROM "PosSaleSafetyAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${session.storeId} AND "createdAt">=${session.openedAt} AND "createdAt"<=${auditUntil} ORDER BY "createdAt"`;for(const row of rows)if(/DUPLICATE|REPLAY|BLOCKED/i.test(row.eventType))auditEvents.push({source:"POS_SAFETY_AUDIT",type:row.eventType,saleId:row.saleId,relatedSaleId:row.relatedSaleId,actorId:row.actorId,actorName:row.actorName,at:row.createdAt,details:row.details||{},amount:auditAmount(row.details)})}
  const association=partitionCashAuditEvents(session,transactions,auditEvents);
  auditEvents.splice(0,auditEvents.length,...association.linked);
  const unassignedAuditEvents=association.unassigned;
  const findings=[];
  if(awaitingCount)findings.push({code:"SHIFT_AWAITING_COUNT",severity:"MEDIUM"});
  if(unassignedAuditEvents.length)findings.push({code:"AUDIT_ASSOCIATION_UNRESOLVED",severity:"MEDIUM",count:unassignedAuditEvents.length});
  const expenseChecks=await readCashExpenseEvidence(prisma,{companyId:req.user.companyId,storeId:session.storeId},transactions);
  const allocationsByPayment=new Map(expenseChecks.filter(row=>row.allocations).map(row=>[row.id,row.allocations]));
  findings.push(...cashExpenseFindings(expenseChecks));
  for(const row of transactions){if(row.reversedAt)findings.push({code:"REVERSED_TRANSACTION",severity:"MEDIUM",transactionId:row.id,amount:money(row.amount),actorName:row.reversedByName||row.actorName,at:row.reversedAt,reason:row.reversalReason})}
  for(const event of auditEvents){const high=/CANCEL|RETURN|VOID|DUPLICATE_CONFIRMED|OVERRIDE/i.test(event.type);findings.push({code:`AUDIT_${event.type}`,severity:high?"HIGH":"MEDIUM",...event})}
  const actionEvents=auditEvents.filter(event=>event.source==="POS_ACTION_AUDIT"),actionsByOriginal=new Map();
  for(const event of actionEvents){if(session.closedAt&&new Date(event.at)>new Date(session.closedAt))findings.push({code:"ACTION_AFTER_SHIFT_CLOSE",severity:"HIGH",...event});if(/RETURN|CANCEL|VOID/i.test(event.type)&&!event.relatedSaleId)findings.push({code:"ACTION_WITHOUT_ORIGINAL_SALE",severity:"HIGH",...event});if(event.relatedSaleId){const related=actionsByOriginal.get(event.relatedSaleId)||[];related.push(event);actionsByOriginal.set(event.relatedSaleId,related)}if(event.actorId&&event.actorId!==session.openedBy&&event.actorId!==session.closedBy)findings.push({code:"ACTION_BY_DIFFERENT_OPERATOR",severity:"MEDIUM",...event});if(event.amount!=null&&initialVariance!=null&&Math.abs(Math.abs(Number(event.amount))-Math.abs(initialVariance))<=0.01)findings.push({code:"AMOUNT_MATCHES_CASH_DIFFERENCE",severity:"HIGH",...event})}
  for(const [relatedSaleId,events] of actionsByOriginal)if(events.length>1)findings.push({code:"MULTIPLE_ACTIONS_ON_SAME_SALE",severity:"HIGH",relatedSaleId,count:events.length,events});
  const amounts=new Map();for(const event of auditEvents){if(event.amount==null)continue;const key=Math.abs(Number(event.amount)).toFixed(2),same=amounts.get(key)||[];same.push(event);amounts.set(key,same)}for(const [amount,events] of amounts)if(events.length>1)findings.push({code:"REPEATED_AUDIT_AMOUNT",severity:"MEDIUM",amount:Number(amount),count:events.length,events});
  if(cardVariance!=null&&Math.abs(cardVariance)>0.009)findings.unshift({code:"POS_EFTPOS_DIFFERENCE",severity:"HIGH",amount:cardVariance});
  if(varianceConsidered&&initialVariance!=null&&Math.abs(initialVariance)>0.009)findings.unshift({code:initialVariance<0?"CASH_SHORTAGE":"CASH_SURPLUS",severity:"HIGH",amount:initialVariance});
  const currentSnapshot=await reviewSnapshot(req.user.companyId,session.storeId,session.id,db),reviewRows=await prisma.$queryRaw`SELECT "id","decision","amount","note","actorId","actorName","snapshotJson","createdAt" FROM "CashControlReview" WHERE "companyId"=${req.user.companyId} AND "storeId"=${session.storeId} AND "sessionId"=${session.id} ORDER BY "createdAt","id"`;
  const reviews=reviewRows.map(row=>({...row,amount:money(row.amount)})),latestReview=reviews[reviews.length-1]||null,snapshotRecheckRequired=Boolean(latestReview&&!sameSnapshot(latestReview.snapshotJson,currentSnapshot)),validReviews=awaitingCount?[]:reviews.filter(row=>sameSnapshot(row.snapshotJson,currentSnapshot)),confirmedExplanations=validReviews.filter(row=>row.decision==="EXPLANATION");
  const explanationBalance=confirmedExplanationBalance(initialVariance,confirmedExplanations,{enabled:varianceConsidered});
  const reviewBalance=awaitingCount?{initialVariance:null,explainedAmount:null,unexplainedVariance:null,status:"RECHECK_REQUIRED",reason:"SHIFT_AWAITING_COUNT"}:snapshotRecheckRequired?{...explanationBalance,status:"RECHECK_REQUIRED",reason:"STALE_REVIEW",unexplainedVariance:null}:explanationBalance;
  const recheckRequired=snapshotRecheckRequired||reviewBalance.status==="RECHECK_REQUIRED";
  const unexplainedVariance=reviewBalance.unexplainedVariance;
  const finalizedShortage=validReviews.some(row=>row.decision==="CONFIRMED_SHORTAGE");
  // Chat discovery is limited to the existing authenticated Owner review, after
  // company/store authorization. Operators receive no additional chat metadata.
  let chatAllowed=false;
  if(!awaitingCount&&req.user.tokenType!=="STORE_OPERATOR"&&req.user.role==="OWNER"&&req.license?.licenseAllowed){
    try{
      const chatModules=await prisma.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${session.storeId} AND "moduleKey"='STORE_CHAT' LIMIT 1`;
      chatAllowed=effectiveModuleEnabled(Boolean(req.license.activeModules?.includes("STORE_CHAT")),chatModules[0]?{...chatModules[0],configured:true}:{configured:false});
    }catch{/* Missing entitlement evidence never authorizes reading chat. */}
  }
  const reviewEvidence=!awaitingCount&&req.user.tokenType!=="STORE_OPERATOR"&&req.user.role==="OWNER"
    ?await readCashReviewEvidence(prisma,{...session,sessionId:session.id,auditRule:controlRule},{includeChat:chatAllowed}):null;
  return ({session,controlRule,varianceConsidered,unassignedAuditEvents,auditAssociation:{linked:auditEvents.length,unassigned:unassignedAuditEvents.length,excluded:association.excluded.length},coverageStatus:"PROVISIONAL",initialVariance,cardVariance,expenseChecks,transactions:transactions.map(row=>({...row,amount:money(row.amount),allocations:allocationsByPayment.get(row.id)})),auditEvents,findings,reviews,currentSnapshot,recheckRequired,reviewBalance,confirmedExplanations,unexplainedVariance,finalizedShortage,reviewEvidence,status:awaitingCount?"AWAITING_COUNT":recheckRequired?"RECHECK_REQUIRED":finalizedShortage?"CONFIRMED_SHORTAGE":findings.length?"NEEDS_REVIEW":"AGREEMENT",rule:"Κανένα ύποπτο εύρημα δεν μειώνει αυτόματα τη διαφορά χωρίς επιβεβαίωση διαχειριστή."});
}

router.get("/sessions/:sessionId/investigation",route(async(req,res)=>{res.json(await readCashSessionInvestigation(req))}));

router.post("/sessions/:sessionId/reviews",route(async(req,res)=>{
  if(req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Μόνο Ιδιοκτήτης ή Διαχειριστής μπορεί να οριστικοποιήσει τον έλεγχο."});
  const body=reviewSchema.parse(req.body||{}),found=await prisma.$queryRaw`SELECT s."id",s."storeId",s."variance",s."status",to_jsonb(s)->>'closeReconciliationStatus' AS "closeReconciliationStatus" FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" WHERE s."id"=${req.params.sessionId} AND s."companyId"=${req.user.companyId} AND st."companyId"=${req.user.companyId} LIMIT 1`;
  const session=found[0];if(!session)return res.status(404).json({error:"Δεν βρέθηκε η βάρδια."});if(session.status!=="CLOSED")return res.status(409).json({error:"Ο έλεγχος οριστικοποιείται μόνο σε κλεισμένη βάρδια."});
  if(session.closeReconciliationStatus==="AWAITING_COUNT")return res.status(409).json({error:"Εκκρεμεί η πραγματική καταμέτρηση της βάρδιας."});
  if(body.decision==="CONFIRMED_SHORTAGE"&&money(session.variance)>=-0.009)return res.status(409).json({error:"Η βάρδια δεν έχει έλλειμμα για οριστικοποίηση."});
  const id=crypto.randomUUID(),actorName=req.user.fullName||req.user.email||"Διαχειριστής",snapshot=await reviewSnapshot(req.user.companyId,session.storeId,session.id);
  const rows=await prisma.$queryRaw`INSERT INTO "CashControlReview" ("id","companyId","storeId","sessionId","decision","amount","note","actorId","actorName","snapshotJson") VALUES (${id},${req.user.companyId},${session.storeId},${session.id},${body.decision},${body.amount},${body.note},${req.user.id},${actorName},${JSON.stringify(snapshot)}::jsonb) RETURNING *`;
  res.status(201).json({...rows[0],amount:money(rows[0].amount)});
}));

router.post("/stores/:storeId/sessions/open",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const assignedTerminal=req.user?.tokenType==="STORE_OPERATOR"?String(req.user.terminalPos||"").trim().toUpperCase():"";
  const testRuntime=process.env.CI==="true"||process.env.NODE_ENV==="test"||process.env.MWS_E2E_TERMINAL_OVERRIDE==="1";
  const requestedTerminal=testRuntime?String(req.query?.mwsTerminal||req.body?.terminalPos||req.headers?.["x-mws-terminal-pos"]||"").trim().toUpperCase():"";
  if(assignedTerminal&&requestedTerminal&&assignedTerminal!==requestedTerminal)return res.status(403).json({error:"Το POS δεν αντιστοιχεί στην ενεργή καρτέλα χειριστή."});
  const store=await ownedStore(req.params.storeId,req.user.companyId),body=openSchema.parse(req.body||{}),terminalPos=requestedTerminal||assignedTerminal||await requestTerminal(req);
  const existing=await prisma.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='OPEN' LIMIT 1`;if(existing[0])return res.status(409).json({error:`Υπάρχει ήδη ανοιχτή βάρδια στο ${terminalPos}.`});
  // KAT_SAFE_VAULT_ADJUSTMENT_ALERT_V2
  const operational=body.drawer+body.custody+body.coins; // ΧΡΗΜΑΤΟΚΙΒΩΤΙΟ ΔΕΝ ΜΕΤΡΑΕΙ ΣΤΟ ΛΕΙΤΟΥΡΓΙΚΟ ΤΑΜΕΙΟ
  const lastClosedRows=await prisma.$queryRaw`SELECT s."nextOpeningTotal",s."closingSafe",to_jsonb(s)->>'closeReconciliationStatus' AS "closeReconciliationStatus" FROM "CashShiftSession" s WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='CLOSED' ORDER BY "closedAt" DESC LIMIT 1`;
  const {missingCount,previousSafe,safeDelta,expectedOpening,openingVariance}=shiftOpeningContinuity(lastClosedRows[0],req.body,body);
  if(missingCount)return res.status(400).json({error:"Καταχώρισε τη νέα καταμέτρηση για συρτάρι, φύλαξη, κέρματα και χρηματοκιβώτιο.",code:"OPENING_COUNT_REQUIRED"});
  const safeReason=String(body.safeReason||body.note||"").trim();
  if(safeDelta!==null&&safeDelta < -0.009 && !safeReason){
    return res.status(409).json({error:`Το Χρηματοκιβώτιο μειώθηκε από ${previousSafe.toFixed(2)} € σε ${body.safe.toFixed(2)} €. Απαιτείται αιτιολογία πριν ανοίξει η βάρδια.`,code:"SAFE_DECREASE_REASON_REQUIRED",previousSafe,newSafe:body.safe,delta:safeDelta});
  }
  const actorName=req.user.fullName||"Χρήστης";
  const sessionId=crypto.randomUUID();
  const insertSession=db=>db.$queryRaw`
    INSERT INTO "CashShiftSession" ("id","companyId","storeId","terminalPos","shiftLabel","openedBy","openedByName","openingDrawer","openingCustody","openingCoins","openingSafe","openingOperational","expectedOpeningOperational","openingVariance","openingNote")
    VALUES (${sessionId},${req.user.companyId},${store.id},${terminalPos},${body.shiftLabel},${req.user.id},${actorName},${body.drawer},${body.custody},${body.coins},${body.safe},${operational},${expectedOpening},${openingVariance},${body.note||null}) RETURNING *`;
  const rows=await (req.user.tokenType==="STORE_OPERATOR"?prisma.$transaction(async tx=>{
    // Serialize opening with delegated POS-access revocation on the operator credential.
    const [credential]=await tx.$queryRaw`
      SELECT "id" FROM "StoreOperatorCredential"
      WHERE "id"=${req.user.id} AND "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "active"=TRUE
      FOR UPDATE`;
    // One casual registration opens one shift, even while its login session is still alive.
    if(!credential||await casualOperatorExpired(tx,{id:credential.id,companyId:req.user.companyId,storeId:store.id}))return null;
    const [access]=await tx.$queryRaw`
      SELECT COALESCE(p."posAccess",TRUE) AS "posAccess"
      FROM "StoreOperatorCredential" c
      JOIN "StoreOperatorSession" os ON os."operatorId"=c."id" AND os."companyId"=c."companyId" AND os."storeId"=c."storeId"
      LEFT JOIN "StoreOperatorProfile" p ON p."employeeId"=c."employeeId" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
      WHERE c."id"=${credential.id} AND os."id"=${req.user.operatorSessionId} AND os."revokedAt" IS NULL AND os."expiresAt">NOW()`;
    return access?.posAccess===true?insertSession(tx):null;
  }):insertSession(prisma));
  if(!rows)return res.status(403).json({error:"Η πρόσβαση POS του χειριστή δεν είναι πλέον ενεργή.",code:"STORE_OPERATOR_POS_ACCESS_DISABLED"});

  let safeChange=null;
  if(safeDelta!==null&&Math.abs(safeDelta)>0.009){
    const description=[`Χρηματοκιβώτιο: ${previousSafe.toFixed(2)} € → ${body.safe.toFixed(2)} €`,safeReason?`Αιτιολογία: ${safeReason}`:null].filter(Boolean).join(" · ");
    await prisma.$executeRaw`
      INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","subtractFromShift","actorId","actorName","occurredAt","createdAt")
      VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${sessionId},'SAFE_ADJUSTMENT',${safeDelta},${description},false,${req.user.id},${actorName},NOW(),NOW())
    `;
    safeChange={previousSafe,newSafe:body.safe,delta:safeDelta,reason:safeReason||null,emailAlerted:false};
    if(safeDelta<0){
      try{
        const owners=await prisma.user.findMany({where:{companyId:req.user.companyId,role:"OWNER"},select:{email:true}});
        const testRecipient=String(process.env.MAIL_TEST_RECIPIENT||"").trim();
        const recipients=[...new Set([store.responsibleEmail,...owners.map(row=>row.email),testRecipient].map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))];
        if(recipients.length){
          const now=new Date();
          const subject=`ΠΡΟΣΟΧΗ · Μείωση Χρηματοκιβωτίου · ${store.name}`;
          const text=[subject,"",`Κατάστημα: ${store.name}`,`Βάρδια: ${body.shiftLabel}`,`Χειριστής: ${actorName}`,`Ημερομηνία / ώρα: ${now.toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`,`Προηγούμενο ποσό: ${previousSafe.toFixed(2)} €`,`Νέο ποσό: ${body.safe.toFixed(2)} €`,`Μείωση: ${Math.abs(safeDelta).toFixed(2)} €`,`Αιτιολογία: ${safeReason}`,"","Αυτόματο μήνυμα από το MyWorkStation."].join("\n");
          await sendEmail({companyId:req.user.companyId,storeId:store.id,to:recipients,subject,text,html:`<div style="font-family:Arial,sans-serif"><h2>${subject}</h2><p><b>Κατάστημα:</b> ${store.name}</p><p><b>Βάρδια:</b> ${body.shiftLabel}</p><p><b>Χειριστής:</b> ${actorName}</p><p><b>Προηγούμενο:</b> ${previousSafe.toFixed(2)} €</p><p><b>Νέο:</b> ${body.safe.toFixed(2)} €</p><p><b>Μείωση:</b> ${Math.abs(safeDelta).toFixed(2)} €</p><p><b>Αιτιολογία:</b> ${safeReason}</p></div>`});
          safeChange.emailAlerted=true;
        }
      }catch(mailError){console.error("Safe decrease email alert failed:",mailError?.message||mailError)}
    }
  }
  const attendanceSync=await prisma.$transaction(tx=>syncOperatorWorkforceAttendance(tx,req,store.id,"IN",sessionId));
  res.status(201).json({...normalize(rows[0]),safeChange,attendanceSync});
}));

router.post("/sessions/:sessionId/close",route(async(req,res)=>{
  const body=closeSchema.parse(req.body||{}),actorName=req.user.fullName||"Χρήστης";
  const closeResult=await prisma.$transaction(async tx=>{
    const found=await tx.$queryRaw`
      SELECT s.* FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId"
      WHERE s."id"=${req.params.sessionId} AND s."companyId"=${req.user.companyId} AND st."companyId"=${req.user.companyId} AND s."status"='OPEN' LIMIT 1 FOR UPDATE OF s`;
    const session=normalize(found[0]);if(!session)return null;assertStoreAccess(req,session.storeId);
    if(req.user?.staffAccess===true)await requireStaffAction(tx,req,session.storeId,'shifts.close');
    if(req.user?.staffAccess===true&&String(session.terminalPos||'MAIN').toUpperCase()!==await requestTerminal(req))throw Object.assign(new Error('Επίλεξε το ταμείο της βάρδιας.'),{status:403});
    const authentication=await verifyShiftCloseCredential(tx,req.user,session,body);
    if(!authentication.ok)return {authFailed:authentication};
    const pendingInvoices=await checkClosePendingInvoices(tx,{companyId:req.user.companyId,storeId:session.storeId,user:req.user,session});
    // KAT_SAFE_VAULT_CLOSE_ALERT_V1
    const previousSafe=money(session.openingSafe),safeDelta=Number((body.safe-previousSafe).toFixed(2)),safeReason=String(body.safeReason||"").trim();
    if(safeDelta < -0.009 && safeReason.length < 3){const error=new Error(`Το Χρηματοκιβώτιο μειώθηκε από ${previousSafe.toFixed(2)} € σε ${body.safe.toFixed(2)} €. Απαιτείται αιτιολογία πριν κλείσει η βάρδια.`);error.status=409;throw error}
    const ledger=await authoritativeShiftTotals(tx,req.user.companyId,session.storeId,session.id);
    const expected=session.openingOperational+ledger.cashSales+ledger.transferIn-ledger.expenses-ledger.transferOut;
    const actual=body.drawer+body.custody+body.coins,variance=actual-expected,cardVariance=ledger.cardSales-body.eftposTotal;
    if(variance < -0.009){
      const shortage=Math.abs(variance),attemptedAt=new Date(),eventType=body.forceCloseWithShortage?'SHIFT_CLOSED_WITH_CONFIRMED_SHORTAGE':'SHIFT_CLOSE_SHORTAGE_ATTEMPT',details=JSON.stringify({sessionId:session.id,shiftLabel:session.shiftLabel,terminalPos:session.terminalPos,attemptedAt:attemptedAt.toISOString(),decision:body.forceCloseWithShortage?'CLOSE_WITH_SHORTAGE':'RECOUNT_OFFERED',declared:{drawer:body.drawer,custody:body.custody,coins:body.coins,safe:body.safe,eftposTotal:body.eftposTotal},declaredOperational:actual,expectedOperational:expected,variance,shortage});
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details","createdAt") VALUES (${crypto.randomUUID()},${req.user.companyId},${session.storeId},${req.user.operatorId||req.user.id},${req.user.id},${eventType},${details}::jsonb,${attemptedAt})`;
      if(!body.forceCloseWithShortage)return {recountRequired:true,sessionId:session.id,storeId:session.storeId,expectedOperational:expected,actualOperational:actual,variance,shortage};
    }
    const duplicateReview=Math.abs(cardVariance)>0.009?await findConsecutiveDuplicateSales(tx,req.user.companyId,session.storeId,session.openedAt,new Date()):[],duplicateReviewJson=JSON.stringify(duplicateReview);
    if(safeDelta!==null&&Math.abs(safeDelta)>0.009){const description=[`Χρηματοκιβώτιο στο κλείσιμο: ${previousSafe.toFixed(2)} € → ${body.safe.toFixed(2)} €`,safeReason?`Αιτιολογία: ${safeReason}`:null].filter(Boolean).join(" · ");await tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","subtractFromShift","actorId","actorName","occurredAt","createdAt") VALUES (${crypto.randomUUID()},${req.user.companyId},${session.storeId},${session.id},'SAFE_ADJUSTMENT',${safeDelta},${description},false,${req.user.id},${actorName},NOW(),NOW())`}
    const rows=await tx.$queryRaw`
      UPDATE "CashShiftSession" SET "status"='CLOSED',"closedBy"=${req.user.id},"closedByName"=${actorName},"closedAt"=NOW(),
        "cashSales"=${ledger.cashSales},"cardSales"=${ledger.cardSales},"eftposTotal"=${body.eftposTotal},"cardVariance"=${cardVariance},"duplicateReviewJson"=${duplicateReviewJson}::jsonb,"expenses"=${ledger.expenses},
        "closingDrawer"=${body.drawer},"closingCustody"=${body.custody},"closingCoins"=${body.coins},"closingSafe"=${body.safe},"expectedOperational"=${expected},"actualOperational"=${actual},"variance"=${variance},"nextOpeningTotal"=${actual},"closingNote"=${body.note||null},"updatedAt"=NOW()
      WHERE "id"=${session.id} AND "companyId"=${req.user.companyId} AND "status"='OPEN' RETURNING *`;
    if(rows[0])await recordClosePendingInvoices(tx,{companyId:req.user.companyId,storeId:session.storeId,user:req.user,session,snapshot:pendingInvoices});
    if(rows[0]&&authentication.method==="PIN"){
      const details=JSON.stringify({sessionId:session.id,terminalPos:session.terminalPos,credentialMethod:"PIN"});
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details","createdAt") VALUES (${crypto.randomUUID()},${req.user.companyId},${session.storeId},${req.user.operatorId||req.user.id},${req.user.id},'SHIFT_CLOSED_WITH_PERSONAL_PIN',${details}::jsonb,NOW())`;
    }
    return rows[0]?{closed:normalize(rows[0]),storeId:session.storeId,safeChange:Math.abs(safeDelta)>0.009?{previousSafe,newSafe:body.safe,delta:safeDelta,reason:safeReason||null}:null,attendanceSync:await syncOperatorWorkforceAttendance(tx,req,session.storeId,"OUT",session.id)}:null;
  },{maxWait:10000,timeout:30000});
  if(!closeResult)return res.status(409).json({error:"Η βάρδια έχει ήδη κλείσει ή δεν είναι πλέον ενεργή. Δεν δημιουργήθηκε δεύτερο κλείσιμο ή email."});
  if(closeResult.authFailed)return res.status(closeResult.authFailed.status).json({code:closeResult.authFailed.code,error:closeResult.authFailed.error});
  if(closeResult.recountRequired)return res.status(409).json({code:"SHIFT_RECOUNT_REQUIRED",error:`Βρέθηκε έλλειμμα ${Number(closeResult.shortage).toFixed(2)} €. Θέλεις να ξαναμετρήσεις; Πάτησε ΝΑΙ για επανακαταμέτρηση ή ΟΧΙ για κλείσιμο της βάρδιας με καταγεγραμμένο έλλειμμα. Η απόπειρα και τα ποσά καταγράφηκαν στα Συμβάντα.`,...closeResult});
  const {closed,storeId,safeChange,attendanceSync}=closeResult;
  const [store,owners]=await Promise.all([prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId},select:{name:true,responsibleEmail:true}}),prisma.user.findMany({where:{companyId:req.user.companyId,role:"OWNER"},select:{email:true}})]);
  const recipients=[...new Set([...owners.map(owner=>owner.email),store?.responsibleEmail].filter(Boolean))];
  let safeEmailNotification={status:"SKIPPED",recipients:[]};
  if(safeChange?.delta < -0.009){
    const safeRecipients=[...new Set([...recipients,String(process.env.MAIL_TEST_RECIPIENT||"").trim()].filter(Boolean))];
    if(safeRecipients.length){try{const subject=`ΠΡΟΣΟΧΗ · Μείωση Χρηματοκιβωτίου · ${store?.name||"Κατάστημα"}`;const text=[subject,"",`Κατάστημα: ${store?.name||"Κατάστημα"}`,`Βάρδια: ${closed.shiftLabel}`,`Χειριστής: ${actorName}`,`Προηγούμενο ποσό: ${Number(safeChange.previousSafe).toFixed(2)} €`,`Νέο ποσό: ${Number(safeChange.newSafe).toFixed(2)} €`,`Μείωση: ${Math.abs(Number(safeChange.delta)).toFixed(2)} €`,`Αιτιολογία: ${safeChange.reason||"—"}`,"","Αυτόματο μήνυμα από το MyWorkStation."].join("\n");const sent=await sendEmail({companyId:req.user.companyId,storeId,to:safeRecipients,subject,text,html:`<div style="font-family:Arial,sans-serif"><h2>${subject}</h2><p><b>Κατάστημα:</b> ${store?.name||"Κατάστημα"}</p><p><b>Βάρδια:</b> ${closed.shiftLabel}</p><p><b>Χειριστής:</b> ${actorName}</p><p><b>Προηγούμενο:</b> ${Number(safeChange.previousSafe).toFixed(2)} €</p><p><b>Νέο:</b> ${Number(safeChange.newSafe).toFixed(2)} €</p><p><b>Μείωση:</b> ${Math.abs(Number(safeChange.delta)).toFixed(2)} €</p><p><b>Αιτιολογία:</b> ${safeChange.reason||"—"}</p></div>`});safeEmailNotification={status:"SENT",recipients:sent.recipients}}catch(error){console.error("Safe close decrease email failed",error?.message||error);safeEmailNotification={status:"FAILED",recipients:safeRecipients}}}
  }
  res.json({...closed,emailNotification:{status:"MANUAL_SEND_REQUIRED",recipients:[]},safeChange,safeEmailNotification,attendanceSync});
}));

export default router;
