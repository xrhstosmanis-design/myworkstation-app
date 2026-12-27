import {listManualAllocationDocuments,manualPaymentAllocation} from "../services/manual-payment-allocation.js";
import {assertPurchasesNotCancelled,cancelledPurchaseSource} from "../lib/cancelled-purchase-source.js";
import { findMyDataPurchase, hasMyDataPurchaseLines } from "../lib/mydata-pos-receipt.js";
import {findExistingInvoicePaymentReview} from "../lib/pos-invoice-duplicate-review.js";
import {ensureInvoiceCommonDraftSchema,lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {Prisma} from "@prisma/client";
import {requireStaffAction} from '../services/backoffice-staff-access.js';
import {supplierAdvanceContext,associateExpenseAsAdvance,allocateSupplierAdvance} from "../lib/supplier-advance.js";
import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {createPendingInvoicePayment,readPendingInvoices,capturePendingInvoice} from "../services/pos-pending-invoices.js";
import {supplierCreditCashContext,applySupplierCreditCash,assertCreditCashUnlinked} from "../lib/supplier-credit-cash.js";
import {listLedgerPayrollEmployees,resolveLedgerPayroll,linkLedgerPayroll,payrollCategoryLabel} from "../services/ledger-payroll.js";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import { Router } from "express";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { auth } from "../middleware/auth.js";
import { sendLedgerAlertEmail } from "../services/mail.js";
import { expenseReviewStatus } from "./expense-review-policy.js";
import { bankDepositProofReview, ownerSupplierProofError, readBankDepositProofPdf, readSupplierProofPdf, supplierProofMismatch } from "./supplier-proof-pdf-check.js";

import {recordCashTransfer} from "../lib/store-cash-transfer.js";
import {recordShiftCashTransfer,isShiftCashTransfer,readShiftCashTransfers} from "../lib/shift-cash-transfer.js";
import {canCorrectPayment,correctPaymentAmount,paymentCorrectionContext} from "../lib/payment-amount-correction.js";
import {closedShiftCreditCandidates,applyCreditToClosedShift} from "../lib/supplier-credit-closed-shift.js";
import {paymentMethodCorrectionContext,correctPaymentMethod,paymentMethodCorrectionCandidates} from "../lib/payment-method-correction.js";
import {duplicatePaymentCandidates,cancelDuplicatePayment,assertAdvanceNotDuplicate} from "../lib/duplicate-payment-cancel.js";

const router=Router();
let tablesPromise;

const tableStatements=[
  `CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`,
  `CREATE TABLE IF NOT EXISTS "CashShiftSession" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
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
    "openingNote" TEXT,
    "closedBy" TEXT,
    "closedByName" TEXT,
    "closedAt" TIMESTAMPTZ,
    "cashSales" NUMERIC(14,2) NOT NULL DEFAULT 0,
    "cardSales" NUMERIC(14,2) NOT NULL DEFAULT 0,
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
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "openedByName" TEXT`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "closedByName" TEXT`,
  `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "terminalPos" TEXT NOT NULL DEFAULT 'MAIN'`,
  `CREATE TABLE IF NOT EXISTS "StoreTransaction" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "sessionId" TEXT,
    "type" TEXT NOT NULL,
    "amount" NUMERIC(14,2) NOT NULL,
    "description" TEXT,
    "supplierName" TEXT,
    "invoiceDocumentNumber" TEXT,
    "invoicePaymentKey" TEXT,
    "attachmentData" TEXT,
    "attachmentMimeType" TEXT,
    "attachmentFilename" TEXT,
    "attachmentChecksum" TEXT,
    "paymentMethod" TEXT,
    "subtractFromShift" BOOLEAN NOT NULL DEFAULT false,
    "actorId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "reversedAt" TIMESTAMPTZ,
    "reversedBy" TEXT,
    "reversedByName" TEXT,
    "reversalReason" TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS "StoreTransaction_store_occurred_idx"
   ON "StoreTransaction" ("storeId","occurredAt" DESC)`,
  `CREATE INDEX IF NOT EXISTS "StoreTransaction_session_idx"
   ON "StoreTransaction" ("sessionId","occurredAt" DESC)`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentData" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentMimeType" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentFilename" TEXT`,
  `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentChecksum" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "subtractFromShift" BOOLEAN NOT NULL DEFAULT false`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierId" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "expenseCategoryId" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "invoiceDocumentNumber" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "invoicePaymentKey" TEXT`
  ,`ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "returnablePackagingOffset" DECIMAL(12,2)`
  ,`CREATE UNIQUE INDEX IF NOT EXISTS "StoreTransaction_active_invoice_payment_unique" ON "StoreTransaction" ("companyId","invoicePaymentKey") WHERE "type"='SUPPLIER_PAYMENT' AND "reversedAt" IS NULL AND "invoicePaymentKey" IS NOT NULL`
  ,`CREATE INDEX IF NOT EXISTS "StoreTransaction_supplier_idx" ON "StoreTransaction" ("companyId","supplierId","occurredAt" DESC)`
  ,`ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "settlementMode" TEXT`
  ,`CREATE TABLE IF NOT EXISTS "SupplierPaymentSettlement" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL UNIQUE,
    "supplierId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "paymentMethod" TEXT NOT NULL,
    "paidAt" TIMESTAMPTZ NOT NULL,
    "note" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMPTZ,
    "reviewNote" TEXT
  )`
  ,`CREATE INDEX IF NOT EXISTS "SupplierPaymentSettlement_company_status_idx" ON "SupplierPaymentSettlement" ("companyId","status","createdAt" DESC)`
  ,`CREATE TABLE IF NOT EXISTS "SupplierPaymentAllocation" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL REFERENCES "SupplierPaymentSettlement"("id") ON DELETE CASCADE,
    "purchaseDocumentId" TEXT NOT NULL REFERENCES "PurchaseDocument"("id") ON DELETE RESTRICT,
    "amount" NUMERIC(14,2) NOT NULL CHECK ("amount">0),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("settlementId","purchaseDocumentId")
  )`
  ,`CREATE INDEX IF NOT EXISTS "SupplierPaymentAllocation_document_idx" ON "SupplierPaymentAllocation" ("companyId","purchaseDocumentId")`
  ,`CREATE TABLE IF NOT EXISTS "SupplierTurnoverCreditAllocation" (
    "originalPages" JSONB NOT NULL,
    "creditDocumentId" TEXT PRIMARY KEY REFERENCES "PurchaseDocument"("id") ON DELETE RESTRICT,
    "purchaseDocumentId" TEXT NOT NULL REFERENCES "PurchaseDocument"("id") ON DELETE RESTRICT,
    "companyId" TEXT NOT NULL,
    "amount" NUMERIC(14,2) NOT NULL CHECK ("amount">0),
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK ("creditDocumentId"<>"purchaseDocumentId")
  )`
  ,`CREATE INDEX IF NOT EXISTS "SupplierTurnoverCreditAllocation_invoice_idx"
    ON "SupplierTurnoverCreditAllocation" ("companyId","purchaseDocumentId")`
  // Invoices closed by a supplier balance adjustment (lib/supplier-adjustment-settlement.js).
  ,`CREATE TABLE IF NOT EXISTS "SupplierAdjustmentSettlement" (
    "adjustmentId" TEXT NOT NULL,"purchaseDocumentId" TEXT NOT NULL,"companyId" TEXT NOT NULL,
    "amount" NUMERIC(14,2) NOT NULL CHECK ("amount">0),"createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY ("adjustmentId","purchaseDocumentId"))`
  ,`CREATE INDEX IF NOT EXISTS "SupplierAdjustmentSettlement_document_idx" ON "SupplierAdjustmentSettlement" ("companyId","purchaseDocumentId")`
  ,`CREATE TABLE IF NOT EXISTS "OtherExpenseReview" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL UNIQUE,
    "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMPTZ,
    "reviewNote" TEXT
  )`
  ,`CREATE INDEX IF NOT EXISTS "OtherExpenseReview_company_status_idx" ON "OtherExpenseReview" ("companyId","status","createdAt" DESC)`
  ,`CREATE TABLE IF NOT EXISTS "BankAccount" (
    "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,"bankName" TEXT NOT NULL,"ibanMasked" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT TRUE,"createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("storeId","name")
  )`
  ,`CREATE INDEX IF NOT EXISTS "BankAccount_store_active_idx" ON "BankAccount" ("companyId","storeId","active")`
  ,`CREATE TABLE IF NOT EXISTS "BankLedgerEntry" (
    "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,
    "bankAccountId" TEXT NOT NULL REFERENCES "BankAccount"("id") ON DELETE RESTRICT,
    "type" TEXT NOT NULL CHECK ("type" IN ('CASH_DEPOSIT','POS_SETTLEMENT','IRIS_SETTLEMENT','BANK_TRANSFER','CORPORATE_CARD')),
    "amount" NUMERIC(14,2) NOT NULL CHECK ("amount"<>0),
    "status" TEXT NOT NULL DEFAULT 'PENDING_PROOF' CHECK ("status" IN ('PENDING_PROOF','PENDING_REVIEW','CONFIRMED','DISCREPANCY','CANCELLED')),
    "sourceTransactionId" TEXT UNIQUE,"attachmentData" TEXT,"attachmentMimeType" TEXT,"attachmentFilename" TEXT,
    "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdBy" TEXT NOT NULL,"createdByName" TEXT NOT NULL,
    "reviewedBy" TEXT,"reviewedAt" TIMESTAMPTZ,"reviewNote" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`
  ,`ALTER TABLE "BankLedgerEntry" ADD COLUMN IF NOT EXISTS "proofAmount" NUMERIC(14,2)`
  ,`CREATE INDEX IF NOT EXISTS "BankLedgerEntry_account_status_idx" ON "BankLedgerEntry" ("bankAccountId","status","occurredAt" DESC)`
];

async function ensureTables(){
  if(!tablesPromise){
    tablesPromise=(async()=>{
      for(const sql of tableStatements)await executeHotTableBootstrap(prisma,sql);
    })().catch(error=>{tablesPromise=undefined;throw error});
  }
  return tablesPromise;
}

const approvalsPaths=['/api/transactions/supplier-settlements/review','/api/transactions/other-expenses/review','/api/transactions/bank-ledger/review'];
const delegatedApprovalsRead=req=>req.user?.staffAccess===true&&req.method==='GET'&&req.staffGrant?.capability==='approvals.read'&&approvalsPaths.includes(String(req.originalUrl||'').split('?')[0]);
async function requireApprovalsRead(req){
 if(!delegatedApprovalsRead(req)||typeof req.query.storeId!=='string'||req.query.storeId!==req.user.storeId||req.query.companyId&&req.query.companyId!==req.user.companyId)throw staffError();
 await requireStaffGrant(prisma,req.user,req.user.storeId,'approvals.read');
}
async function sendApprovalsRead(req,res,items){
 await requireApprovalsRead(req);
 const keys=['id','transactionId','sourceTransactionId','type','status','paymentMethod','paidAt','note','createdAt','createdByName','amount','proofAmount','advanceDeclared','attachmentFilename','hasAttachment','occurredAt','supplierName','storeName','description','actorName','advanceAmount','automaticCheck','allocations','invoiceDocumentNumber','returnablePackagingOffset','invoiceGrossAmount'];
 const pick=(value,allowed)=>Object.fromEntries(allowed.filter(key=>value?.[key]!==undefined).map(key=>[key,value[key]]));
 const safeItems=items.map(item=>({...Object.fromEntries(keys.filter(key=>item[key]!==undefined).map(key=>[key,item[key]])),
  ...(item.automaticCheck?{automaticCheck:{...pick(item.automaticCheck,['matched','allocationTotal','advanceAmount']),checks:(item.automaticCheck.checks||[]).filter(value=>typeof value==='string')}}:{}),
  ...(Array.isArray(item.allocations)?{allocations:item.allocations.map(value=>pick(value,['purchaseDocumentId','documentNumber','amount']))}:{}),companyId:req.user.companyId,storeId:req.user.storeId}));
 return res.json({companyId:req.user.companyId,storeId:req.user.storeId,items:safeItems});
}

function route(handler){
  return async(req,res)=>{
    try{
      if(delegatedApprovalsRead(req))await requireApprovalsRead(req);else await ensureTables();
      await handler(req,res);
    }catch(error){
      console.error("Store Transactions:",error);
      if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε το είδος συναλλαγής και το ποσό.",details:error.issues});
      if(error?.code==="23505"||error?.code==="P2010")return res.status(409).json({error:"Η ίδια πληρωμή έχει ήδη καταχωρηθεί. Δεν δημιουργήθηκε δεύτερη εγγραφή."});
      return res.status(error?.status||500).json({error:error?.message||"Σφάλμα στις συναλλαγές βάρδιας."});
    }
  };
}

function requireLedgerAccess(req,res,next){
  if(delegatedApprovalsRead(req))return next();
  if(req.user?.staffAccess===true){
    const capability=req.staffGrant?.capability;
    const path=String(req.originalUrl||"").split("?")[0];
    if(['sales.read','payments.supplier','payments.expense'].includes(capability))return next();
    if(capability==='payments.correct-method'&&/^\/api\/transactions\/stores\/[^/]+\/payments\/(?:method-correction-candidates|[^/]+\/(?:method-correction-context|correct-method))$/.test(path))return next();
    if(capability==='payments.cash-transfer'&&/^\/api\/transactions\/stores\/[^/]+\/cash-transfer(?:\/context)?$/.test(path))return next();
    if(capability==='approvals.supplier-recovery'&&/^\/api\/transactions\/stores\/[^/]+\/payments\/[^/]+\/(?:correction-context|correct-amount)$/.test(path))return next();
    if(capability==='approvals.expense-confirm'&&req.method==='POST'&&/^\/api\/transactions\/other-expenses\/[^/]+\/review$/.test(path))return next();
    if(capability==='approvals.supplier-recovery'&&['GET','POST'].includes(req.method)&&/^\/api\/transactions\/other-expenses\/[^/]+\/supplier-advance$/.test(path))return next();
    if(capability==='payments.advance-allocate'&&req.method==='POST'&&/^\/api\/transactions\/stores\/[^/]+\/supplier-advances\/[^/]+\/allocate$/.test(path))return next();
    return res.status(403).json({error:"Δεν έχεις δικαίωμα καταχώρισης συναλλαγών."});
  }
  const backoffice=req.user?.tokenType!=="STORE_OPERATOR"&&["OWNER","ADMIN","MANAGER"].includes(req.user?.role);
  const superAdmin=req.user?.tokenType!=="STORE_OPERATOR"&&req.user?.role==="SUPER_ADMIN";
  const permissions=req.user?.permissions||[];
  const actionPermission=req.method==="POST"&&(
    permissions.includes("SUPPLIER_PAYMENT")||
    permissions.includes("THIRD_PARTY_PAYMENT")||
    permissions.includes("TRANSFER_AMOUNT")
  );
  const transferContext=req.method==="GET"&&/\/stores\/[^/]+\/cash-transfer\/context(?:\?|$)/.test(String(req.originalUrl||""))&&permissions.includes("TRANSFER_AMOUNT");
  const openInvoiceContext=req.method==="GET"&&/\/stores\/[^/]+\/supplier-open-invoices(?:\?|$)/.test(String(req.originalUrl||""))&&permissions.includes("SUPPLIER_PAYMENT");
  const creditContext=req.method==="GET"&&/\/stores\/[^/]+\/supplier-credit-cash(?:\?|$)/.test(String(req.originalUrl||""))&&permissions.includes("SUPPLIER_PAYMENT")&&permissions.includes("SAME_SHIFT_PAYMENTS");
  const pendingInvoiceContext=req.method==="GET"&&/\/stores\/[^/]+\/pending-invoices(?:\?|$)/.test(String(req.originalUrl||""))&&permissions.includes("SUPPLIER_PAYMENT");
  const payrollEmployeesContext=req.method==="GET"&&/\/stores\/[^/]+\/workforce-payroll-employees(?:\?|$)/.test(String(req.originalUrl||""))&&permissions.includes("THIRD_PARTY_PAYMENT");
  const operator=req.user?.tokenType==="STORE_OPERATOR"&&(
    permissions.includes("STORE_LEDGER")||permissions.includes("CASH_CONTROL")||actionPermission||transferContext||creditContext||openInvoiceContext||pendingInvoiceContext||payrollEmployeesContext
  );
  if(!backoffice&&!superAdmin&&!operator)return res.status(403).json({error:"Δεν έχεις δικαίωμα καταχώρισης συναλλαγών."});
  next();
}
function assertStoreAccess(req,storeId){
  if((req.user?.tokenType==="STORE_OPERATOR"||req.user?.staffAccess===true)&&req.user.storeId!==storeId){
    const error=new Error("Η πρόσβαση ισχύει μόνο για το δικό σου κατάστημα.");error.status=403;throw error;
  }
}
async function virtualBankAccount(tx,{companyId,storeId,userId}){
  const existing=await tx.$queryRaw`SELECT "id","name","bankName" FROM "BankAccount" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "name"='Ταμείο Τράπεζας' AND "active"=true LIMIT 1`;
  if(existing[0])return existing[0];
  const id=crypto.randomUUID();
  try{
    const rows=await tx.$queryRaw`INSERT INTO "BankAccount" ("id","companyId","storeId","name","bankName","createdBy") VALUES (${id},${companyId},${storeId},'Ταμείο Τράπεζας','Εικονικό',${userId}) RETURNING "id","name","bankName"`;
    return rows[0];
  }catch(error){
    if(error?.code!=="23505")throw error;
    const rows=await tx.$queryRaw`SELECT "id","name","bankName" FROM "BankAccount" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "name"='Ταμείο Τράπεζας' AND "active"=true LIMIT 1`;
    if(rows[0])return rows[0];
    throw error;
  }
}
async function syncVirtualBankInflows(tx,{companyId,storeId,userId}){
  const account=await virtualBankAccount(tx,{companyId,storeId,userId});
  await tx.$executeRaw`
    INSERT INTO "BankLedgerEntry" ("id","companyId","storeId","bankAccountId","type","amount","status","sourceTransactionId","occurredAt","createdBy","createdByName")
    SELECT 'bank-sale-' || t."id",t."companyId",t."storeId",${account.id},
      CASE WHEN t."type"='SALE_IRIS' OR t."paymentMethod"='IRIS' THEN 'IRIS_SETTLEMENT' ELSE 'POS_SETTLEMENT' END,
      t."amount",'CONFIRMED',t."id",t."occurredAt",
      COALESCE(NULLIF(t."actorId",''),${userId}),COALESCE(NULLIF(t."actorName",''),'MyWorkStation')
    FROM "StoreTransaction" t
    WHERE t."companyId"=${companyId} AND t."storeId"=${storeId}
      AND t."reversedAt" IS NULL AND t."amount">0
      AND (t."type" IN ('SALE_CARD','SALE_IRIS') OR (t."type"='SALE_CARD' AND t."paymentMethod"='IRIS'))
    ON CONFLICT ("sourceTransactionId") DO NOTHING
  `;
}
async function ownedStore(storeId,companyId){
  const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true}});
  if(!store){const error=new Error("Δεν βρέθηκε ενεργό κατάστημα.");error.status=404;throw error}
  return store;
}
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
function normalize(row){
  if(!row)return null;
  return {...row,amount:Number(row.amount||0),subtractFromShift:Boolean(row.subtractFromShift)};
}
function totals(rows){
  const active=rows.filter(row=>!row.reversedAt);
  const sum=type=>active.filter(row=>row.type===type).reduce((total,row)=>total+Number(row.amount||0),0);
  const sumShiftExpense=type=>active.filter(row=>row.type===type&&row.subtractFromShift).reduce((total,row)=>total+Number(row.amount||0),0);
  const supplierPayments=sum("SUPPLIER_PAYMENT");
  const otherExpenses=sum("OTHER_EXPENSE");
  const deductedSupplierPayments=sumShiftExpense("SUPPLIER_PAYMENT");
  const deductedOtherExpenses=sumShiftExpense("OTHER_EXPENSE");
  const bankDeposits=sumShiftExpense("BANK_DEPOSIT");
  return {
    cashSales:sum("SALE_CASH")+sum("CUSTOMER_RECEIPT_CASH"),
    cardSales:sum("SALE_CARD")+sum("SALE_IRIS")+sum("CUSTOMER_RECEIPT_CARD"),
    irisSales:sum("SALE_IRIS"),
    transferIn:sum("TRANSFER_AMOUNT"),
    transferOut:sum("TRANSFER_OUT"),
    supplierPayments,
    otherExpenses,
    cashExpensesTotal:deductedSupplierPayments+deductedOtherExpenses,
    expensesTotal:deductedSupplierPayments+deductedOtherExpenses+bankDeposits,
    recordedExpensesTotal:supplierPayments+otherExpenses,
    deductedSupplierPayments,
    deductedOtherExpenses,
    bankDeposits,
    percentages:sum("PERCENTAGES"),
    count:active.length
  };
}

const SUPPLIER_PAYMENT_PHOTO_MAX_BYTES = 5_000_000;
const TRANSACTION_ATTACHMENT_MAX_DATA_URL_LENGTH = 4 * Math.ceil(SUPPLIER_PAYMENT_PHOTO_MAX_BYTES / 3) + 32;

const transactionSchema=z.object({
  type:z.enum(["SALE_CASH","SALE_CARD","SUPPLIER_PAYMENT","OTHER_EXPENSE","PERCENTAGES","TRANSFER_AMOUNT"]),
  amount:z.coerce.number().finite().refine(value=>value!==0,{message:"Το ποσό δεν μπορεί να είναι μηδενικό."}).refine(value=>Math.abs(value)<=999999999,{message:"Το ποσό είναι πολύ μεγάλο."}),
  description:z.string().trim().max(500).optional().nullable(),
  expenseCategoryId:z.string().trim().min(1).max(180).optional().nullable(),
  payroll:z.object({
    employeeId:z.string().trim().min(1).max(180),
    period:z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    kind:z.enum(["PAYROLL","OVERTIME","REST_DAY","ADVANCE","DIFFERENCE"]),
    hours:z.number().finite().positive().max(744).optional()
  }).strict().refine(value=>(value.kind==="OVERTIME")===(value.hours!==undefined)).optional(),
  supplierName:z.string().trim().max(180).optional().nullable(),
  supplierId:z.string().optional().nullable(),
  invoiceDocumentNumber:z.string().trim().min(1).max(80).optional().nullable(),
  returnablePackagingOffset:z.number().positive().max(999999999).optional(),
  existingMyDataDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  deferredInvoice:z.object({documentDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),sessionId:z.string().trim().min(1).max(180)}).optional(),
  evidenceMode:z.enum(["DOCUMENT","NO_DOCUMENT"]).optional().nullable(),
  purchaseDocumentId:z.string().trim().min(1).max(180).optional().nullable(),
  paymentSource:z.enum(["CASH_SHIFT","EXTERNAL"]).optional().nullable(),
  paymentMethod:z.enum(["CASH_SHIFT","CORPORATE_CARD","BANK_TRANSFER","EMPLOYEE_REIMBURSEMENT"]).optional().nullable(),
  idempotencyKey:z.string().trim().min(8).max(180).optional().nullable(),
  subtractFromShift:z.coerce.boolean().optional().default(false),
  attachment:z.object({dataUrl:z.string().max(TRANSACTION_ATTACHMENT_MAX_DATA_URL_LENGTH),filename:z.string().trim().min(1).max(180)}).optional().nullable()
});

const supplierSettlementSchema=z.object({
  supplierId:z.string().trim().min(1).max(180),
  paymentMethod:z.enum(["CASH_SHIFT","CORPORATE_CARD","BANK_TRANSFER","EMPLOYEE_REIMBURSEMENT"]),
  totalAmount:z.coerce.number().finite().positive().max(999999999).refine(v=>Math.abs(v*100-Math.round(v*100))<0.00001).optional(),
  advanceAcknowledged:z.boolean().optional().default(false),
  duplicateAcknowledged:z.boolean().optional().default(false),
  paidAt:z.coerce.date(),
  note:z.string().trim().max(500).optional().nullable(),
  idempotencyKey:z.string().trim().min(8).max(180),
  evidenceMode:z.enum(["DOCUMENT","NO_DOCUMENT"]).optional().default("DOCUMENT"),
  noDocumentAcknowledged:z.boolean().optional().default(false),
  attachment:z.object({dataUrl:z.string().max(1800000),filename:z.string().trim().min(1).max(180)}).optional().nullable(),
  allocations:z.array(z.object({purchaseDocumentId:z.string().trim().min(1).max(180),amount:z.coerce.number().finite().positive().max(999999999).refine(v=>Math.abs(v*100-Math.round(v*100))<0.00001)})).max(80)
}).superRefine((body,ctx)=>{
  const allocated=body.allocations.reduce((sum,row)=>sum+Math.round(row.amount*100),0),paid=body.totalAmount===undefined?allocated:Math.round(body.totalAmount*100);
  if(paid<=0||paid>99999999900||paid<allocated)ctx.addIssue({code:z.ZodIssueCode.custom,path:["totalAmount"],message:"Το ποσό πληρωμής πρέπει να καλύπτει τις επιλεγμένες κατανομές."});
  if(paid>allocated&&body.advanceAcknowledged!==true)ctx.addIssue({code:z.ZodIssueCode.custom,path:["advanceAcknowledged"],message:"Επιβεβαίωσε ότι η διαφορά μένει ως έναντι στον προμηθευτή."});
  if(body.evidenceMode==="NO_DOCUMENT"){
    if(body.attachment)ctx.addIssue({code:z.ZodIssueCode.custom,path:["attachment"],message:"Η δήλωση χωρίς αποδεικτικό δεν μπορεί να περιλαμβάνει αποδεικτικό."});
    if(body.noDocumentAcknowledged!==true)ctx.addIssue({code:z.ZodIssueCode.custom,path:["noDocumentAcknowledged"],message:"Αποδέξου ρητά τη δήλωση ευθύνης για την πληρωμή χωρίς αποδεικτικό."});
  }else if(!body.attachment)ctx.addIssue({code:z.ZodIssueCode.custom,path:["attachment"],message:"Ανέβασε αποδεικτικό ή αποδέξου τη δήλωση ευθύνης χωρίς αποδεικτικό."});
});

function supplierSettlementResponsibility(body,supplierName,total){
  const method={CASH_SHIFT:"μετρητά της ενεργής βάρδιας",CORPORATE_CARD:"εταιρική κάρτα",BANK_TRANSFER:"τραπεζική μεταφορά",EMPLOYEE_REIMBURSEMENT:"πληρωμή υπαλλήλου προς επιστροφή"}[body.paymentMethod];
  return `Δηλώνω υπεύθυνα ότι πραγματοποίησα την πληρωμή ${total.toFixed(2)} € στον προμηθευτή ${supplierName} με ${method} και αναλαμβάνω την ευθύνη της καταχώρισης χωρίς αποδεικτικό.`;
}

function parseAttachment(attachment, { allowLargerPhoto = false } = {}){
  if(!attachment)return null;
  const match=/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/.exec(attachment.dataUrl);
  if(!match){const error=new Error("Το παραστατικό πρέπει να είναι JPEG, PNG, WEBP ή PDF.");error.status=400;throw error}
  const bytes=Buffer.from(match[2],"base64");
  const largerPhoto = allowLargerPhoto && match[1].startsWith("image/");
  const maxBytes = largerPhoto ? SUPPLIER_PAYMENT_PHOTO_MAX_BYTES : 1_200_000;
  if (bytes.length < 100 || bytes.length > maxBytes) {
    const error = new Error(largerPhoto ? "Η φωτογραφία πρέπει να είναι έως 5 MB." : "Το παραστατικό πρέπει να είναι έως 1,2 MB.");
    error.status = 400;
    throw error;
  }
  if(match[1]==="application/pdf"&&!bytes.subarray(0,5).equals(Buffer.from("%PDF-"))){const error=new Error("Το PDF παραστατικό δεν είναι έγκυρο.");error.status=400;throw error}
  return {dataUrl:attachment.dataUrl,mimeType:match[1],filename:attachment.filename,checksum:crypto.createHash("sha256").update(bytes).digest("hex")};
}

function paymentId(companyId,storeId,key){
  return `pay_${crypto.createHash("sha256").update(`${companyId}:${storeId}:${key}`).digest("hex")}`;
}

function normalizeInvoicePaymentReference(value){
  return String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("el-GR").replace(/[^A-ZΑ-Ω0-9]/g,"");
}

function invoicePaymentReference(body){
  if(body.invoiceDocumentNumber)return normalizeInvoicePaymentReference(body.invoiceDocumentNumber);
  const match=String(body.description||"").match(/(?:τιμολόγιο|invoice)\s+(.+?)(?:\s+[—–]\s+|$)/iu);
  return normalizeInvoicePaymentReference(match?.[1]);
}

async function alertRecipients(companyId,store){
  const owners=await prisma.user.findMany({where:{companyId,role:"OWNER"},select:{email:true}});
  return [...new Set([...owners.map(owner=>owner.email),store.responsibleEmail].map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))];
}

async function notifyLedgerAlert({companyId,store,kind,transaction,actorName,reason}){
  const recipients=await alertRecipients(companyId,store);
  if(!recipients.length)return {status:"SKIPPED",recipients:[]};
  try{
    await sendLedgerAlertEmail({companyId,storeId:store.id,to:recipients,kind,storeName:store.name,amount:transaction.amount,actorName,occurredAt:transaction.reversedAt||transaction.occurredAt,description:transaction.description,reason,originalType:transaction.type});
    return {status:"SENT",recipients};
  }catch(error){
    console.error("Store transaction email notification failed:",error?.message||error);
    return {status:"FAILED",recipients};
  }
}

async function reconcileOnlineSalesForOpenSession({store,companyId,openSession}){
  if(!openSession)return;
  try{
    const exists=await prisma.$queryRawUnsafe(`SELECT CAST(to_regclass('"OnlineOrder"') AS TEXT) AS "tableName"`);
    if(!exists?.[0]?.tableName)return;
    await prisma.$transaction(async tx=>{
      await tx.$executeRaw`
        WITH delivered AS (
          SELECT o."saleId",
                 COALESCE(ev."employeeId",o."assignedEmployeeId") AS "employeeId",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          LEFT JOIN LATERAL (
            SELECT e."employeeId"
            FROM "OnlineOrderStatusEvent" e
            WHERE e."orderId"=o."id" AND e."toStatus"='DELIVERED' AND e."employeeId" IS NOT NULL
            ORDER BY e."createdAt" DESC LIMIT 1
          ) ev ON TRUE
          WHERE o."companyId"=${companyId}
            AND o."storeId"=${store.id}
            AND o."status"='DELIVERED'
            AND o."saleId" IS NOT NULL
            AND COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt")>=${openSession.openedAt}
        )
        UPDATE "Sale" s
        SET "operatorEmployeeId"=COALESCE(d."employeeId",s."operatorEmployeeId"),
            "createdAt"=COALESCE(d."postedAt",s."createdAt")
        FROM delivered d
        WHERE s."id"=d."saleId"
      `;
      await tx.$executeRaw`
        WITH delivered AS (
          SELECT o."id" AS "orderId",o."orderNumber",o."paymentMethod",o."total",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          WHERE o."companyId"=${companyId}
            AND o."storeId"=${store.id}
            AND o."status"='DELIVERED'
            AND o."saleId" IS NOT NULL
            AND COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt")>=${openSession.openedAt}
        )
        UPDATE "StoreTransaction" t
        SET "sessionId"=${openSession.id},
            "type"=CASE WHEN d."paymentMethod"='CASH' THEN 'SALE_CASH' ELSE 'SALE_CARD' END,
            "amount"=d."total",
            "description"='ONLINE ΠΑΡΑΓΓΕΛΙΑ ' || d."orderNumber",
            "actorId"=${openSession.openedBy},
            "actorName"=${openSession.openedByName||"Online"},
            "occurredAt"=d."postedAt"
        FROM delivered d
        WHERE t."companyId"=${companyId}
          AND t."storeId"=${store.id}
          AND t."description" ILIKE ('%' || d."orderNumber" || '%')
      `;
      await tx.$executeRaw`
        WITH delivered AS (
          SELECT o."id" AS "orderId",o."orderNumber",o."paymentMethod",o."total",
                 COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt") AS "postedAt"
          FROM "OnlineOrder" o
          WHERE o."companyId"=${companyId}
            AND o."storeId"=${store.id}
            AND o."status"='DELIVERED'
            AND o."saleId" IS NOT NULL
            AND COALESCE(o."deliveredAt",o."commercialPostedAt",o."updatedAt",o."createdAt")>=${openSession.openedAt}
        )
        INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","actorId","actorName","occurredAt","createdAt")
        SELECT 'online-order-' || d."orderId",${companyId},${store.id},${openSession.id},
               CASE WHEN d."paymentMethod"='CASH' THEN 'SALE_CASH' ELSE 'SALE_CARD' END,
               d."total",'ONLINE ΠΑΡΑΓΓΕΛΙΑ ' || d."orderNumber",${openSession.openedBy},${openSession.openedByName||"Online"},d."postedAt",CURRENT_TIMESTAMP
        FROM delivered d
        WHERE NOT EXISTS (
          SELECT 1 FROM "StoreTransaction" t
          WHERE t."companyId"=${companyId}
            AND t."storeId"=${store.id}
            AND t."description" ILIKE ('%' || d."orderNumber" || '%')
        )
        ON CONFLICT ("id") DO NOTHING
      `;
    });
  }catch(error){
    console.error("Online shift reconciliation failed:",error?.message||error);
  }
}

router.use(auth,requireLedgerAccess);

async function correctionScope(req,capability='approvals.supplier-recovery'){
  assertStoreAccess(req,req.params.storeId);
  const storeId=req.params.storeId;
  const platform=req.user.tokenType!=='STORE_OPERATOR'&&req.user.staffAccess!==true&&isSuperAdminReview(req);
  const store=platform
    ?(await prisma.$queryRaw`SELECT "id","companyId" FROM "Store" WHERE "id"=${storeId} AND "active"=true`)[0]
    :await ownedStore(storeId,req.user.companyId);
  if(!store)throw Object.assign(new Error("Δεν βρέθηκε το ενεργό κατάστημα."),{status:404});
  const companyId=store.companyId||req.user.companyId;
  const user={...req.user,companyId,role:platform?'SUPER_ADMIN':req.user.role,paymentCorrectionCapability:req.staffGrant?.capability,
    closedShiftCorrection:req.user.staffAccess===true&&req.staffGrant?.capabilities?.includes('payments.correct-method-closed')===true};
  const authorize=req.user.staffAccess===true?db=>requireStaffAction(db,req,storeId,capability):null;
  const authorizeClosed=req.user.staffAccess===true?db=>requireStaffGrant(db,req.user,storeId,'payments.correct-method-closed'):null;
  if(authorize)await authorize(prisma);
  return {companyId,storeId,transactionId:req.params.transactionId,user,authorize,authorizeClosed,terminalPos:platform?null:await requestTerminal(req)};
}
router.get("/stores/:storeId/payments/:transactionId/correction-context",route(async(req,res)=>{
  res.json(await paymentCorrectionContext(prisma,await correctionScope(req)));
}));
router.post("/stores/:storeId/payments/:transactionId/correct-amount",route(async(req,res)=>{
  res.json(await correctPaymentAmount(prisma,await correctionScope(req),req.body||{}));
}));
router.get("/stores/:storeId/payments/method-correction-candidates",route(async(req,res)=>{
  res.json(await paymentMethodCorrectionCandidates(prisma,await correctionScope(req,'payments.correct-method'),{days:req.query?.days}));
}));
router.get("/stores/:storeId/payments/:transactionId/method-correction-context",route(async(req,res)=>{
  res.json(await paymentMethodCorrectionContext(prisma,await correctionScope(req,'payments.correct-method')));
}));
router.post("/stores/:storeId/payments/:transactionId/correct-method",route(async(req,res)=>{
  res.json(await correctPaymentMethod(prisma,await correctionScope(req,'payments.correct-method'),req.body||{}));
}));

router.get("/stores/:storeId/payments/duplicate-candidates",route(async(req,res)=>{
  res.json(await duplicatePaymentCandidates(prisma,await correctionScope(req,'payments.correct-method-closed'),{days:req.query?.days}));
}));
router.post("/stores/:storeId/payments/:transactionId/cancel-duplicate",route(async(req,res)=>{
  res.json(await cancelDuplicatePayment(prisma,await correctionScope(req,'payments.correct-method-closed'),req.body||{}));
}));

router.get("/stores/:storeId/closed-shift-credits",route(async(req,res)=>{
  const creditDocumentId=z.string().trim().min(1).max(180).optional().parse(req.query?.creditDocumentId)||null;
  res.json(await closedShiftCreditCandidates(prisma,await correctionScope(req,'payments.correct-method-closed'),{days:req.query?.days,creditDocumentId}));
}));
router.post("/stores/:storeId/closed-shift-credits",route(async(req,res)=>{
  res.status(201).json(await applyCreditToClosedShift(prisma,await correctionScope(req,'payments.correct-method-closed'),req.body||{}));
}));

router.post("/stores/:storeId/bank-deposits",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const body=z.object({amount:z.coerce.number().positive().max(999999999),depositedAt:z.coerce.date(),depositor:z.string().trim().min(2).max(160),note:z.string().trim().max(500).optional().nullable(),attachment:z.object({dataUrl:z.string().max(1800000),filename:z.string().trim().min(1).max(180)}).optional().nullable(),idempotencyKey:z.string().trim().min(8).max(180)}).parse(req.body||{});
  const attachment=parseAttachment(body.attachment);
  // Read outside the transaction: a PDF must not hold the shift locked.
  const parsedAmount=attachment?.mimeType==="application/pdf"
    ?await readBankDepositProofPdf(Buffer.from(attachment.dataUrl.split(",")[1],"base64")):null;
  const review=attachment?bankDepositProofReview({amount:body.amount,parsedAmount}):{status:"PENDING_PROOF",proofAmount:null,note:null};
  const terminalPos=await requestTerminal(req),transactionId=paymentId(req.user.companyId,store.id,body.idempotencyKey),actorName=req.user.fullName||"Χρήστης";
  const result=await prisma.$transaction(async tx=>{
    const account=await virtualBankAccount(tx,{companyId:req.user.companyId,storeId:store.id,userId:req.user.id});
    const existing=await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "id"=${transactionId} LIMIT 1`;if(existing[0]){const error=new Error("Η ίδια κατάθεση έχει ήδη καταχωρηθεί.");error.status=409;throw error}
    const rows=await tx.$queryRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","subtractFromShift","paymentMethod","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum","occurredAt") SELECT ${transactionId},${req.user.companyId},${store.id},shift."id",'BANK_DEPOSIT',${body.amount},${`Κατάθεση τράπεζας · ${account.bankName} · ${body.depositor}`},true,'CASH_SHIFT',${req.user.id},${actorName},${attachment?.dataUrl||null},${attachment?.mimeType||null},${attachment?.filename||null},${attachment?.checksum||null},${body.depositedAt} FROM "CashShiftSession" shift WHERE shift."companyId"=${req.user.companyId} AND shift."storeId"=${store.id} AND shift."terminalPos"=${terminalPos} AND shift."status"='OPEN' ORDER BY shift."openedAt" DESC LIMIT 1 FOR KEY SHARE OF shift RETURNING *`;
    if(!rows[0]){const error=new Error("Απαιτείται ενεργή βάρδια για κατάθεση μετρητών.");error.status=409;throw error}
    const ledger=await tx.$queryRaw`INSERT INTO "BankLedgerEntry" ("id","companyId","storeId","bankAccountId","type","amount","status","sourceTransactionId","attachmentData","attachmentMimeType","attachmentFilename","proofAmount","reviewNote","occurredAt","createdBy","createdByName") VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${account.id},'CASH_DEPOSIT',${body.amount},${review.status},${transactionId},${attachment?.dataUrl||null},${attachment?.mimeType||null},${attachment?.filename||null},${review.proofAmount},${review.note},${body.depositedAt},${req.user.id},${actorName}) RETURNING *`;
    return {transaction:normalize(rows[0]),ledger:ledger[0],account};
  });
  res.status(201).json({ok:true,...result,status:result.ledger.status});
}));

router.get("/stores/:storeId/payroll-employees",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const items=await prisma.$queryRaw`SELECT e."id",e."fullName",e."position" FROM "Employee" e JOIN "Store" s ON s."id"=e."storeId" WHERE s."companyId"=${req.user.companyId} AND e."storeId"=${store.id} AND e."active"=true ORDER BY e."fullName"`;
  res.json({items});
}));
router.get("/stores/:storeId/workforce-payroll-employees",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  if(req.user.tokenType==="STORE_OPERATOR"&&!req.user.permissions?.includes("THIRD_PARTY_PAYMENT"))
    return res.status(403).json({error:"Δεν έχεις δικαίωμα πληρωμής μισθοδοσίας."});
  const items=await listLedgerPayrollEmployees(prisma,req.user.companyId,store.id);
  res.json({items});
}));

router.get("/stores/:storeId/supplier-credit-cash",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);await ownedStore(req.params.storeId,req.user.companyId);
  const supplierId=z.string().trim().min(1).max(180).parse(req.query.supplierId);
  res.json(await supplierCreditCashContext(prisma,{companyId:req.user.companyId,storeId:req.params.storeId,terminalPos:await requestTerminal(req),user:req.user},supplierId));
}));
router.post("/stores/:storeId/supplier-credit-cash",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);await ownedStore(req.params.storeId,req.user.companyId);
  const result=await applySupplierCreditCash(prisma,{companyId:req.user.companyId,storeId:req.params.storeId,terminalPos:await requestTerminal(req),user:req.user},req.body);
  res.status(result.duplicate?200:201).json(result);
}));

// The original POS document owns the payable balance even after the purchase
// order posts a separate inventory document.
function turnoverCreditInvoiceEligible(){
  return Prisma.sql`
  d."documentType"='INVOICE' AND d."settlementMode"='CREDIT' AND (
    d."status"='APPROVED' OR (
      d."status"='DRAFT' AND d."sourceType"='POS_OCR_DRAFT' AND EXISTS (
        SELECT 1
        FROM "InvoiceStockPosting" stock
        JOIN "PurchaseOrder" o ON o."id"=stock."orderId" AND o."companyId"=stock."companyId"
          AND o."storeId"=stock."storeId" AND o."sourceDocumentId"=stock."sourceDocumentId"
        JOIN "PurchaseOrderPosting" posting ON posting."orderId"=o."id" AND posting."companyId"=o."companyId"
          AND posting."purchaseDocumentId"=stock."postedDocumentId"
        JOIN "PurchaseDocument" posted ON posted."id"=posting."purchaseDocumentId"
          AND posted."companyId"=o."companyId" AND posted."storeId"=o."storeId"
        WHERE stock."companyId"=d."companyId" AND stock."storeId"=d."storeId"
          AND stock."sourceDocumentId"=d."id" AND stock."path"='PURCHASE_ORDER'
          AND o."sourceType"='POS_OCR_DRAFT' AND o."status"='INVOICED'
          AND o."supplierId"=d."supplierId" AND posting."supplierId"=d."supplierId"
          AND posted."supplierId"=d."supplierId" AND posted."id"<>d."id"
          AND posted."sourceType"='PURCHASE_ORDER' AND posted."documentType"='INVOICE'
          AND posted."status"='APPROVED'
      )
    )
  )
`;
}

// 21/12/2026: an invoice that arrived only through myDATA (never through the POS)
// keeps settlementMode NULL, so it never appeared as an open invoice and could not
// be paid. It is open when it is the APPROVED posted document of an INVOICED order
// whose myDATA source draft has no payment, there is no other approved document
// with the same number, and no active payment carries its number.
const openInvoiceEligible=()=>Prisma.sql`(COALESCE(d."settlementMode",'')='CREDIT' OR ${unsettledMyDataInvoice()})`;
const unsettledMyDataInvoice=()=>Prisma.sql`(
  (
    d."settlementMode" IS NULL AND d."status"='APPROVED' AND d."documentType"='INVOICE' AND d."paymentTransactionId" IS NULL
    AND EXISTS(
      SELECT 1 FROM "PurchaseOrderPosting" p
      JOIN "PurchaseOrder" o ON o."id"=p."orderId" AND o."companyId"=p."companyId"
      JOIN "PurchaseDocument" src ON src."id"=o."sourceDocumentId" AND src."companyId"=o."companyId" AND src."storeId"=o."storeId"
      JOIN "MyDataInboundDocument" m ON m."companyId"=src."companyId" AND m."storeId"=src."storeId" AND m."rawPayload"->>'mydataDraftDocumentId'=src."id"
      WHERE p."purchaseDocumentId"=d."id" AND p."companyId"=d."companyId" AND o."storeId"=d."storeId" AND o."status"='INVOICED'
        AND src."paymentTransactionId" IS NULL AND src."settlementMode" IS NULL
        AND NOT EXISTS(SELECT 1 FROM "SupplierPaymentAllocation" a WHERE a."purchaseDocumentId"=src."id")
        AND NOT EXISTS(SELECT 1 FROM "SupplierAdjustmentSettlement" a WHERE a."purchaseDocumentId"=src."id")
      -- Keeps the check per invoice. Without it PostgreSQL hashes the myDATA rows of
      -- every store on the platform for each request (about 30 seconds, 26/12/2026).
      OFFSET 0
    )
    AND NOT EXISTS(
      SELECT 1 FROM "PurchaseDocument" other WHERE other."companyId"=d."companyId" AND other."id"<>d."id" AND other."status"='APPROVED' AND other."supplierId"=d."supplierId"
        AND regexp_replace(upper(coalesce(other."documentNumber",'')),'[^A-ZΑ-Ω0-9]','','g')=regexp_replace(upper(coalesce(d."documentNumber",'')),'[^A-ZΑ-Ω0-9]','','g')
    )
    AND NOT EXISTS(
      SELECT 1 FROM "StoreTransaction" paid WHERE paid."companyId"=d."companyId" AND paid."storeId"=d."storeId" AND paid."supplierId"=d."supplierId"
        AND paid."type"='SUPPLIER_PAYMENT' AND paid."reversedAt" IS NULL AND COALESCE(paid."invoiceDocumentNumber",'')<>''
        AND regexp_replace(upper(paid."invoiceDocumentNumber"),'[^A-ZΑ-Ω0-9]','','g')=regexp_replace(upper(coalesce(d."documentNumber",'')),'[^A-ZΑ-Ω0-9]','','g')
    )
  )
)`;

// The operator sees only the still allocatable balance of credit invoices. Pending
// settlements reserve their amount, so two terminals cannot pay the same balance.
router.get("/stores/:storeId/supplier-open-invoices",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  await ownedStore(req.params.storeId,req.user.companyId);
  const supplierId=z.string().trim().min(1).max(180).parse(req.query.supplierId);
  const supplier=await prisma.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "id"=${supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
  if(!supplier[0])return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
  const turnoverCredit=req.query.purpose==="turnover-credit";
  if(turnoverCredit)await ensureInvoiceCommonDraftSchema(prisma);
  const eligibility=turnoverCredit
    ? Prisma.sql`, (${turnoverCreditInvoiceEligible()}) AS "eligibleForTurnoverCredit"`
    : Prisma.empty;
  const rows=await prisma.$queryRaw`
    SELECT d."id",d."documentNumber",d."documentDate",round(d."totalGross",2) AS "totalGross",d."status",d."documentType",st."name" AS "storeName",
      payment."amount" AS "reservedAmount", credit."amount" AS "creditAmount", adjusted."amount" AS "adjustmentAmount"${eligibility}
    FROM "PurchaseDocument" d
    JOIN "Store" st ON st."id"=d."storeId"
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(a."amount"),0) AS "amount"
      FROM "SupplierPaymentAllocation" a
      JOIN "SupplierPaymentSettlement" ss ON ss."id"=a."settlementId" AND ss."companyId"=d."companyId"
      JOIN "StoreTransaction" tx ON tx."id"=ss."transactionId" AND tx."companyId"=d."companyId"
      WHERE a."purchaseDocumentId"=d."id" AND a."companyId"=d."companyId"
        AND ss."status"<>'CANCELLED' AND tx."reversedAt" IS NULL
    ) payment
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(a."amount"),0) AS "amount"
      FROM "SupplierTurnoverCreditAllocation" a
      WHERE a."purchaseDocumentId"=d."id" AND a."companyId"=d."companyId"
    ) credit
    CROSS JOIN LATERAL (
      SELECT COALESCE(SUM(a."amount"),0) AS "amount"
      FROM "SupplierAdjustmentSettlement" a
      WHERE a."purchaseDocumentId"=d."id" AND a."companyId"=d."companyId"
    ) adjusted
    WHERE d."companyId"=${req.user.companyId} AND d."storeId"=${req.params.storeId} AND d."supplierId"=${supplierId}
      AND d."documentType"<>'CREDIT_NOTE'
      AND d."status" IN ('DRAFT','APPROVED') AND ${openInvoiceEligible()} AND NOT ${cancelledPurchaseSource()}
      AND round(d."totalGross",2)>payment."amount"+credit."amount"+adjusted."amount"
    ORDER BY d."documentDate" ASC,d."id" ASC
  `;
  const advanceData=await availableSupplierAdvances(req.user.companyId,req.params.storeId,supplierId);
  if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,req.params.storeId,'payments.supplier');
  res.json({...advanceData,supplier:{id:supplier[0].id,name:supplier[0].name},items:rows.map(row=>({
    ...row,totalGross:Number(row.totalGross||0),reservedAmount:Number(row.reservedAmount||0),
    creditAmount:Number(row.creditAmount||0),
    adjustmentAmount:Number(row.adjustmentAmount||0),
    outstandingAmount:Number((Number(row.totalGross||0)-Number(row.reservedAmount||0)-Number(row.creditAmount||0)-Number(row.adjustmentAmount||0)).toFixed(2))
  }))});
}));

const turnoverCreditInput=z.object({
  supplierId:z.string().trim().min(1).max(180),
  invoiceId:z.string().trim().min(1).max(180),
  documentNumber:z.string().trim().min(1).max(80),
  documentDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  grossCents:z.number().int().positive().max(999999999999),
  netCents:z.number().int().nonnegative().max(999999999999),
  pages:z.array(z.object({filename:z.string().max(255),dataUrl:z.string().max(7500000)})).min(1).max(5)
});

router.post("/stores/:storeId/supplier-turnover-credit",route(async(req,res)=>{
  const {storeId}=req.params;
  const {companyId}=req.user;
  assertStoreAccess(req,storeId);
  await ownedStore(storeId,companyId);
  if(req.user.tokenType==="STORE_OPERATOR"&&!req.user.permissions?.includes("SUPPLIER_PAYMENT"))
    return res.status(403).json({error:"Δεν έχεις δικαίωμα καταχώρισης πιστωτικού προμηθευτή."});
  const body=turnoverCreditInput.parse(req.body);
  const date=new Date(body.documentDate+"T00:00:00Z");
  const reference=normalizeInvoicePaymentReference(body.documentNumber);
  if(!reference||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==body.documentDate||body.netCents>body.grossCents)
    return res.status(400).json({error:"Έλεγξε τον αριθμό, την ημερομηνία και τα ποσά του πιστωτικού."});
  const pages=body.pages.map(page=>parseAttachment(page,{allowLargerPhoto:true}));
  await ensureInvoiceCommonDraftSchema(prisma);
  const result=await prisma.$transaction(async tx=>{
    if(req.user.staffAccess===true)await requireStaffAction(tx,req,storeId,'payments.supplier');
    await lockInvoiceStore(tx,companyId,storeId);
    const fail=message=>{throw Object.assign(new Error(message),{status:409})};
    const year=date.getUTCFullYear(),lockKey=JSON.stringify(["turnover-credit",companyId,body.supplierId,year]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey},0))::text AS locked`;
    const supplier=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${companyId} AND "active"=true`;
    if(!supplier.length)fail("Δεν βρέθηκε ενεργός προμηθευτής.");
    const existing=await tx.$queryRaw`
      SELECT d."id",d."storeId",d."documentNumber",TO_CHAR(d."documentDate",'YYYY-MM-DD') AS "documentDate",d."totalNet",d."totalGross",
        a."purchaseDocumentId",a."amount"
      FROM "PurchaseDocument" d
      LEFT JOIN "SupplierTurnoverCreditAllocation" a ON a."creditDocumentId"=d."id" AND a."companyId"=d."companyId"
      WHERE d."companyId"=${companyId} AND d."supplierId"=${body.supplierId} AND d."documentType"='CREDIT_NOTE'
        AND d."documentDate">=make_date(${year}::int,1,1)
        AND d."documentDate"<make_date(${year+1}::int,1,1)
    `;
    const matches=existing.filter(row=>normalizeInvoicePaymentReference(row.documentNumber)===reference);
    let existingCreditId=null;
    if(matches.length){
      const [match]=matches;
      if(matches.length===1&&match.storeId===storeId&&match.purchaseDocumentId===body.invoiceId&&
         match.documentDate===body.documentDate&&Math.round(Number(match.totalGross)*100)===body.grossCents&&
         Math.round(Number(match.totalNet)*100)===body.netCents)
        return {duplicate:true,creditDocumentId:match.id,appliedAmount:Number(match.amount),remainingCredit:(body.grossCents-Math.round(Number(match.amount)*100))/100};
      if(matches.length!==1||match.storeId!==storeId||match.purchaseDocumentId||
         match.documentDate!==body.documentDate||Math.round(Number(match.totalGross)*100)!==body.grossCents||
         Math.round(Number(match.totalNet)*100)!==body.netCents)
        fail("Υπάρχει ήδη πιστωτικό με αυτόν τον αριθμό. Έλεγξέ το στο Backoffice.");
      const approved=await tx.$queryRaw`
        SELECT d."id" FROM "PurchaseDocument" d
        WHERE d."id"=${match.id} AND d."companyId"=${companyId} AND d."storeId"=${storeId}
          AND d."supplierId"=${body.supplierId} AND d."documentType"='CREDIT_NOTE' AND d."status"='APPROVED'
          AND d."paymentTransactionId" IS NULL AND COALESCE(d."settlementMode",'')<>'PAID'
          AND d."documentDate"::date=${body.documentDate}::date
          AND ROUND(d."totalGross"*100)=${body.grossCents} AND ROUND(d."totalNet"*100)=${body.netCents}
          AND EXISTS (
            SELECT 1 FROM "MyDataInboundDocument" m
            JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=d."companyId"
            WHERE m."companyId"=d."companyId" AND m."storeId"=d."storeId"
              AND m."rawPayload"->>'mydataDraftDocumentId'=d."id" AND m."invoiceType" IN ('5.1','5.2')
              AND m."issuerVat"=REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')
              AND m."issueDate"=${body.documentDate}::date AND ROUND(m."totalGross"*100)=${body.grossCents}
          )
        FOR UPDATE OF d
      `;
      if(!approved.length)fail("Το υπάρχον πιστωτικό χρειάζεται έλεγχο στο Backoffice πριν από τον συμψηφισμό.");
      existingCreditId=match.id;
    }
    const invoices=await tx.$queryRaw`
      SELECT d."id",d."totalGross" FROM "PurchaseDocument" d
      WHERE d."id"=${body.invoiceId} AND d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."supplierId"=${body.supplierId}
        AND ${turnoverCreditInvoiceEligible()}
      FOR UPDATE OF d
    `;
    if(!invoices.length)fail("Επίλεξε εγκεκριμένο τιμολόγιο με πίστωση του ίδιου καταστήματος και προμηθευτή.");
    const [used]=await tx.$queryRaw`
      SELECT COALESCE((
        SELECT SUM(a."amount") FROM "SupplierPaymentAllocation" a
        JOIN "SupplierPaymentSettlement" ss ON ss."id"=a."settlementId" AND ss."companyId"=a."companyId"
        JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=a."companyId"
        WHERE a."purchaseDocumentId"=${body.invoiceId} AND a."companyId"=${companyId}
          AND ss."status"<>'CANCELLED' AND t."reversedAt" IS NULL
      ),0)+COALESCE((
        SELECT SUM("amount") FROM "SupplierTurnoverCreditAllocation"
        WHERE "purchaseDocumentId"=${body.invoiceId} AND "companyId"=${companyId}
      ),0)+COALESCE((
        SELECT SUM("amount") FROM "SupplierAdjustmentSettlement"
        WHERE "purchaseDocumentId"=${body.invoiceId} AND "companyId"=${companyId}
      ),0) AS "amount"
    `;
    const available=Math.round(Number(invoices[0].totalGross)*100)-Math.round(Number(used.amount)*100);
    if(available<=0)fail("Το τιμολόγιο έχει εξοφληθεί. Επίλεξε άλλο τιμολόγιο.");
    const appliedCents=Math.min(available,body.grossCents),creditDocumentId=existingCreditId||crypto.randomUUID();
    if(!existingCreditId)await tx.$executeRaw`
      INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber",
        "documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId")
      VALUES (${creditDocumentId},${companyId},${storeId},${body.supplierId},'CREDIT_NOTE',${body.documentNumber},${body.documentDate}::date,
        ${body.netCents/100},${(body.grossCents-body.netCents)/100},${body.grossCents/100},'POS_TURNOVER_CREDIT','APPROVED',
        ${req.user.tokenType==="STORE_OPERATOR"?null:req.user.id})
    `;
    await tx.$executeRaw`
      INSERT INTO "SupplierTurnoverCreditAllocation" ("creditDocumentId","purchaseDocumentId","companyId","amount","createdBy","originalPages")
      VALUES (${creditDocumentId},${body.invoiceId},${companyId},${appliedCents/100},${req.user.id},${JSON.stringify(pages)}::jsonb)
    `;
    return {duplicate:false,creditDocumentId,appliedAmount:appliedCents/100,remainingCredit:(body.grossCents-appliedCents)/100};
  });
  res.status(result.duplicate?200:201).json(result);
}));

async function availableSupplierAdvances(companyId,storeId,supplierId){
  const rows=await prisma.$queryRaw`SELECT ss."id",ss."paidAt",t."amount",t."amount"-COALESCE(SUM(a."amount"),0) AS "availableAmount" FROM "SupplierPaymentSettlement" ss JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId" AND t."storeId"=ss."storeId" LEFT JOIN "SupplierPaymentAllocation" a ON a."settlementId"=ss."id" AND a."companyId"=ss."companyId" WHERE ss."companyId"=${companyId} AND ss."storeId"=${storeId} AND ss."supplierId"=${supplierId} AND ss."status"='CONFIRMED' AND t."type"='SUPPLIER_PAYMENT' AND t."supplierId"=ss."supplierId" AND t."reversedAt" IS NULL AND EXISTS (SELECT 1 FROM "StoreOperatorAudit" audit WHERE audit."companyId"=ss."companyId" AND audit."storeId"=ss."storeId" AND audit."details"->>'transactionId'=t."id" AND (audit."eventType"='OTHER_EXPENSE_SUPPLIER_ADVANCE' OR (audit."eventType" IN ('SUPPLIER_SETTLEMENT_NO_DOCUMENT_DECLARED','SUPPLIER_SETTLEMENT_CONFIRMED','SUPPLIER_ADVANCE_DECLARED') AND audit."details"->>'advanceAcknowledged'='true'))) GROUP BY ss."id",t."id" HAVING t."amount">COALESCE(SUM(a."amount"),0) ORDER BY ss."paidAt",ss."id" LIMIT 501`;
  return {advances:rows.slice(0,500).map(r=>({...r,amount:Number(r.amount),availableAmount:Number(r.availableAmount)})),hasMoreAdvances:rows.length>500};
}

async function openMyDataInvoicesForAdvance(tx,{companyId,storeId,ids}){
  const [ready]=await tx.$queryRaw`SELECT to_regclass('"PurchaseOrderPosting"') IS NOT NULL AND to_regclass('"MyDataInboundDocument"') IS NOT NULL AS "ready"`;
  if(ready?.ready!==true)return [];
  return tx.$queryRaw`
    SELECT d."id",d."documentNumber",round(d."totalGross",2) AS "totalGross",d."supplierId" FROM "PurchaseDocument" d
    WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."id"=ANY(${ids}::text[]) AND ${unsettledMyDataInvoice()}
    ORDER BY d."id" FOR UPDATE OF d
  `;
}

router.post("/stores/:storeId/supplier-advances/:settlementId/allocate",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);await ownedStore(req.params.storeId,req.user.companyId);
  res.json(await allocateSupplierAdvance(prisma,{companyId:req.user.companyId,storeId:req.params.storeId,settlementId:req.params.settlementId,user:req.user,openMyDataInvoices:(tx,ids)=>openMyDataInvoicesForAdvance(tx,{companyId:req.user.companyId,storeId:req.params.storeId,ids}),authorize:req.user.staffAccess===true?db=>requireStaffAction(db,req,req.params.storeId,'payments.advance-allocate'):null},req.body));
}));

router.post("/stores/:storeId/supplier-settlements",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),body=supplierSettlementSchema.parse(req.body||{});
  const attachment=parseAttachment(body.attachment),noDocument=body.evidenceMode==="NO_DOCUMENT";
  const allocatedTotal=body.allocations.reduce((sum,row)=>sum+Math.round(row.amount*100),0)/100;
  const total=body.totalAmount??allocatedTotal,advanceAmount=Number((total-allocatedTotal).toFixed(2));
  const proof=attachment?.mimeType==="application/pdf"
    ?await readSupplierProofPdf(Buffer.from(attachment.dataUrl.split(",")[1],"base64")):null;
  const ownerPayment=req.user.staffAccess!==true&&req.user.tokenType!=="STORE_OPERATOR"&&(req.user.role==="OWNER"||isSuperAdminReview(req));
  const ownerProofError=ownerPayment&&attachment?ownerSupplierProofError({mimeType:attachment.mimeType,proof}):null;
  if(ownerProofError)return res.status(400).json({error:ownerProofError});
  const proofError=supplierProofMismatch(proof,{amount:total,method:body.paymentMethod});
  if(proofError)return res.status(400).json({error:proofError});
  const distinct=new Set(body.allocations.map(row=>row.purchaseDocumentId));
  if(distinct.size!==body.allocations.length)return res.status(400).json({error:"Κάθε τιμολόγιο μπορεί να επιλεγεί μία φορά στην ίδια πληρωμή."});
  const paymentSource=body.paymentMethod==="CASH_SHIFT"?"CASH_SHIFT":"EXTERNAL";
  const transactionId=paymentId(req.user.companyId,store.id,body.idempotencyKey);
  const settlementId=crypto.randomUUID(),actorName=req.user.fullName||"Χρήστης",terminalPos=await requestTerminal(req);
  const initialStatus="CONFIRMED";
  const result=await prisma.$transaction(async tx=>{
    if(req.user?.staffAccess===true)await requireStaffAction(tx,req,store.id,'payments.supplier');
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${transactionId},0))::text AS locked`;
    const suppliers=await tx.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
    if(!suppliers[0]){const error=new Error("Δεν βρέθηκε ο προμηθευτής.");error.status=404;throw error}
    const bankAccount=["CORPORATE_CARD","BANK_TRANSFER"].includes(body.paymentMethod)
      ?await virtualBankAccount(tx,{companyId:req.user.companyId,storeId:store.id,userId:req.user.id})
      :null;
    const documentIds=body.allocations.map(row=>row.purchaseDocumentId);
    const documents=await tx.$queryRaw`
      SELECT "id","documentNumber",round("totalGross",2) AS "totalGross" FROM "PurchaseDocument"
      WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "supplierId"=${body.supplierId}
        AND "id"=ANY(${documentIds}::text[]) AND "status" IN ('DRAFT','APPROVED')
        AND COALESCE("settlementMode",'')='CREDIT'
      FOR UPDATE
    `;
    const unmatchedIds=documentIds.filter(id=>!documents.some(row=>row.id===id));
    // Unpaid invoices that arrived only through myDATA (see unsettledMyDataInvoice).
    const myDataOpenReady=unmatchedIds.length>0&&(await tx.$queryRaw`SELECT (to_regclass('"PurchaseOrderPosting"') IS NOT NULL AND to_regclass('"MyDataInboundDocument"') IS NOT NULL AND to_regclass('"SupplierPaymentAllocation"') IS NOT NULL
      AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='PurchaseDocument' AND column_name='documentType')) AS "ready"`)[0]?.ready===true;
    if(myDataOpenReady)documents.push(...await tx.$queryRaw`
      SELECT d."id",d."documentNumber",round(d."totalGross",2) AS "totalGross" FROM "PurchaseDocument" d
      WHERE d."companyId"=${req.user.companyId} AND d."storeId"=${store.id} AND d."supplierId"=${body.supplierId}
        AND d."id"=ANY(${unmatchedIds}::text[]) AND ${unsettledMyDataInvoice()}
      FOR UPDATE OF d
    `);
    if(documents.length!==documentIds.length){const error=new Error("Επιλέχθηκε τιμολόγιο που δεν είναι πλέον ανοιχτή οφειλή του προμηθευτή.");error.status=409;throw error}
    await assertPurchasesNotCancelled(tx,req.user.companyId,documentIds);
    const invoiceProofError=supplierProofMismatch(proof,{amount:total,method:body.paymentMethod,documentNumbers:documents.map(document=>document.documentNumber).filter(Boolean)});
    if(invoiceProofError){const error=new Error(invoiceProofError);error.status=400;throw error}
    for(const allocation of body.allocations){
      const document=documents.find(row=>row.id===allocation.purchaseDocumentId);
      const allocated=await tx.$queryRaw`
        SELECT COALESCE(SUM(a."amount"),0) AS "amount"
        FROM "SupplierPaymentAllocation" a
        JOIN "SupplierPaymentSettlement" ss ON ss."id"=a."settlementId" AND ss."companyId"=a."companyId"
        JOIN "StoreTransaction" st ON st."id"=ss."transactionId" AND st."companyId"=ss."companyId"
        WHERE a."companyId"=${req.user.companyId} AND a."purchaseDocumentId"=${allocation.purchaseDocumentId}
          AND ss."status"<>'CANCELLED' AND st."reversedAt" IS NULL
      `;
      const credited=await tx.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS amount FROM "SupplierTurnoverCreditAllocation" WHERE "companyId"=${req.user.companyId} AND "purchaseDocumentId"=${document.id}`;
      const adjusted=await tx.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS amount FROM "SupplierAdjustmentSettlement" WHERE "companyId"=${req.user.companyId} AND "purchaseDocumentId"=${document.id}`;
      const remaining=Number(document.totalGross||0)-Number(allocated[0]?.amount||0)-Number(credited[0].amount)-Number(adjusted[0]?.amount||0);
      if(Number(allocation.amount)>remaining+.005){const error=new Error(`Το τιμολόγιο ${document.documentNumber||document.id} έχει διαθέσιμο υπόλοιπο ${remaining.toFixed(2)} €.`);error.status=409;throw error}
    }
    let sessionId=null;
    if(paymentSource==="CASH_SHIFT"){
      const shifts=await tx.$queryRaw`
        SELECT "id" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId}
          AND "terminalPos"=${terminalPos} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1 FOR KEY SHARE
      `;
      if(!shifts[0]){const error=new Error("Η ενεργή βάρδια έχει κλείσει. Η πληρωμή δεν αποθηκεύτηκε.");error.status=409;throw error}
      sessionId=shifts[0].id;
    }
    const existing=await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "id"=${transactionId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if(existing[0]){const error=new Error("Η ίδια πληρωμή έχει ήδη καταχωρηθεί.");error.status=409;throw error}
    if(!body.allocations.length&&!body.duplicateAcknowledged)await assertAdvanceNotDuplicate(tx,{companyId:req.user.companyId,storeId:store.id,supplierId:body.supplierId,amount:total,paidAt:body.paidAt});
    const declaration=noDocument?supplierSettlementResponsibility(body,suppliers[0].name,total):null;
    const originalDescription=`Ετεροχρονισμένη πληρωμή ${suppliers[0].name} · ${body.allocations.length} τιμολόγιο${body.allocations.length===1?"":"α"}${advanceAmount>0?` · Έναντι ${advanceAmount.toFixed(2)} €`:""}`;
    const description=declaration?`ΧΩΡΙΣ ΑΠΟΔΕΙΚΤΙΚΟ — ${declaration} ${originalDescription}`:originalDescription;
    const settlementNote=declaration?`ΧΩΡΙΣ ΑΠΟΔΕΙΚΤΙΚΟ — ${declaration}${body.note?` Σημείωση: ${body.note}`:""}`:body.note||null;
    const transaction=await tx.$queryRaw`
      INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","supplierId","supplierName","subtractFromShift","paymentMethod","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum","occurredAt")
      VALUES (${transactionId},${req.user.companyId},${store.id},${sessionId},'SUPPLIER_PAYMENT',${total},${description},${body.supplierId},${suppliers[0].name},${paymentSource==="CASH_SHIFT"},${body.paymentMethod},${req.user.id},${actorName},${attachment?.dataUrl||null},${attachment?.mimeType||null},${attachment?.filename||null},${attachment?.checksum||null},${body.paidAt}) RETURNING *
    `;
    await tx.$executeRaw`
      INSERT INTO "SupplierPaymentSettlement" ("id","companyId","storeId","transactionId","supplierId","status","paymentMethod","paidAt","note","createdBy","createdByName")
      VALUES (${settlementId},${req.user.companyId},${store.id},${transactionId},${body.supplierId},${initialStatus},${body.paymentMethod},${body.paidAt},${settlementNote},${req.user.id},${actorName})
    `;
    for(const allocation of body.allocations)await tx.$executeRaw`
      INSERT INTO "SupplierPaymentAllocation" ("id","companyId","settlementId","purchaseDocumentId","amount")
      VALUES (${crypto.randomUUID()},${req.user.companyId},${settlementId},${allocation.purchaseDocumentId},${allocation.amount})
    `;
    if(bankAccount)await tx.$executeRaw`
      INSERT INTO "BankLedgerEntry" ("id","companyId","storeId","bankAccountId","type","amount","status","sourceTransactionId","attachmentData","attachmentMimeType","attachmentFilename","occurredAt","createdBy","createdByName")
      VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${bankAccount.id},${body.paymentMethod},${-total},${initialStatus},${transactionId},${attachment?.dataUrl||null},${attachment?.mimeType||null},${attachment?.filename||null},${body.paidAt},${req.user.id},${actorName})
    `;
    if(ownerPayment||noDocument||advanceAmount>0){
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await tx.$executeRaw`
        INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${req.user.operatorId||req.user.id},${req.user.id},${noDocument?"SUPPLIER_SETTLEMENT_NO_DOCUMENT_DECLARED":ownerPayment?"SUPPLIER_SETTLEMENT_CONFIRMED":"SUPPLIER_ADVANCE_DECLARED"},${JSON.stringify({settlementId,transactionId,supplierId:body.supplierId,supplierName:suppliers[0].name,amount:total,allocatedTotal,advanceAmount,advanceAcknowledged:body.advanceAcknowledged,allocations:body.allocations.map(row=>({...row,documentNumber:documents.find(document=>document.id===row.purchaseDocumentId)?.documentNumber||null})),status:initialStatus,evidenceMode:body.evidenceMode,responsibilityDeclaration:declaration,actorName,acceptedAt:noDocument?new Date().toISOString():null,paymentMethod:body.paymentMethod,note:noDocument?"Καταχωρισμένη πληρωμή χωρίς αποδεικτικό.":ownerPayment?"Αυτόματη επιβεβαίωση πληρωμής ιδιοκτήτη.":"Καταχωρισμένη πληρωμή έναντι."})}::jsonb)
      `;
    }
    return {transaction:normalize(transaction[0]),supplier:suppliers[0],settlementId,bankAccount};
  });
  res.status(201).json({...result,paymentSource,status:initialStatus,total,allocatedTotal,advanceAmount,evidenceMode:body.evidenceMode});
}));

function isSuperAdminReview(req){
  return req.user?.role==="SUPER_ADMIN"||req.user?.platformRole==="SUPER_ADMIN"||req.user?.isSuperAdmin===true;
}
function reviewScopeCompanyId(req){
  if(req.user?.staffAccess===true)return req.user.companyId;
  return isSuperAdminReview(req)?null:req.user?.companyId||null;
}
function requireSuperAdminSettlementReview(req,res,next){
  if(delegatedApprovalsRead(req))return next();
  const owner=req.user?.tokenType!=="STORE_OPERATOR"&&req.user?.role==="OWNER";
  if(!isSuperAdminReview(req)&&!owner)return res.status(403).json({error:"Η επιβεβαίωση πληρωμών είναι διαθέσιμη μόνο στον ιδιοκτήτη της εταιρείας ή στον Super Admin."});
  next();
}
function bankReviewFilters(req){
  const scopeCompanyId=reviewScopeCompanyId(req);
  const query=z.object({companyId:z.string().trim().max(180).optional().default(""),storeId:z.string().trim().max(180).optional().default("")}).parse(req.query||{});
  return {companyId:scopeCompanyId||query.companyId||null,storeId:query.storeId||null};
}

router.get("/stores/:storeId/bank-ledger",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  await prisma.$transaction(tx=>syncVirtualBankInflows(tx,{companyId:req.user.companyId,storeId:store.id,userId:req.user.id}));
  const accounts=await prisma.$queryRaw`
    SELECT a."id",a."name",a."bankName",a."ibanMasked",
      COALESCE(SUM(CASE WHEN e."status"<>'CANCELLED' THEN e."amount" ELSE 0 END),0) AS "availableBalance",
      COALESCE(SUM(CASE WHEN e."status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY') THEN e."amount" ELSE 0 END),0) AS "pendingAmount"
    FROM "BankAccount" a LEFT JOIN "BankLedgerEntry" e ON e."bankAccountId"=a."id" AND e."companyId"=a."companyId"
    WHERE a."companyId"=${req.user.companyId} AND a."storeId"=${store.id} AND a."name"='Ταμείο Τράπεζας' AND a."active"=true
    GROUP BY a."id" ORDER BY a."name"`;
  const entries=await prisma.$queryRaw`SELECT e."id",e."bankAccountId",e."type",e."amount",e."status",e."occurredAt",e."attachmentFilename",e."createdByName",a."name" AS "accountName",a."bankName" FROM "BankLedgerEntry" e JOIN "BankAccount" a ON a."id"=e."bankAccountId" WHERE e."companyId"=${req.user.companyId} AND e."storeId"=${store.id} ORDER BY e."occurredAt" DESC LIMIT 100`;
  res.json({accounts:accounts.map(row=>{const availableBalance=Number(row.availableBalance||0),pendingAmount=Number(row.pendingAmount||0);return {...row,availableBalance,pendingAmount,projectedBalance:availableBalance}}),entries:entries.map(row=>({...row,amount:Number(row.amount||0)}))});
}));

router.get("/stores/:storeId/bank-deposits/pending-proof",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const rows=await prisma.$queryRaw`SELECT e."id",e."amount",e."occurredAt",e."createdByName",a."name" AS "accountName",a."bankName" FROM "BankLedgerEntry" e JOIN "BankAccount" a ON a."id"=e."bankAccountId" WHERE e."companyId"=${req.user.companyId} AND e."storeId"=${store.id} AND e."status"='PENDING_PROOF' ORDER BY e."occurredAt" ASC`;
  res.json({items:rows.map(row=>({...row,amount:Number(row.amount||0)}))});
}));

router.post("/bank-ledger/:entryId/attachment",route(async(req,res)=>{
  const body=z.object({attachment:z.object({dataUrl:z.string().max(1800000),filename:z.string().trim().min(1).max(180)}),proofAmount:z.coerce.number().positive().max(999999999).optional()}).parse(req.body||{});
  const attachment=parseAttachment(body.attachment);
  const parsedAmount=attachment.mimeType==="application/pdf"
    ?await readBankDepositProofPdf(Buffer.from(attachment.dataUrl.split(",")[1],"base64")):null;
  const result=await prisma.$transaction(async tx=>{
    const found=await tx.$queryRaw`SELECT "id","storeId","companyId" FROM "BankLedgerEntry" WHERE "id"=${req.params.entryId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if(!found[0])return [];
    assertStoreAccess(req,found[0].storeId);
    // Older entries may have been created as PENDING_REVIEW without a file.  They
    // are still awaiting their first proof and must be uploadable exactly once.
    const pending=await tx.$queryRaw`SELECT "id","companyId","storeId","amount","sourceTransactionId" FROM "BankLedgerEntry" WHERE "id"=${found[0].id} AND "status" IN ('PENDING_PROOF','PENDING_REVIEW') AND "attachmentData" IS NULL FOR UPDATE`;
    if(!pending[0])return [];
    const {expectedAmount,proofAmount,difference,declaredDifference,status,note}=bankDepositProofReview({amount:pending[0].amount,parsedAmount,declaredAmount:body.proofAmount??null});
    const reviewedBy=status==='PENDING_REVIEW'?null:req.user.id;
    const updated=await tx.$queryRaw`UPDATE "BankLedgerEntry" SET "attachmentData"=${attachment.dataUrl},"attachmentMimeType"=${attachment.mimeType},"attachmentFilename"=${attachment.filename},"proofAmount"=${proofAmount},"status"=${status},"reviewedBy"=${reviewedBy},"reviewedAt"=${status==='PENDING_REVIEW'?null:new Date()},"reviewNote"=${note} WHERE "id"=${pending[0].id} RETURNING "id","status","companyId","storeId","amount","proofAmount"`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    const auditDetails={bankLedgerEntryId:updated[0].id,transactionId:pending[0].sourceTransactionId,expectedAmount,proofAmount,declaredAmount:body.proofAmount??null,difference,declaredDifference,attachmentFilename:attachment.filename,proofSource:parsedAmount==null?'DECLARED_OR_UNREADABLE':'PDF_TEXT'};
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${updated[0].companyId},${updated[0].storeId},${req.user.operatorId||req.user.id},${req.user.id},'BANK_DEPOSIT_PROOF_UPLOADED',${JSON.stringify(auditDetails)}::jsonb)`;
    if(status!=='PENDING_REVIEW')await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${updated[0].companyId},${updated[0].storeId},${req.user.operatorId||req.user.id},${req.user.id},${status==='CONFIRMED'?'BANK_DEPOSIT_AUTO_MATCHED':'BANK_DEPOSIT_PROOF_DISCREPANCY'},${JSON.stringify(auditDetails)}::jsonb)`;
    return {...updated[0],difference};
  });
  if(!result?.id)return res.status(409).json({error:"Η απόδειξη έχει ήδη ανέβει ή η κίνηση δεν είναι πλέον σε αναμονή."});
  res.json({ok:true,status:result.status,automaticMatch:result.status==="CONFIRMED",proofAmount:Number(result.proofAmount||0),difference:Number(result.difference||0)});
}));

router.get("/bank-ledger/summary",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const {companyId,storeId}=bankReviewFilters(req);
  const stores=await prisma.$queryRaw`SELECT "id","companyId" FROM "Store" WHERE "active"=true AND (${companyId}::text IS NULL OR "companyId"=${companyId}) AND (${storeId}::text IS NULL OR "id"=${storeId})`;
  for(const store of stores)await prisma.$transaction(tx=>syncVirtualBankInflows(tx,{companyId:store.companyId,storeId:store.id,userId:req.user.id}));
  const rows=await prisma.$queryRaw`
    SELECT c."name" AS "companyName",s."name" AS "storeName",a."id" AS "bankAccountId",a."bankName",a."name" AS "accountName",
      COALESCE(SUM(CASE WHEN e."status"<>'CANCELLED' THEN e."amount" ELSE 0 END),0) AS "availableBalance",
      COALESCE(SUM(CASE WHEN e."status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY') THEN e."amount" ELSE 0 END),0) AS "pendingAmount"
    FROM "BankAccount" a JOIN "Company" c ON c."id"=a."companyId" JOIN "Store" s ON s."id"=a."storeId"
    LEFT JOIN "BankLedgerEntry" e ON e."bankAccountId"=a."id" AND e."companyId"=a."companyId"
    WHERE a."active"=true AND a."name"='Ταμείο Τράπεζας' AND (${companyId}::text IS NULL OR a."companyId"=${companyId}) AND (${storeId}::text IS NULL OR a."storeId"=${storeId}) GROUP BY c."name",s."name",a."id" ORDER BY c."name",s."name"`;
  const totals=rows.reduce((sum,row)=>({availableBalance:sum.availableBalance+Number(row.availableBalance||0),pendingAmount:sum.pendingAmount+Number(row.pendingAmount||0)}),{availableBalance:0,pendingAmount:0});
  totals.availableBalance=Number(totals.availableBalance.toFixed(2));totals.pendingAmount=Number(totals.pendingAmount.toFixed(2));totals.projectedBalance=totals.availableBalance;
  res.json({items:rows.map(row=>{const availableBalance=Number(row.availableBalance||0),pendingAmount=Number(row.pendingAmount||0);return {...row,availableBalance,pendingAmount,projectedBalance:availableBalance}}),totals});
}));

router.get("/bank-ledger/review",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const {companyId,storeId}=bankReviewFilters(req);
  const rows=await prisma.$queryRaw`SELECT e."id",e."companyId",e."storeId",e."bankAccountId",e."sourceTransactionId",e."type",e."amount",e."proofAmount",e."status",e."occurredAt",e."attachmentFilename",e."createdByName",a."name" AS "accountName",a."bankName",s."name" AS "storeName",c."name" AS "companyName" FROM "BankLedgerEntry" e JOIN "BankAccount" a ON a."id"=e."bankAccountId" AND (${!delegatedApprovalsRead(req)} OR a."companyId"=e."companyId" AND a."storeId"=e."storeId") JOIN "Store" s ON s."id"=e."storeId" AND (${!delegatedApprovalsRead(req)} OR s."companyId"=e."companyId") JOIN "Company" c ON c."id"=e."companyId" WHERE e."status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY') AND (${companyId}::text IS NULL OR e."companyId"=${companyId}) AND (${storeId}::text IS NULL OR e."storeId"=${storeId}) AND NOT EXISTS (SELECT 1 FROM "SupplierPaymentSettlement" ss WHERE ss."companyId"=e."companyId" AND ss."transactionId"=e."sourceTransactionId") AND NOT EXISTS (SELECT 1 FROM "OtherExpenseReview" er WHERE er."companyId"=e."companyId" AND er."transactionId"=e."sourceTransactionId") ORDER BY e."createdAt" ASC LIMIT 500`;
  const items=rows.map(row=>({...row,amount:Number(row.amount||0)}));
  if(delegatedApprovalsRead(req))return sendApprovalsRead(req,res,items);
  res.json({items});
}));

router.post("/bank-ledger/:entryId/review",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const body=z.object({note:z.string().trim().max(500).optional().default("")}).parse(req.body||{});
  const status="CONFIRMED";
  const rows=await prisma.$transaction(async tx=>{
    if(status==="CONFIRMED"){
      const missingProof=await tx.$queryRaw`SELECT "id" FROM "BankLedgerEntry" WHERE "id"=${req.params.entryId} AND (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) AND "status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY') AND "attachmentData" IS NULL LIMIT 1`;
      if(missingProof[0]){const error=new Error("Ανέβασε πρώτα την απόδειξη κατάθεσης πριν από την επιβεβαίωση.");error.status=409;throw error}
    }
    const updated=await tx.$queryRaw`UPDATE "BankLedgerEntry" SET "status"=${status},"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.note} WHERE "id"=${req.params.entryId} AND (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) AND "status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY') RETURNING *`;
    if(updated[0])await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    if(updated[0])await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${updated[0].companyId},${updated[0].storeId},${req.user.id},${`BANK_LEDGER_${status}`},${JSON.stringify({bankLedgerEntryId:updated[0].id,transactionId:updated[0].sourceTransactionId,expectedAmount:Number(updated[0].amount||0),proofAmount:updated[0].proofAmount==null?null:Number(updated[0].proofAmount),difference:updated[0].proofAmount==null?0:Number((Number(updated[0].proofAmount)-Number(updated[0].amount||0)).toFixed(2)),status:status,note:body.note||"Επιβεβαιώθηκε χωρίς παρατήρηση."})}::jsonb)`;
    return updated;
  });
  if(!rows[0])return res.status(409).json({error:"Η τραπεζική κίνηση έχει ήδη ελεγχθεί ή δεν βρέθηκε."});
  res.json({ok:true,status:rows[0].status});
}));

router.get("/supplier-settlements/review",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const filters=z.object({
    companyId:z.string().trim().max(180).optional().default(""),
    storeId:z.string().trim().max(180).optional().default(""),
    view:z.enum(["review","history"]).default("review"),
    from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
  }).parse(req.query||{});
  if(filters.from&&filters.to&&filters.from>filters.to)return res.status(400).json({error:"Η ημερομηνία «Από» δεν μπορεί να είναι μετά την «Έως»."});
  const rows=await prisma.$queryRaw`
    SELECT ss."id",ss."storeId",ss."status",ss."paymentMethod",ss."paidAt",ss."note",ss."createdAt",ss."createdByName",
           t."id" AS "transactionId",t."amount",EXISTS (SELECT 1 FROM "StoreOperatorAudit" audit WHERE audit."companyId"=ss."companyId" AND audit."storeId"=ss."storeId" AND audit."details"->>'transactionId'=t."id" AND (audit."eventType"='OTHER_EXPENSE_SUPPLIER_ADVANCE' OR (audit."eventType" IN ('SUPPLIER_SETTLEMENT_NO_DOCUMENT_DECLARED','SUPPLIER_SETTLEMENT_CONFIRMED','SUPPLIER_ADVANCE_DECLARED') AND audit."details"->>'advanceAcknowledged'='true'))) AS "advanceDeclared",t."attachmentFilename",(t."attachmentData" IS NOT NULL) AS "hasAttachment",t."occurredAt",s."name" AS "supplierName",st."name" AS "storeName",c."name" AS "companyName",owner."fullName" AS "ownerName",
           COALESCE(json_agg(json_build_object('purchaseDocumentId',a."purchaseDocumentId",'amount',a."amount",'documentNumber',p."documentNumber") ORDER BY p."documentDate") FILTER (WHERE a."id" IS NOT NULL),'[]'::json) AS allocations
    FROM "SupplierPaymentSettlement" ss
    JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId" AND (${!delegatedApprovalsRead(req)} OR t."storeId"=ss."storeId")
    JOIN "Supplier" s ON s."id"=ss."supplierId" AND s."companyId"=ss."companyId"
    JOIN "Store" st ON st."id"=ss."storeId" AND st."companyId"=ss."companyId"
    JOIN "Company" c ON c."id"=ss."companyId"
    LEFT JOIN LATERAL (SELECT u."fullName" FROM "User" u WHERE u."companyId"=c."id" AND u."role"='OWNER' ORDER BY u."createdAt" ASC LIMIT 1) owner ON TRUE
    LEFT JOIN "SupplierPaymentAllocation" a ON a."settlementId"=ss."id" AND a."companyId"=ss."companyId" AND (${!delegatedApprovalsRead(req)} OR EXISTS(SELECT 1 FROM "PurchaseDocument" scoped WHERE scoped."id"=a."purchaseDocumentId" AND scoped."companyId"=ss."companyId" AND scoped."storeId"=ss."storeId"))
    LEFT JOIN "PurchaseDocument" p ON p."id"=a."purchaseDocumentId" AND p."companyId"=ss."companyId" AND (${!delegatedApprovalsRead(req)} OR p."storeId"=ss."storeId")
    WHERE ((${filters.view}='history' AND ss."status"<>'CANCELLED' AND t."reversedAt" IS NULL AND t."storeId"=ss."storeId")
      OR (${filters.view}='review' AND ss."status" IN ('PENDING_REVIEW','DISCREPANCY')
        AND ((ss."paymentMethod"='BANK_TRANSFER' AND t."attachmentData" IS NULL) OR ABS(t."amount"-COALESCE((SELECT SUM(aa."amount") FROM "SupplierPaymentAllocation" aa WHERE aa."settlementId"=ss."id"),0))>1.005)))
      AND (${scopeCompanyId}::text IS NULL OR ss."companyId"=${scopeCompanyId})
      AND (${filters.companyId}='' OR ss."companyId"=${filters.companyId})
      AND (${filters.storeId}='' OR ss."storeId"=${filters.storeId})
      AND (${filters.from||null}::date IS NULL OR ss."paidAt">=(${filters.from||null}::date::timestamp AT TIME ZONE 'Europe/Athens'))
      AND (${filters.to||null}::date IS NULL OR ss."paidAt"<((${filters.to||null}::date+INTERVAL '1 day') AT TIME ZONE 'Europe/Athens'))
    GROUP BY ss."id",t."id",s."name",st."name",c."name",owner."fullName" ORDER BY CASE WHEN ${filters.view}='history' THEN ss."paidAt" END DESC, ss."createdAt" ASC LIMIT 500
  `;

  const directRows=filters.view==="history"?await prisma.$queryRaw`
    SELECT t."id",t."id" AS "transactionId",t."storeId",t."amount",t."paymentMethod",
      t."invoiceDocumentNumber",
      (to_jsonb(t)->>'returnablePackagingOffset')::numeric AS "returnablePackagingOffset",
      t."occurredAt" AS "paidAt",t."occurredAt" AS "createdAt",t."actorName" AS "createdByName",
      t."description" AS "note",t."attachmentFilename",t."attachmentData" IS NOT NULL AS "hasAttachment",
      COALESCE(NULLIF(t."supplierName",''),s."name",'Προμηθευτής') AS "supplierName",
      st."name" AS "storeName",c."name" AS "companyName",'DIRECT' AS "status"
    FROM "StoreTransaction" t
    JOIN "Store" st ON st."id"=t."storeId" AND st."companyId"=t."companyId"
    JOIN "Company" c ON c."id"=t."companyId"
    LEFT JOIN "Supplier" s ON s."id"=t."supplierId" AND s."companyId"=t."companyId"
    WHERE t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "SupplierPaymentSettlement" ss WHERE ss."transactionId"=t."id" AND ss."companyId"=t."companyId" AND ss."storeId"=t."storeId")
      AND (${scopeCompanyId}::text IS NULL OR t."companyId"=${scopeCompanyId})
      AND (${filters.companyId}='' OR t."companyId"=${filters.companyId})
      AND (${filters.storeId}='' OR t."storeId"=${filters.storeId})
      AND (${filters.from||null}::date IS NULL OR t."occurredAt">=(${filters.from||null}::date::timestamp AT TIME ZONE 'Europe/Athens'))
      AND (${filters.to||null}::date IS NULL OR t."occurredAt"<((${filters.to||null}::date+INTERVAL '1 day') AT TIME ZONE 'Europe/Athens'))
    ORDER BY t."occurredAt" DESC,t."id" LIMIT 500
  `:[];
  const companies=delegatedApprovalsRead(req)?[]:await prisma.$queryRaw`
    SELECT c."id",c."name",owner."fullName" AS "ownerName"
    FROM "Company" c
    LEFT JOIN LATERAL (SELECT u."fullName" FROM "User" u WHERE u."companyId"=c."id" AND u."role"='OWNER' ORDER BY u."createdAt" ASC LIMIT 1) owner ON TRUE
    WHERE (${scopeCompanyId}::text IS NULL OR c."id"=${scopeCompanyId})
    ORDER BY c."name"
  `;
  const stores=delegatedApprovalsRead(req)?[]:await prisma.$queryRaw`SELECT "id","companyId","name" FROM "Store" WHERE (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) ORDER BY "name"`;
  const historyRows=filters.view==="history"?[...rows,...directRows].sort((a,b)=>new Date(b.paidAt)-new Date(a.paidAt)).slice(0,500):rows;
  const items=historyRows.map(row=>{
    const amount=Number(row.amount||0),allocations=Array.isArray(row.allocations)?row.allocations:[];
    if(row.status==="DIRECT"&&Number(row.returnablePackagingOffset)>0){
      const returnablePackagingOffset=Number(row.returnablePackagingOffset);
      const invoiceGrossAmount=(Math.round(amount*100)+Math.round(returnablePackagingOffset*100))/100;
      return {...row,amount,returnablePackagingOffset,invoiceGrossAmount};
    }
    const allocationTotal=Number(allocations.reduce((sum,item)=>sum+Number(item.amount||0),0).toFixed(2));
    const checks=[];
    if(!row.hasAttachment)checks.push("Δεν υπάρχει αποδεικτικό πληρωμής.");
    else checks.push("Το περιεχόμενο του αποδεικτικού δεν έχει διαβαστεί: ελέγξτε ποσό, τρόπο πληρωμής και τιμολόγια πριν από επιβεβαίωση.");
    const advanceAmount=Number((amount-allocationTotal).toFixed(2));
    if(advanceAmount<0||(advanceAmount>0&&!row.advanceDeclared))checks.push(`Το άθροισμα τιμολογίων (${allocationTotal.toFixed(2)} €) διαφέρει από την πληρωμή (${amount.toFixed(2)} €).`);
    return {...row,amount,advanceAmount:row.advanceDeclared?Math.max(0,advanceAmount):0,automaticCheck:{matched:checks.length===0,allocationTotal,advanceAmount:row.advanceDeclared?Math.max(0,advanceAmount):0,checks}};
  });
  if(delegatedApprovalsRead(req))return sendApprovalsRead(req,res,items);
  res.json({items,companies,stores});
}));

router.get("/supplier-settlements/:settlementId/attachment",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const rows=await prisma.$queryRaw`
    SELECT t."attachmentData",t."attachmentMimeType",t."attachmentFilename"
    FROM "SupplierPaymentSettlement" ss
    JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId"
    WHERE ss."id"=${req.params.settlementId}
      AND (${scopeCompanyId}::text IS NULL OR ss."companyId"=${scopeCompanyId})
      AND ss."status" IN ('PENDING_REVIEW','DISCREPANCY')
    LIMIT 1
  `;
  if(!rows[0]?.attachmentData)return res.status(404).json({error:"Δεν βρέθηκε αποδεικτικό εκκρεμούς πληρωμής."});
  res.json({dataUrl:rows[0].attachmentData,mimeType:rows[0].attachmentMimeType,filename:rows[0].attachmentFilename});
}));

// Manual allocation of an existing cash payment: no new ledger transaction.
function manualAllocationActor(req){
  const user=req.user;
  if(!user?.id||user.staffAccess===true||user.tokenType==='STORE_OPERATOR'||!['OWNER','SUPER_ADMIN'].includes(user.role)){
    throw Object.assign(new Error('FORBIDDEN'),{status:403});
  }
  if(user.supportContext){
    return {...user,role:'OWNER',storeId:user.supportContext.storeId||user.storeId};
  }
  return isSuperAdminReview(req)?{...user,role:'SUPER_ADMIN'}:user;
}

router.get('/supplier-settlements/:settlementId/manual-allocation/context',requireSuperAdminSettlementReview,route(async(req,res)=>{
  const user=manualAllocationActor(req);
  const [payment]=await prisma.$queryRaw`SELECT ss."id",ss."companyId",ss."storeId",ss."supplierId",t."amount", (t."attachmentData" IS NOT NULL) AS "hasBankProof", ss."paymentMethod" FROM "SupplierPaymentSettlement" ss JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId" AND t."storeId"=ss."storeId" WHERE ss."id"=${req.params.settlementId} AND (${user.role==='SUPER_ADMIN'} OR ss."companyId"=${user.companyId||''}) AND (${user.storeId||null}::text IS NULL OR ss."storeId"=${user.storeId||null}) AND ss."status" IN ('PENDING_REVIEW','DISCREPANCY') AND t."paymentMethod"=ss."paymentMethod" AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL`;
  if(!payment)return res.status(409).json({error:'PAYMENT_NOT_ELIGIBLE'});
  const existingAllocations=await prisma.$queryRaw`SELECT a."purchaseDocumentId",a."amount",d."documentNumber" FROM "SupplierPaymentAllocation" a LEFT JOIN "PurchaseDocument" d ON d."id"=a."purchaseDocumentId" AND d."companyId"=a."companyId" AND d."storeId"=${payment.storeId} WHERE a."settlementId"=${payment.id} AND a."companyId"=${payment.companyId} ORDER BY a."id"`;
  const suppliers=await prisma.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "companyId"=${payment.companyId} AND "active"=true ORDER BY "name"`;
  const supplierId=String(req.query.supplierId||payment.supplierId);
  if(existingAllocations.length&&supplierId!==payment.supplierId)return res.status(409).json({error:'SUPPLIER_CHANGE_WITH_EXISTING_ALLOCATIONS'});
  if(!suppliers.some(s=>s.id===supplierId))return res.status(400).json({error:'INVALID_SUPPLIER'});
  const documents=await listManualAllocationDocuments(prisma,payment.companyId,payment.storeId,supplierId);
  res.json({payment:{...payment,amount:Number(payment.amount)},existingAllocations:existingAllocations.map(a=>({...a,amount:Number(a.amount)})),suppliers,documents});
}));

const manualAllocationInput=z.object({
  companyId:z.string().min(1).max(180),storeId:z.string().min(1).max(180),
  targetSupplierId:z.string().min(1).max(180),
  allocations:z.array(z.object({purchaseDocumentId:z.string().min(1).max(180),amount:z.number().positive().max(999999999)}).strict()).min(1).max(80),
  confirmSupplierChange:z.boolean().default(false),
  reason:z.string().trim().min(5).max(500),
  expectedVersion:z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();
for(const action of ['preview','apply']){
  router.post('/supplier-settlements/:settlementId/manual-allocation/'+action,requireSuperAdminSettlementReview,route(async(req,res)=>{
    const body=manualAllocationInput.parse(req.body||{});
    if(action==='apply'&&!body.expectedVersion)return res.status(400).json({error:'PREVIEW_REQUIRED'});
    const result=await manualPaymentAllocation(prisma,manualAllocationActor(req),{...body,settlementId:req.params.settlementId},{preview:action==='preview'});
    res.json({ok:true,...result});
  }));
}

router.post("/supplier-settlements/:settlementId/review",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const body=z.object({status:z.enum(["CONFIRMED","DISCREPANCY"]).optional().default("CONFIRMED"),note:z.string().trim().max(500).optional().default("")}).parse(req.body||{});
  const status=body.status;
  const rows=await prisma.$transaction(async tx=>{
    const updated=await tx.$queryRaw`
      UPDATE "SupplierPaymentSettlement" SET "status"=${status},"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.note}
      WHERE "id"=${req.params.settlementId} AND (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) AND "status" IN ('PENDING_REVIEW','DISCREPANCY')
        AND (${status}<>'CONFIRMED' OR "paymentMethod"<>'BANK_TRANSFER' OR EXISTS (
          SELECT 1 FROM "StoreTransaction" t WHERE t."id"="SupplierPaymentSettlement"."transactionId"
            AND t."companyId"="SupplierPaymentSettlement"."companyId" AND t."attachmentData" IS NOT NULL
        )) RETURNING *
    `;
    if(!updated[0])return updated;
    await tx.$executeRaw`
      UPDATE "BankLedgerEntry" SET "status"=${status},"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.note}
      WHERE "companyId"=${updated[0].companyId} AND "sourceTransactionId"=${updated[0].transactionId}
        AND "status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY')
    `;
    const transaction=await tx.$queryRaw`SELECT "amount","supplierName" FROM "StoreTransaction" WHERE "id"=${updated[0].transactionId} AND "companyId"=${updated[0].companyId} LIMIT 1`;
    const allocations=await tx.$queryRaw`SELECT a."purchaseDocumentId",a."amount",p."documentNumber" FROM "SupplierPaymentAllocation" a JOIN "PurchaseDocument" p ON p."id"=a."purchaseDocumentId" AND p."companyId"=a."companyId" WHERE a."settlementId"=${updated[0].id} AND a."companyId"=${updated[0].companyId} ORDER BY p."documentDate",p."id"`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await tx.$executeRaw`
      INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${updated[0].companyId},${updated[0].storeId},${req.user.operatorId||req.user.id},${req.user.id},${`SUPPLIER_SETTLEMENT_${status}`},${JSON.stringify({settlementId:updated[0].id,transactionId:updated[0].transactionId,supplierId:updated[0].supplierId,supplierName:transaction[0]?.supplierName||null,amount:Number(transaction[0]?.amount||0),allocations:allocations.map(row=>({purchaseDocumentId:row.purchaseDocumentId,documentNumber:row.documentNumber||null,amount:Number(row.amount||0)})),status:status,note:body.note||"Επιβεβαιώθηκε χωρίς παρατήρηση."})}::jsonb)
    `;
    return updated;
  });
  if(!rows[0])return res.status(409).json({error:"Η πληρωμή έχει ήδη ελεγχθεί ή δεν βρέθηκε."});
  res.json({ok:true,status:rows[0].status});
}));

router.post("/supplier-settlements/:settlementId/cancel",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const body=z.object({reason:z.string().trim().min(3).max(500)}).parse(req.body||{});
  const cancelled=await prisma.$transaction(async tx=>{
    const rows=await tx.$queryRaw`
      SELECT ss."id",ss."companyId",ss."storeId",ss."transactionId",ss."supplierId",
             t."amount",t."sessionId",t."paymentMethod",t."supplierName"
      FROM "SupplierPaymentSettlement" ss
      JOIN "StoreTransaction" t ON t."id"=ss."transactionId" AND t."companyId"=ss."companyId"
      WHERE ss."id"=${req.params.settlementId} AND (${scopeCompanyId}::text IS NULL OR ss."companyId"=${scopeCompanyId})
        AND ss."status" IN ('PENDING_REVIEW','DISCREPANCY') AND t."reversedAt" IS NULL
      FOR UPDATE OF ss,t
    `;
    const settlement=rows[0];
    if(!settlement)return null;
    if(settlement.sessionId){
      const open=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "id"=${settlement.sessionId} AND "companyId"=${settlement.companyId} AND "storeId"=${settlement.storeId} AND "status"='OPEN' FOR UPDATE`;
      if(!open[0]){const error=new Error("Η βάρδια έχει κλείσει. Δεν επιτρέπεται ακύρωση της πληρωμής.");error.status=409;throw error}
    }
    await tx.$executeRaw`UPDATE "StoreTransaction" SET "reversedAt"=NOW(),"reversedBy"=${req.user.id},"reversedByName"=${req.user.fullName||"Χρήστης"},"reversalReason"=${body.reason} WHERE "id"=${settlement.transactionId} AND "companyId"=${settlement.companyId} AND "reversedAt" IS NULL`;
    await tx.$executeRaw`UPDATE "SupplierPaymentSettlement" SET "status"='CANCELLED',"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.reason} WHERE "id"=${settlement.id} AND "companyId"=${settlement.companyId}`;
    await tx.$executeRaw`UPDATE "BankLedgerEntry" SET "status"='CANCELLED',"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.reason} WHERE "companyId"=${settlement.companyId} AND "sourceTransactionId"=${settlement.transactionId} AND "status"<>'CANCELLED'`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${settlement.companyId},${settlement.storeId},${req.user.operatorId||req.user.id},${req.user.id},'SUPPLIER_SETTLEMENT_CANCELLED',${JSON.stringify({settlementId:settlement.id,transactionId:settlement.transactionId,supplierId:settlement.supplierId,supplierName:settlement.supplierName,amount:Number(settlement.amount||0),paymentMethod:settlement.paymentMethod,reason:body.reason})}::jsonb)`;
    return settlement;
  });
  if(!cancelled)return res.status(409).json({error:"Η πληρωμή έχει ήδη ελεγχθεί, ακυρωθεί ή δεν βρέθηκε."});
  res.json({ok:true,status:"CANCELLED",transactionId:cancelled.transactionId});
}));

router.get("/other-expenses/review",requireSuperAdminSettlementReview,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const filters=z.object({companyId:z.string().trim().max(180).optional().default(""),storeId:z.string().trim().max(180).optional().default(""),from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()}).parse(req.query||{});
  if(filters.from&&filters.to&&filters.from>filters.to)return res.status(400).json({error:"Η ημερομηνία «Από» δεν μπορεί να είναι μετά την «Έως»."});
  const items=await prisma.$queryRaw`
    SELECT er."id",er."status",er."createdAt",er."storeId",t."id" AS "transactionId",t."amount",t."description",t."paymentMethod",t."attachmentFilename",t."attachmentData" IS NOT NULL AS "hasAttachment",t."occurredAt",t."actorName",st."name" AS "storeName",c."name" AS "companyName",owner."fullName" AS "ownerName"
    FROM "OtherExpenseReview" er
    JOIN "StoreTransaction" t ON t."id"=er."transactionId" AND t."companyId"=er."companyId" AND (${!delegatedApprovalsRead(req)} OR t."storeId"=er."storeId") AND t."reversedAt" IS NULL
    JOIN "Store" st ON st."id"=er."storeId" AND st."companyId"=er."companyId"
    JOIN "Company" c ON c."id"=er."companyId"
    LEFT JOIN LATERAL (SELECT u."fullName" FROM "User" u WHERE u."companyId"=c."id" AND u."role"='OWNER' ORDER BY u."createdAt" ASC LIMIT 1) owner ON TRUE
    WHERE er."status" IN ('PENDING_REVIEW','DISCREPANCY')
      AND t."paymentMethod"='BANK_TRANSFER' AND t."attachmentData" IS NULL
      AND (${scopeCompanyId}::text IS NULL OR er."companyId"=${scopeCompanyId})
      AND (${filters.companyId}='' OR er."companyId"=${filters.companyId})
      AND (${filters.storeId}='' OR er."storeId"=${filters.storeId})
      AND (${filters.from||null}::date IS NULL OR t."occurredAt">=(${filters.from||null}::date::timestamp AT TIME ZONE 'Europe/Athens'))
      AND (${filters.to||null}::date IS NULL OR t."occurredAt"<((${filters.to||null}::date+INTERVAL '1 day') AT TIME ZONE 'Europe/Athens'))
    ORDER BY er."createdAt" ASC LIMIT 500
  `;
  const companies=delegatedApprovalsRead(req)?[]:await prisma.$queryRaw`SELECT c."id",c."name",owner."fullName" AS "ownerName" FROM "Company" c LEFT JOIN LATERAL (SELECT u."fullName" FROM "User" u WHERE u."companyId"=c."id" AND u."role"='OWNER' ORDER BY u."createdAt" ASC LIMIT 1) owner ON TRUE WHERE (${scopeCompanyId}::text IS NULL OR c."id"=${scopeCompanyId}) ORDER BY c."name"`;
  const stores=delegatedApprovalsRead(req)?[]:await prisma.$queryRaw`SELECT "id","companyId","name" FROM "Store" WHERE (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) ORDER BY "name"`;
  const checkedItems=items.map(item=>{
    const amount=Number(item.amount||0),checks=[];
    if(!item.hasAttachment)checks.push("Δεν υπάρχει αποδεικτικό ή συνδεδεμένο παραστατικό.");
    if(!String(item.description||"").trim())checks.push("Δεν υπάρχει αιτιολογία εξόδου.");
    if(!item.paymentMethod)checks.push("Δεν έχει δηλωθεί τρόπος πληρωμής.");
    return {...item,amount,hasAttachment:Boolean(item.hasAttachment),automaticCheck:{matched:checks.length===0,checks}};
  });
  if(delegatedApprovalsRead(req))return sendApprovalsRead(req,res,checkedItems);
  res.json({items:checkedItems,companies,stores});
}));

function requireExpenseAdvanceAccess(req,res,next){
  if(req.user?.staffAccess===true){
    if(req.staffGrant?.capability==='approvals.supplier-recovery'&&req.user.storeId)return next();
    return next(staffError());
  }
  return requireSuperAdminSettlementReview(req,res,next);
}
async function expenseAdvanceScope(req){
  const storeId=req.user?.staffAccess===true?req.user.storeId:null;
  const authorize=storeId?db=>requireStaffAction(db,req,storeId,'approvals.supplier-recovery'):null;
  if(authorize)await authorize(prisma);
  const companyId=reviewScopeCompanyId(req);
  const rows=await prisma.$queryRaw`SELECT er."companyId",er."storeId",er."transactionId" FROM "OtherExpenseReview" er JOIN "Store" st ON st."id"=er."storeId" AND st."companyId"=er."companyId" WHERE er."id"=${req.params.reviewId} AND (${companyId}::text IS NULL OR er."companyId"=${companyId}) AND (${storeId}::text IS NULL OR er."storeId"=${storeId}) AND st."active"=true LIMIT 1`;
  if(!rows[0]){const error=new Error("Δεν βρέθηκε το έξοδο στο ενεργό κατάστημα.");error.status=404;throw error}
  return {...rows[0],user:req.user,authorize};
}
router.get("/other-expenses/:reviewId/supplier-advance",requireExpenseAdvanceAccess,route(async(req,res)=>{
  const scope=await expenseAdvanceScope(req);res.json({...await supplierAdvanceContext(prisma,scope),companyId:scope.companyId});
}));
router.post("/other-expenses/:reviewId/supplier-advance",requireExpenseAdvanceAccess,route(async(req,res)=>{
  const scope=await expenseAdvanceScope(req);res.json(await associateExpenseAsAdvance(prisma,scope,req.body));
}));

function requireExpenseConfirmation(req,res,next){
  if(req.user?.staffAccess===true&&req.staffGrant?.capability==='approvals.expense-confirm')return next();
  return requireSuperAdminSettlementReview(req,res,next);
}
router.post("/other-expenses/:reviewId/review",requireExpenseConfirmation,route(async(req,res)=>{
  const scopeCompanyId=reviewScopeCompanyId(req);
  const body=z.object({note:z.string().trim().max(500).optional().default("")}).parse(req.body||{});
  const status="CONFIRMED";
  const storeId=req.user?.staffAccess===true?req.user.storeId:null;
  const rows=await prisma.$transaction(async tx=>{
    if(req.user?.staffAccess===true){
      if(!storeId||body.note.length<3)throw staffError(400,'CONFIRMATION_REQUIRED','Απαιτείται αιτιολογία επιβεβαίωσης.');
      await requireStaffGrant(tx,req.user,storeId,'approvals.expense-confirm');
    }
    const updated=await tx.$queryRaw`UPDATE "OtherExpenseReview" SET "status"=${status},"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.note} WHERE "id"=${req.params.reviewId} AND (${scopeCompanyId}::text IS NULL OR "companyId"=${scopeCompanyId}) AND (${storeId}::text IS NULL OR ("storeId"=${storeId} AND EXISTS (
      SELECT 1 FROM "StoreTransaction" st WHERE st."id"="OtherExpenseReview"."transactionId" AND st."companyId"="OtherExpenseReview"."companyId" AND st."storeId"=${storeId} AND st."reversedAt" IS NULL
    ))) AND "status" IN ('PENDING_REVIEW','DISCREPANCY') RETURNING *`;
    if(!updated[0])return updated;
    await tx.$executeRaw`
      UPDATE "BankLedgerEntry" SET "status"=${status},"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${body.note}
      WHERE "companyId"=${updated[0].companyId} AND "sourceTransactionId"=${updated[0].transactionId}
        AND (${storeId}::text IS NULL OR "storeId"=${storeId})
        AND "status" IN ('PENDING_PROOF','PENDING_REVIEW','DISCREPANCY')
    `;
    const transaction=await tx.$queryRaw`SELECT "amount","description" FROM "StoreTransaction" WHERE "id"=${updated[0].transactionId} AND "companyId"=${updated[0].companyId} LIMIT 1`;
    await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${updated[0].companyId},${updated[0].storeId},${req.user.operatorId||req.user.id},${req.user.id},${`OTHER_EXPENSE_${status}`},${JSON.stringify({otherExpenseReviewId:updated[0].id,transactionId:updated[0].transactionId,amount:Number(transaction[0]?.amount||0),description:transaction[0]?.description||null,status:status,note:body.note||"Επιβεβαιώθηκε χωρίς παρατήρηση."})}::jsonb)`;
    return updated;
  });
  if(!rows[0])return res.status(409).json({error:"Το έξοδο έχει ήδη ελεγχθεί ή δεν βρέθηκε."});
  res.json({ok:true,status:rows[0].status});
}));

router.get("/stores/:storeId/overview",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req),isBackoffice=req.user?.tokenType!=="STORE_OPERATOR";
  const openRows=isBackoffice
    ?await prisma.$queryRaw`SELECT "id","shiftLabel","openedAt","openedBy","openedByName","terminalPos","openingOperational" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "status"='OPEN' ORDER BY "openedAt" DESC`
    :await prisma.$queryRaw`SELECT "id","shiftLabel","openedAt","openedBy","openedByName","terminalPos","openingOperational" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId} AND "terminalPos"=${terminalPos} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1`;
  const openSession=openRows[0]||null;
  if(req.user.staffAccess!==true)for(const session of openRows)await reconcileOnlineSalesForOpenSession({store,companyId:req.user.companyId,openSession:session});
  const canReviewStoreLedger=req.user.tokenType!=="STORE_OPERATOR"||req.user.permissions?.includes("STORE_LEDGER_REVIEW");
  const canReverse=req.user.tokenType!=="STORE_OPERATOR"
    ?["OWNER","ADMIN","MANAGER"].includes(req.user?.role)
    :req.user.permissions?.includes("TRANSACTION_REVERSAL");
  const recentRows=await prisma.$queryRaw`
    SELECT "id","companyId","storeId","sessionId","type","amount","description","supplierName","subtractFromShift","actorId","actorName","occurredAt","reversedAt","reversedBy","reversedByName","reversalReason",
           ("attachmentData" IS NOT NULL) AS "hasAttachment","attachmentFilename",
           CASE WHEN "attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN "attachmentFilename" ELSE NULL END AS "purchaseDocumentId",
           CASE WHEN "attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN 'DOCUMENT'
                WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND "attachmentData" IS NULL THEN 'NO_DOCUMENT'
                ELSE 'LEGACY' END AS "evidenceMode",
           COALESCE(CASE WHEN "paymentMethod" IS NOT NULL THEN "paymentMethod" END,CASE WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND "subtractFromShift"=true THEN 'CASH_SHIFT'
                WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') THEN 'EXTERNAL'
                ELSE NULL END) AS "paymentSource"
    FROM "StoreTransaction"
    WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId}
      AND (${canReviewStoreLedger} OR "actorId"=${req.user.id})
    ORDER BY "occurredAt" DESC LIMIT 80
  `;
  // Complete own active-shift payment projection; mixed recent sales remain capped.
  const myPaymentRows=!openSession?[]:await prisma.$queryRaw`
    SELECT "id","companyId","storeId","sessionId","type","amount","description","supplierName","subtractFromShift","actorId","actorName","occurredAt","createdAt","reversedAt","reversedBy","reversedByName","reversalReason",
           ("attachmentData" IS NOT NULL) AS "hasAttachment","attachmentFilename",
           CASE WHEN "attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN "attachmentFilename" ELSE NULL END AS "purchaseDocumentId",
           CASE WHEN "attachmentMimeType"='application/vnd.myworkstation.purchase-document' THEN 'DOCUMENT'
                WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND "attachmentData" IS NULL THEN 'NO_DOCUMENT'
                ELSE 'LEGACY' END AS "evidenceMode",
           COALESCE(CASE WHEN "paymentMethod" IS NOT NULL THEN "paymentMethod" END,CASE WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND "subtractFromShift"=true THEN 'CASH_SHIFT'
                WHEN "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') THEN 'EXTERNAL'
                ELSE NULL END) AS "paymentSource"
    FROM "StoreTransaction"
    WHERE "storeId"=${store.id} AND "companyId"=${req.user.companyId}
      AND "sessionId"=${openSession.id} AND "actorId"=${req.user.id}
      AND "type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE')
    ORDER BY "occurredAt" DESC,"id" DESC
  `;
  // Complete selected active-session transfers, including cash received from another operator.
  const shiftTransfers=!openSession?[]:await readShiftCashTransfers(prisma,{companyId:req.user.companyId,storeId:store.id,sessionId:openSession.id});
  const recent=recentRows.map(row=>({...normalize(row),canCorrectAmount:canCorrectPayment(req.user,row,openRows.find(session=>session.id===row.sessionId)?{...openRows.find(session=>session.id===row.sessionId),status:"OPEN",companyId:req.user.companyId,storeId:store.id}:null,terminalPos)}));
  const myPayments=myPaymentRows.map(row=>({...normalize(row),canCorrectAmount:canCorrectPayment(req.user,row,{...openSession,status:"OPEN",companyId:req.user.companyId,storeId:store.id},terminalPos)}));
  const suppliers=req.user.staffAccess===true?[]:await prisma.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "companyId"=${req.user.companyId} AND "active"=true ORDER BY "name"`;
  const purchaseDocuments=req.user.staffAccess===true?[]:await prisma.$queryRaw`
    SELECT p."id",p."supplierId",p."documentNumber",p."documentDate",p."totalGross",p."status",s."name" AS "supplierName"
    FROM "PurchaseDocument" p
    LEFT JOIN "Supplier" s ON s."id"=p."supplierId" AND s."companyId"=${req.user.companyId}
    WHERE p."companyId"=${req.user.companyId} AND p."storeId"=${store.id} AND p."status" IN ('DRAFT','APPROVED')
    ORDER BY p."documentDate" DESC,p."id" DESC LIMIT 100
  `;
  const openSessionIds=openRows.map(row=>row.id),sessionRows=!openSession?[]:isBackoffice
    ?(await prisma.$queryRaw`SELECT "type","amount","subtractFromShift","reversedAt","sessionId" FROM "StoreTransaction" WHERE "sessionId"=ANY(${openSessionIds}::text[]) AND "storeId"=${store.id} AND "companyId"=${req.user.companyId}`).map(normalize)
    :(await prisma.$queryRaw`
      SELECT "type","amount","subtractFromShift","reversedAt","sessionId"
      FROM "StoreTransaction"
      WHERE "sessionId"=${openSession.id} AND "storeId"=${store.id} AND "companyId"=${req.user.companyId}
    `).map(normalize);
  if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,store.id,'sales.read');
  res.json({
    store:{id:store.id,name:store.name},
    openSession,
    openSessions:openRows,
    shiftTransfers:shiftTransfers.filter(isShiftCashTransfer).map(normalize),
    summary:totals(sessionRows),
    summaryBySession:Object.fromEntries(openRows.map(session=>[session.id,totals(sessionRows.filter(row=>row.sessionId===session.id))])),
    suppliers,
    purchaseDocuments:purchaseDocuments.map(row=>({...row,totalGross:Number(row.totalGross||0)})),
    recent,
    myPayments,
    access:{canReviewStoreLedger,canReverse,canForceClose:req.user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER"].includes(req.user?.role)}
  });
}));

router.get("/stores/:storeId/cash-transfer/context",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req),operator=req.user?.tokenType==="STORE_OPERATOR";
  if(operator&&!req.user.permissions?.includes("TRANSFER_AMOUNT"))return res.status(403).json({error:"Δεν έχεις δικαίωμα Μεταφοράς ποσού."});
  const sessions=await prisma.$queryRaw`SELECT "id","terminalPos","shiftLabel" FROM "CashShiftSession" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "status"='OPEN' AND (${!operator} OR "terminalPos"=${terminalPos}) ORDER BY "openedAt" DESC`;
  const destinationSessions=await prisma.$queryRaw`SELECT "id","terminalPos","shiftLabel" FROM "CashShiftSession" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "status"='OPEN' ORDER BY "openedAt" DESC`;
  const openSession=sessions.find(s=>s.terminalPos===terminalPos)||(!operator?sessions[0]:null)||null;
  const shiftTransfers=!openSession?[]:await readShiftCashTransfers(prisma,{companyId:req.user.companyId,storeId:store.id,sessionId:openSession.id});
  res.json({storeId:store.id,openSessions:sessions,destinationSessions,openSession,shiftTransfers:shiftTransfers.map(normalize)});
}));

router.post("/stores/:storeId/cash-transfer",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req);
  const input={user:{...req.user,cashTransferCapability:req.staffGrant?.capability},storeId:store.id,terminalPos,body:req.body};
  const result=req.user.staffAccess===true
    ?await prisma.$transaction(async tx=>{await requireStaffAction(tx,req,store.id,'payments.cash-transfer');return recordCashTransfer(prisma,input,tx)})
    :await recordCashTransfer(prisma,input);
  res.status(result.duplicate?200:201).json({ok:true,...result,transaction:normalize(result.transaction)});
}));

router.post("/stores/:storeId/shift-cash-transfer",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req);
  const result=await recordShiftCashTransfer(prisma,{user:req.user,storeId:store.id,terminalPos,body:req.body});
  res.status(result.duplicate?200:201).json({ok:true,...result,transactions:result.transactions.map(normalize)});
}));

router.get("/stores/:storeId/pending-invoices",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId),terminalPos=await requestTerminal(req);
  const pending=await readPendingInvoices(prisma,{companyId:req.user.companyId,storeId:store.id,user:req.user,terminalPos});
  const sessions=await prisma.$queryRaw`SELECT "id","terminalPos","openedBy" FROM "CashShiftSession" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "terminalPos"=${terminalPos} AND "status"='OPEN' LIMIT 1`;
  res.json({storeId:store.id,...pending,openSession:sessions[0]||null});
}));

router.post("/stores/:storeId/pending-invoices/:transactionId/attachment",route(async(req,res)=>{
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  if(req.body?.paymentTransactionId!==req.params.transactionId)return res.status(409).json({error:"Το πρωτότυπο δεν αντιστοιχεί στην επιλεγμένη πληρωμή.",code:"PENDING_INVOICE_CONFLICT"});
  const captured=await capturePendingInvoice(prisma,{companyId:req.user.companyId,storeId:store.id,user:req.user,terminalPos:await requestTerminal(req)},req.body||{});
  res.status(captured.duplicate?200:201).json(captured);
}));

router.post("/stores/:storeId",route(async(req,res)=>{
  if(req.user?.tokenType==="STORE_OPERATOR"&&req.body?.type==="TRANSFER_AMOUNT")return res.status(403).json({error:"Η μεταφορά χειριστή γίνεται προς τον Ιδιοκτήτη από τη λειτουργία Μεταφοράς μετρητών."});
  assertStoreAccess(req,req.params.storeId);
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const body=transactionSchema.parse(req.body||{});
  if (body.existingMyDataDate && (body.type !== "SUPPLIER_PAYMENT" || body.amount <= 0 || body.evidenceMode !== "DOCUMENT" || !body.purchaseDocumentId || !body.supplierId || !body.invoiceDocumentNumber || body.deferredInvoice)) {
    return res.status(400).json({error:"Χρειάζεται επιλογή απλήρωτου τιμολογίου myDATA για αυτή την πληρωμή."});
  }
  if(body.payroll){
    if(body.type!=="OTHER_EXPENSE"||body.deferredInvoice||body.supplierId||body.supplierName||body.invoiceDocumentNumber||
       body.amount<=0||Math.abs(body.amount*100-Math.round(body.amount*100))>0.00001||!body.description||
       !body.idempotencyKey||!["CASH_SHIFT","BANK_TRANSFER","CORPORATE_CARD"].includes(body.paymentMethod)||
       (body.paymentSource==="CASH_SHIFT")!==(body.paymentMethod==="CASH_SHIFT")||!body.paymentSource)
      return res.status(400).json({error:"Έλεγξε το ποσό, την αιτιολογία και τον τρόπο της πληρωμής μισθοδοσίας."});
    if(req.user.tokenType==="STORE_OPERATOR"&&(!req.user.permissions?.includes("THIRD_PARTY_PAYMENT")||
       body.paymentSource==="CASH_SHIFT"&&!req.user.permissions?.includes("SAME_SHIFT_PAYMENTS")))
      return res.status(403).json({error:"Δεν έχεις δικαίωμα για αυτόν τον τρόπο πληρωμής μισθοδοσίας."});
  }
  if(body.expenseCategoryId&&(body.type!=="OTHER_EXPENSE"||body.deferredInvoice))return res.status(400).json({error:"Η κατηγορία εξόδου επιτρέπεται μόνο στα λοιπά έξοδα χωρίς αναβολή τιμολογίου."});
  if(body.deferredInvoice){
    const result=await createPendingInvoicePayment(prisma,{companyId:req.user.companyId,storeId:store.id,user:req.user,terminalPos:await requestTerminal(req)},body);
    return res.status(result.duplicate?200:201).json({...normalize(result.transaction),duplicate:result.duplicate,pendingInvoiceId:result.pendingInvoiceId,fingerprint:result.fingerprint,evidenceMode:"NO_DOCUMENT",paymentSource:body.paymentSource,paymentMethod:body.paymentMethod});
  }
  const isPayment=body.type==="SUPPLIER_PAYMENT"||body.type==="OTHER_EXPENSE";
  if(body.amount<0&&(!["SUPPLIER_PAYMENT","OTHER_EXPENSE"].includes(body.type)||body.paymentSource!=="CASH_SHIFT"))return res.status(400).json({error:"Αρνητική κίνηση επιτρέπεται μόνο στο ταμείο της ενεργής βάρδιας."});
  const needsPhoto=body.type==="SUPPLIER_PAYMENT"||body.type==="OTHER_EXPENSE";
  const legacyPayment=isPayment&&!body.evidenceMode;
  let supplierName=body.supplierName||null;
  let supplier=null;
  let purchaseDocument=null;
  if(body.type==="SUPPLIER_PAYMENT"){
    const rows=body.supplierId?await prisma.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`:[];
    if(body.supplierId&&!rows[0])return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
    supplier=rows[0]||null;
    supplierName=supplier?.name||supplierName;
    if(!supplierName)return res.status(400).json({error:"Επίλεξε τον προμηθευτή της πληρωμής."});
  }
  if(legacyPayment&&needsPhoto&&!body.attachment)return res.status(400).json({error:"Η φωτογραφία παραστατικού είναι υποχρεωτική για αυτή την καταχώριση."});
  if(isPayment&&!legacyPayment){
    if(!body.idempotencyKey)return res.status(400).json({error:"Λείπει το αναγνωριστικό ασφαλούς καταχώρισης της πληρωμής."});
    if(!body.paymentSource)return res.status(400).json({error:"Δήλωσε αν η πληρωμή έγινε από το ταμείο της βάρδιας ή εξωτερικά."});
    if(body.evidenceMode==="DOCUMENT"){
      if(!body.purchaseDocumentId)return res.status(400).json({error:"Επίλεξε το πρόχειρο/εγκεκριμένο παραστατικό από τη λειτουργία ανάγνωσης παραστατικού."});
      const docs=await prisma.$queryRaw`
        SELECT "id","supplierId","status"
        FROM "PurchaseDocument"
        WHERE "id"=${body.purchaseDocumentId} AND "companyId"=${req.user.companyId} AND "storeId"=${store.id}
          AND "status" IN ('DRAFT','APPROVED') LIMIT 1
      `;
      purchaseDocument=docs[0]||null;
      if(!purchaseDocument)return res.status(404).json({error:"Δεν βρέθηκε διαθέσιμο παραστατικό του καταστήματος από τη ροή OCR / λειτουργία ανάγνωσης παραστατικού."});
      if(body.type==="SUPPLIER_PAYMENT"&&body.supplierId&&purchaseDocument.supplierId!==body.supplierId)return res.status(400).json({error:"Ο προμηθευτής της πληρωμής δεν συμφωνεί με το παραστατικό."});
    }else{
      if(body.purchaseDocumentId)return res.status(400).json({error:"Καταχώριση χωρίς παραστατικό δεν μπορεί να συνδεθεί με PurchaseDocument."});
      if(!body.description||body.description.trim().length<3)return res.status(400).json({error:"Η αιτιολογία/περιγραφή είναι υποχρεωτική όταν δεν υπάρχει παραστατικό."});
    }
  }
  const legacyAttachment=parseAttachment(body.attachment, { allowLargerPhoto: body.type === "SUPPLIER_PAYMENT" });
  const actorName=req.user.fullName||"Χρήστης",terminalPos=await requestTerminal(req);
  const paymentKey=isPayment?(body.idempotencyKey||legacyAttachment?.checksum):null;
  const invoiceReference=body.type==="SUPPLIER_PAYMENT"?invoicePaymentReference(body):"";
  const supplierTaxId=String(supplier?.taxId||"").replace(/\D/g,"");
  const invoiceSupplierKey=supplierTaxId?`VAT:${supplierTaxId}`:`ID:${body.supplierId||""}`;
  const invoicePaymentKey=invoiceReference?`${req.user.companyId}:${invoiceSupplierKey}:${invoiceReference}`:null;
  const returnablePackagingOffset=body.returnablePackagingOffset??null;
  const amountCents=Math.round(body.amount*100);
  const offsetCents=Math.round((returnablePackagingOffset??0)*100);
  if(returnablePackagingOffset!==null&&(
    !invoicePaymentKey||!supplier||!body.invoiceDocumentNumber||!body.idempotencyKey||!body.paymentSource||
    body.deferredInvoice||(!legacyAttachment&&!body.existingMyDataDate)||
    amountCents<=0||offsetCents<=0||amountCents+offsetCents>99999999900||
    Math.abs(body.amount*100-amountCents)>0.00001||
    Math.abs(returnablePackagingOffset*100-offsetCents)>0.00001
  ))return res.status(400).json({error:"Ο συμψηφισμός τελάρων απαιτεί θετική πληρωμή, ποσό σε λεπτά του ευρώ και συνημμένο ή επιλεγμένο τιμολόγιο myDATA."});
  const invoicePaymentChecksum=invoicePaymentKey?crypto.createHash("sha256").update(`supplier-invoice:${invoicePaymentKey}`).digest("hex"):null;
  const selectedPaymentSource=body.paymentSource||(body.subtractFromShift?"CASH_SHIFT":"EXTERNAL");
  const selectedPaymentMethod=body.paymentMethod||(selectedPaymentSource==="CASH_SHIFT"?"CASH_SHIFT":"CORPORATE_CARD");
  const subtractFromShift=isPayment
    ?(legacyPayment?selectedPaymentSource==="CASH_SHIFT":body.paymentSource==="CASH_SHIFT")
    :Boolean(body.subtractFromShift);
  const externalPayment=isPayment&&!legacyPayment&&body.paymentSource==="EXTERNAL";
  const legacyExternalPayment=legacyPayment&&selectedPaymentSource==="EXTERNAL";
  const id=isPayment?paymentId(req.user.companyId,store.id,paymentKey):crypto.randomUUID();
  const documentMime=purchaseDocument?"application/vnd.myworkstation.purchase-document":null;
  const evidenceChecksum=invoicePaymentChecksum||(isPayment?crypto.createHash("sha256").update(paymentKey).digest("hex"):legacyAttachment?.checksum||null);
  const insertTransaction=async db=>{
    if(externalPayment)return db.$queryRaw`
      INSERT INTO "StoreTransaction" (
        "id","companyId","storeId","sessionId","type","amount","description","supplierId","supplierName","invoiceDocumentNumber","invoicePaymentKey","subtractFromShift","paymentMethod","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum"
      ) VALUES (
        ${id},${req.user.companyId},${store.id},${null},${body.type},${body.amount},
        ${body.description||null},${body.supplierId||null},${supplierName},${body.invoiceDocumentNumber||null},${invoicePaymentKey},false,${selectedPaymentMethod},${req.user.id},${actorName},${legacyAttachment?.dataUrl||null},${documentMime||legacyAttachment?.mimeType||null},${purchaseDocument?.id||legacyAttachment?.filename||null},${evidenceChecksum}
      )
      RETURNING *
    `;
    if(legacyExternalPayment)return db.$queryRaw`
      INSERT INTO "StoreTransaction" (
        "id","companyId","storeId","sessionId","type","amount","description","supplierId","supplierName","invoiceDocumentNumber","invoicePaymentKey","subtractFromShift","paymentMethod","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum"
      ) VALUES (
        ${id},${req.user.companyId},${store.id},${null},${body.type},${body.amount},
        ${body.description||null},${body.supplierId||null},${supplierName},${body.invoiceDocumentNumber||null},${invoicePaymentKey},false,${selectedPaymentMethod},${req.user.id},${actorName},${legacyAttachment?.dataUrl||null},${documentMime||legacyAttachment?.mimeType||null},${purchaseDocument?.id||legacyAttachment?.filename||null},${evidenceChecksum}
      )
      RETURNING *
    `;
    return db.$queryRaw`
      INSERT INTO "StoreTransaction" (
        "id","companyId","storeId","sessionId","type","amount","description","supplierId","supplierName","invoiceDocumentNumber","invoicePaymentKey","subtractFromShift","paymentMethod","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum"
      )
      SELECT
        ${id},${req.user.companyId},${store.id},shift."id",${body.type},${body.amount},
        ${body.description||null},${body.supplierId||null},${supplierName},${body.invoiceDocumentNumber||null},${invoicePaymentKey},${subtractFromShift},${selectedPaymentMethod},${req.user.id},${actorName},${legacyAttachment?.dataUrl||null},${documentMime||legacyAttachment?.mimeType||null},${purchaseDocument?.id||legacyAttachment?.filename||null},${evidenceChecksum}
      FROM "CashShiftSession" shift
      WHERE shift."storeId"=${store.id}
        AND shift."companyId"=${req.user.companyId}
        AND shift."terminalPos"=${terminalPos}
        AND shift."status"='OPEN'
      ORDER BY shift."openedAt" DESC
      LIMIT 1
      FOR KEY SHARE OF shift
      RETURNING *
    `;
  };
  const persist=async tx=>{
  if(req.user?.staffAccess===true)await requireStaffAction(tx,req,store.id,'payments.expense');
  if(body.payroll&&req.user?.staffAccess===true)await requireStaffGrant(tx,req.user,store.id,"payroll.read");
  const payrollContext=body.payroll?await resolveLedgerPayroll(tx,{companyId:req.user.companyId,storeId:store.id,payroll:body.payroll}):null;
  const expenseCategoryId=payrollContext?.categoryId||body.expenseCategoryId;
  // Hold the category row through the ledger and Workforce writes.
  if(expenseCategoryId&&!payrollContext){
    const categories=await tx.$queryRaw`SELECT "id","description" FROM "ManagementExpenseCategory" WHERE "id"=${expenseCategoryId} AND "companyId"=${req.user.companyId} AND "active"=true FOR SHARE`;
    if(!categories[0])return {error:"Η κατηγορία εξόδου δεν είναι διαθέσιμη. Ανανέωσε τις κατηγορίες και επίλεξε ενεργή κατηγορία."};
    if(categories[0].description==="Άλλο έξοδο"&&!body.description) return {error:"Συμπλήρωσε περιγραφή για το άλλο έξοδο."};
    if(categories[0].description===payrollCategoryLabel)return {error:"Καταχώρισε την πληρωμή από τη «Μισθοδοσία» και επίλεξε εργαζόμενο."};
  }
  let rows;
  if(invoicePaymentKey){
    const checkInvoicePayment=async tx=>{
      const offset=body.returnablePackagingOffset;
      const invoiceGross=offset===undefined?body.amount:(Math.round(body.amount*100)+Math.round(offset*100))/100;
      // Same lock order as invoice creation: store first, exact key second.
      await lockInvoiceStore(tx,req.user.companyId,store.id);
      await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`supplier-invoice-payment:${invoicePaymentKey}`})) IS NULL) AS locked`;
      const duplicate=await tx.$queryRaw`
        SELECT t."id",t."storeId",t."occurredAt",t."amount",t."actorName"
        FROM "StoreTransaction" t
        LEFT JOIN "Supplier" s ON s."id"=t."supplierId" AND s."companyId"=t."companyId"
        WHERE t."companyId"=${req.user.companyId} AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL
          AND (t."supplierId"=${body.supplierId} OR (${supplierTaxId}<>'' AND REGEXP_REPLACE(COALESCE(s."taxId",''),'\\D','','g')=${supplierTaxId}))
          AND (t."invoicePaymentKey"=${invoicePaymentKey} OR POSITION(${invoiceReference} IN UPPER(REGEXP_REPLACE(COALESCE(t."description",''),'[^A-ZΑ-Ω0-9]','','g')))>0)
        ORDER BY t."occurredAt" ASC LIMIT 1`;
      if(duplicate[0])return {duplicate:duplicate[0],rows:null};
      const review=Number(body.amount)>0?await findExistingInvoicePaymentReview(tx,{companyId:req.user.companyId,storeId:store.id,supplierId:body.supplierId,supplierTaxId,documentNumber:body.invoiceDocumentNumber||invoiceReference,totalGross:invoiceGross}):null;
      if(review)return {review,rows:null};
      if (body.existingMyDataDate) {
        const match = await findMyDataPurchase(tx, {companyId:req.user.companyId,storeId:store.id,supplierId:body.supplierId,supplierTaxId,documentNumber:body.invoiceDocumentNumber,documentDate:body.existingMyDataDate,totalGross:invoiceGross});
        if (match?.documentId !== purchaseDocument?.id || !match || match.paymentTransactionId || match.settlementMode === "PAID" || match.resultJson?.mydataPosReceipt?.receivedAt || match.rawPayload?.mydataPosReceipt?.receivedAt || !await hasMyDataPurchaseLines(tx,match)) {
          throw Object.assign(new Error("Το τιμολόγιο myDATA άλλαξε. Έλεγξε το παραστατικό πριν την πληρωμή."), {status:409});
        }
      }
      const rows=await insertTransaction(tx);
      if(offset!==undefined&&rows[0]){
        const count=await tx.$executeRaw`UPDATE "StoreTransaction"
          SET "returnablePackagingOffset"=${offset}
          WHERE "id"=${rows[0].id} AND "companyId"=${req.user.companyId} AND "storeId"=${store.id}`;
        if(Number(count)!==1)throw Object.assign(new Error("Ο συμψηφισμός τελάρων δεν αποθηκεύτηκε."),{status:409});
        rows[0].returnablePackagingOffset=offset;
      }
      return {duplicate:null,rows};
    };
    const outcome=tx===prisma?await prisma.$transaction(checkInvoicePayment):await checkInvoicePayment(tx);
    if(outcome.review)return {error:"Υπάρχει πιθανή πληρωμή του ίδιου τιμολογίου με διαφορετική γραφή αριθμού ή σειράς. Απαιτείται έλεγχος στο BackOffice. Δεν έγινε νέα πληρωμή.",code:"INVOICE_PAYMENT_REVIEW_REQUIRED"};
    if(outcome.duplicate)return {error:`Η πληρωμή του τιμολογίου ${body.invoiceDocumentNumber||invoiceReference} υπάρχει ήδη. Δεν δημιουργήθηκε δεύτερη οικονομική κίνηση.`,code:"DUPLICATE_INVOICE_PAYMENT",existing:outcome.duplicate};
    rows=outcome.rows;
  }else rows=await insertTransaction(tx);
  if(!rows[0])return {error:"Η βάρδια έχει κλείσει ή δεν είναι πλέον ενεργή. Η συναλλαγή δεν αποθηκεύτηκε."};
  const transaction=normalize(rows[0]);
  if(expenseCategoryId){
    const bound=await tx.$executeRaw`UPDATE "StoreTransaction" SET "expenseCategoryId"=${expenseCategoryId} WHERE "id"=${transaction.id} AND "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "type"='OTHER_EXPENSE' AND "expenseCategoryId" IS NULL`;
    if(Number(bound)!==1){const error=new Error("Η κατηγορία εξόδου δεν αποθηκεύτηκε. Η πληρωμή δεν καταχωρίστηκε.");error.status=409;throw error}
    transaction.expenseCategoryId=expenseCategoryId;
  }
  if(payrollContext)await linkLedgerPayroll(tx,{companyId:req.user.companyId,storeId:store.id,userId:req.user.id,transaction,payroll:body.payroll});
  const expenseStatus="CONFIRMED";
  if(body.type==="OTHER_EXPENSE")await tx.$executeRaw`
    INSERT INTO "OtherExpenseReview" ("id","companyId","storeId","transactionId","status","reviewedBy","reviewedAt","reviewNote")
    VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${transaction.id},${expenseStatus},${req.user.id},NOW(),'Αυτόματη επιβεβαίωση κατά την καταχώριση')
    ON CONFLICT ("transactionId") DO NOTHING
  `;
  if(req.user?.staffAccess===true)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},NULL,${req.user.id},'BACKOFFICE_STAFF_EXPENSE_RECORDED',${JSON.stringify({transactionId:transaction.id,amount:body.amount,paymentMethod:selectedPaymentMethod,evidenceMode:body.evidenceMode,responsibilityAcknowledged:req.body.responsibilityAcknowledged===true,status:expenseStatus,terminalPos})}::jsonb)`;
  if(body.type==="OTHER_EXPENSE"&&["CORPORATE_CARD","BANK_TRANSFER"].includes(selectedPaymentMethod)&&!transaction.reversedAt){const bankEntry=async tx=>{
    const account=await virtualBankAccount(tx,{companyId:req.user.companyId,storeId:store.id,userId:req.user.id});
    await tx.$executeRaw`
      INSERT INTO "BankLedgerEntry" ("id","companyId","storeId","bankAccountId","type","amount","status","sourceTransactionId","attachmentData","attachmentMimeType","attachmentFilename","occurredAt","createdBy","createdByName")
      VALUES (${crypto.randomUUID()},${req.user.companyId},${store.id},${account.id},${selectedPaymentMethod},${-Math.abs(Number(transaction.amount||0))},${expenseStatus},${transaction.id},${legacyAttachment?.dataUrl||null},${legacyAttachment?.mimeType||null},${legacyAttachment?.filename||null},${transaction.occurredAt||new Date()},${req.user.id},${actorName})
      ON CONFLICT ("sourceTransactionId") DO NOTHING
    `;
  };if(tx===prisma)await prisma.$transaction(bankEntry);else await bankEntry(tx);}
  return {transaction};
  };
  const persisted=req.user?.staffAccess===true||body.expenseCategoryId||body.payroll?await prisma.$transaction(persist):await persist(prisma);
  if(persisted.error)return res.status(409).json(persisted);
  const transaction=persisted.transaction;
  const emailNotification=body.type==="PERCENTAGES"?await notifyLedgerAlert({companyId:req.user.companyId,store,kind:"PERCENTAGES",transaction,actorName}):null;
  res.status(201).json({
    ...transaction,
    purchaseDocumentId:purchaseDocument?.id||null,
    evidenceMode:isPayment?(body.evidenceMode||"LEGACY"):null,
    paymentSource:isPayment?selectedPaymentSource:null,
    paymentMethod:isPayment?selectedPaymentMethod:null,
    emailNotification
  });
}));

router.get("/:transactionId/attachment",route(async(req,res)=>{
  const rows=await prisma.$queryRaw`
    SELECT "storeId","actorId","attachmentData","attachmentMimeType","attachmentFilename"
    FROM "StoreTransaction" WHERE "id"=${req.params.transactionId} AND "companyId"=${req.user.companyId} LIMIT 1
  `;
  const row=rows[0];
  if(!row)return res.status(404).json({error:"Δεν βρέθηκε συναλλαγή."});
  assertStoreAccess(req,row.storeId);
  const canReviewStoreLedger=req.user.permissions?.includes("STORE_LEDGER_REVIEW");
  if(req.user.tokenType==="STORE_OPERATOR"&&!canReviewStoreLedger&&row.actorId!==req.user.id)return res.status(403).json({error:"Μπορείς να δεις μόνο τα δικά σου παραστατικά."});
  if(!row.attachmentData)return res.status(404).json({error:"Δεν υπάρχει παραστατικό."});
  res.json({dataUrl:row.attachmentData,mimeType:row.attachmentMimeType,filename:row.attachmentFilename});
}));

router.post("/:transactionId/reverse",route(async(req,res)=>{
  const canReverse=req.user.tokenType!=="STORE_OPERATOR"
    ?["OWNER","ADMIN","MANAGER"].includes(req.user?.role)
    :req.user.permissions?.includes("TRANSACTION_REVERSAL");
  if(!canReverse)return res.status(403).json({error:"Μόνο υπεύθυνος ή διαχειριστής μπορεί να ακυρώσει συναλλαγή."});
  const body=z.object({reason:z.string().trim().min(3).max(500)}).parse(req.body||{});
  const found=await prisma.$queryRaw`
    SELECT * FROM "StoreTransaction"
    WHERE "id"=${req.params.transactionId} AND "companyId"=${req.user.companyId} LIMIT 1
  `;
  const transaction=found[0];
  if(!transaction)return res.status(404).json({error:"Δεν βρέθηκε συναλλαγή."});
  assertStoreAccess(req,transaction.storeId);
  if(isShiftCashTransfer(transaction))return res.status(409).json({error:"Η μεταφορά συνδέει δύο βάρδιες και δεν ακυρώνεται μεμονωμένα. Για επιστροφή μετρητών καταχώρισε νέα αντίστροφη μεταφορά μεταξύ των ενεργών βαρδιών."});
  if(transaction.reversedAt)return res.status(409).json({error:"Η συναλλαγή έχει ήδη ακυρωθεί."});
  const actorName=req.user.fullName||"Χρήστης";
  const rows=await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "id"=${transaction.sessionId} AND "companyId"=${req.user.companyId} AND "storeId"=${transaction.storeId} FOR UPDATE`;
    await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "id"=${transaction.id} AND "companyId"=${req.user.companyId} FOR UPDATE`;
    await assertCreditCashUnlinked(tx,{companyId:req.user.companyId,storeId:transaction.storeId},transaction.id);
    return tx.$queryRaw`
    UPDATE "StoreTransaction" transaction
    SET "reversedAt"=NOW(),"reversedBy"=${req.user.id},"reversedByName"=${actorName},"reversalReason"=${body.reason}
    FROM "CashShiftSession" shift
    WHERE transaction."id"=${transaction.id}
      AND transaction."companyId"=${req.user.companyId}
      AND transaction."reversedAt" IS NULL
      AND shift."id"=transaction."sessionId"
      AND shift."companyId"=transaction."companyId"
      AND shift."storeId"=transaction."storeId"
      AND shift."status"='OPEN'
    RETURNING transaction.*
  `;
  });
  if(!rows[0])return res.status(409).json({error:"Η βάρδια της συναλλαγής έχει κλείσει. Δεν επιτρέπεται μεταγενέστερη αλλαγή στα οριστικοποιημένα στοιχεία."});
  const reversed=normalize(rows[0]);
  if(["SALE_CARD","SALE_IRIS"].includes(reversed.type)||reversed.paymentMethod==="IRIS")await prisma.$executeRaw`
    UPDATE "BankLedgerEntry"
    SET "status"='CANCELLED',"reviewedBy"=${req.user.id},"reviewedAt"=NOW(),"reviewNote"=${`Ακύρωση αρχικής συναλλαγής: ${body.reason}`}
    WHERE "companyId"=${req.user.companyId} AND "sourceTransactionId"=${reversed.id} AND "status"<>'CANCELLED'
  `;
  const store=await ownedStore(transaction.storeId,req.user.companyId);
  const emailNotification=await notifyLedgerAlert({companyId:req.user.companyId,store,kind:"REVERSAL",transaction:reversed,actorName,reason:body.reason});
  res.json({...reversed,emailNotification});
}));

router.resolveTerminal = requestTerminal;
export default router;


