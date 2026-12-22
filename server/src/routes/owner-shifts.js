import {runSchemaBootstrap} from "../hot-table-schema.js";
import {greeceRangeDate,greeceMonthStart} from "../../../shared/greece-time.mjs";
import {requireStaffAction} from "../services/backoffice-staff-access.js";
import {Router} from "express";
import crypto from "crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {readCashControlRule} from "../services/cash-control-rules.js";
import {declaredEftpos} from "../../../shared/declared-eftpos.mjs";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const querySchema=z.object({
  from:z.string().optional(),
  to:z.string().optional(),
  storeId:z.string().trim().optional(),
  status:z.enum(["ALL","OPEN","CLOSED"]).optional().default("ALL"),
  q:z.string().trim().max(160).optional()
});
const n=value=>Number(value||0);
const moneyFields=["openingDrawer","openingCustody","openingCoins","openingSafe","openingOperational","expectedOpeningOperational","openingVariance","cashSales","cardSales","eftposTotal","cardVariance","expenses","closingDrawer","closingCustody","closingCoins","closingSafe","expectedOperational","actualOperational","variance","nextOpeningTotal","recordedSupplierPayments","recordedOtherExpenses","deductedSupplierPayments","deductedOtherExpenses","percentages"];
const uncountedFields=["eftposTotal","cardVariance","closingDrawer","closingCustody","closingCoins","closingSafe","actualOperational","variance","nextOpeningTotal"];
const awaitingCount=row=>row.status==="CLOSED"&&row.closeReconciliationStatus==="AWAITING_COUNT";
const normalizeShift=row=>{const out={...row};for(const key of moneyFields)out[key]=row[key]==null?null:n(row[key]);if(awaitingCount(row))for(const key of uncountedFields)out[key]=null;out.transactionCount=n(row.transactionCount);out.reversedCount=n(row.reversedCount);out.durationMinutes=row.durationMinutes==null?null:n(row.durationMinutes);out.duplicateReview=Array.isArray(row.duplicateReviewJson)?row.duplicateReviewJson:[];return out};
const normalizeSaleLines=lines=>(Array.isArray(lines)?lines:[]).map(line=>({...line,quantity:n(line.quantity),unitPrice:n(line.unitPrice),lineTotal:n(line.lineTotal)}));
const normalizeTx=row=>{const saleLines=normalizeSaleLines(row.saleLines),saleType=["SALE_CASH","SALE_CARD"].includes(row.type),productSummary=saleLines.map(line=>`${Math.abs(n(line.quantity))}× ${line.description||"Προϊόν"}`).join(" · ");return {...row,auditDescription:saleType&&productSummary?row.description:null,description:saleType&&productSummary?productSummary:row.description,saleLines,productSummary,amount:n(row.amount),subtractFromShift:Boolean(row.subtractFromShift),hasAttachment:Boolean(row.hasAttachment)}};

let schemaPromise;
async function ensureSchema(){
  if(!schemaPromise){
    schemaPromise=(async()=>{
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "CashShiftSession" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'OPEN',"shiftLabel" TEXT NOT NULL DEFAULT 'Βάρδια',
        "openedBy" TEXT NOT NULL,"openedByName" TEXT,"openedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"openingDrawer" NUMERIC(14,2) NOT NULL DEFAULT 0,
        "openingCustody" NUMERIC(14,2) NOT NULL DEFAULT 0,"openingCoins" NUMERIC(14,2) NOT NULL DEFAULT 0,"openingSafe" NUMERIC(14,2) NOT NULL DEFAULT 0,
        "openingOperational" NUMERIC(14,2) NOT NULL DEFAULT 0,"expectedOpeningOperational" NUMERIC(14,2) NOT NULL DEFAULT 0,"openingVariance" NUMERIC(14,2) NOT NULL DEFAULT 0,
        "openingNote" TEXT,"closedBy" TEXT,"closedByName" TEXT,"closedAt" TIMESTAMPTZ,"cashSales" NUMERIC(14,2) NOT NULL DEFAULT 0,
        "cardSales" NUMERIC(14,2) NOT NULL DEFAULT 0,"eftposTotal" NUMERIC(14,2) NOT NULL DEFAULT 0,"cardVariance" NUMERIC(14,2) NOT NULL DEFAULT 0,
        "duplicateReviewJson" JSONB NOT NULL DEFAULT '[]'::jsonb,"expenses" NUMERIC(14,2) NOT NULL DEFAULT 0,"closingDrawer" NUMERIC(14,2),
        "closingCustody" NUMERIC(14,2),"closingCoins" NUMERIC(14,2),"closingSafe" NUMERIC(14,2),"expectedOperational" NUMERIC(14,2),
        "actualOperational" NUMERIC(14,2),"variance" NUMERIC(14,2),"nextOpeningTotal" NUMERIC(14,2),"closingNote" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      const shifts=[
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "openedByName" TEXT`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "closedByName" TEXT`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "expectedOpeningOperational" NUMERIC(14,2) NOT NULL DEFAULT 0`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "openingVariance" NUMERIC(14,2) NOT NULL DEFAULT 0`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "eftposTotal" NUMERIC(14,2) NOT NULL DEFAULT 0`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "cardVariance" NUMERIC(14,2) NOT NULL DEFAULT 0`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "closeReconciliationStatus" TEXT`,
        `ALTER TABLE "CashShiftSession" ALTER COLUMN "eftposTotal" DROP NOT NULL, ALTER COLUMN "cardVariance" DROP NOT NULL`,
        `ALTER TABLE "CashShiftSession" ADD COLUMN IF NOT EXISTS "duplicateReviewJson" JSONB NOT NULL DEFAULT '[]'::jsonb`
      ];
      for(const sql of shifts)await prisma.$executeRawUnsafe(sql);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreTransaction" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"sessionId" TEXT,"type" TEXT NOT NULL,"amount" NUMERIC(14,2) NOT NULL,
        "description" TEXT,"supplierName" TEXT,"subtractFromShift" BOOLEAN NOT NULL DEFAULT false,"actorId" TEXT NOT NULL,"actorName" TEXT NOT NULL,
        "occurredAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"reversedAt" TIMESTAMPTZ,"reversedBy" TEXT,
        "reversedByName" TEXT,"reversalReason" TEXT)`);
      const tx=[
        `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "subtractFromShift" BOOLEAN NOT NULL DEFAULT false`,
        `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "supplierId" TEXT`,
        `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentData" TEXT`,
        `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "attachmentFilename" TEXT`,
        `ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "sourceType" TEXT`,
        `CREATE INDEX IF NOT EXISTS "StoreTransaction_session_idx" ON "StoreTransaction" ("sessionId","occurredAt" DESC)`
      ];
      await runSchemaBootstrap(prisma,tx,{lockTimeout:"3s"});
    })().catch(error=>{schemaPromise=undefined;throw error});
  }
  return schemaPromise;
}
function requireOwner(req,res,next){
  if(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role))return res.status(403).json({error:"Η πλήρης διαχείριση βαρδιών είναι διαθέσιμη μόνο σε Super Admin, Ιδιοκτήτη, Admin ή Manager."});
  next();
}
function range(query){
  const now=new Date();const from=query.from?greeceRangeDate(query.from):greeceMonthStart(now);const to=query.to?greeceRangeDate(query.to,true):now;
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>to){const error=new Error("Μη έγκυρο διάστημα ημερομηνιών.");error.status=400;throw error}return {from,to};
}
async function assertStore(companyId,storeId,{db=prisma}={}){if(!storeId)return null;const store=await db.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true,name:true}});if(!store){const error=new Error("Δεν βρέθηκε το κατάστημα.");error.status=404;throw error}return store}

const delegatedForceClose=req=>req.user?.staffAccess===true&&req.user.tokenType==="BACKOFFICE_USER"&&req.staffGrant?.capability==="shifts.force-close"&&Boolean(req.user.storeId);
const delegatedClosingCount=req=>req.user?.staffAccess===true&&req.user.tokenType==="BACKOFFICE_USER"&&req.staffGrant?.capability==="shifts.closing-count"&&Boolean(req.user.storeId);
router.use((req,res,next)=>{
  if(delegatedForceClose(req)&&req.method==="POST"&&/^\/[^/]+\/force-close$/.test(req.path))return next();
  if(delegatedClosingCount(req)){
    if(req.method==="GET"&&/^\/[^/]+\/detail$/.test(req.path))return next();
    if(req.method==="POST"&&/^\/[^/]+\/closing-count$/.test(req.path))return next();
  }
  return requireOwner(req,res,next);
});
export async function readOwnerShiftReport(scopeCompanyId,rawQuery,{db=prisma}={}){
 const prisma=db;const query=querySchema.parse(rawQuery||{}),{from,to}=range(query),companyId=scopeCompanyId,storeId=query.storeId||null,status=query.status,q=query.q||null;
    await assertStore(companyId,storeId,{db:prisma});
    const stores=await prisma.store.findMany({where:{companyId,active:true},select:{id:true,name:true},orderBy:{name:"asc"}});
    const rows=await prisma.$queryRaw`
      SELECT s.*,st."name" AS "storeName",
        EXTRACT(EPOCH FROM (COALESCE(s."closedAt",NOW())-s."openedAt"))/60 AS "durationMinutes",
        COUNT(t."id") FILTER (WHERE t."reversedAt" IS NULL)::int AS "transactionCount",
        COUNT(t."id") FILTER (WHERE t."reversedAt" IS NOT NULL)::int AS "reversedCount",
        COALESCE(SUM(t."amount") FILTER (WHERE t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL),0) AS "recordedSupplierPayments",
        COALESCE(SUM(t."amount") FILTER (WHERE t."type"='OTHER_EXPENSE' AND t."reversedAt" IS NULL),0) AS "recordedOtherExpenses",
        COALESCE(SUM(t."amount") FILTER (WHERE t."type"='SUPPLIER_PAYMENT' AND t."subtractFromShift"=true AND t."reversedAt" IS NULL),0) AS "deductedSupplierPayments",
        COALESCE(SUM(t."amount") FILTER (WHERE t."type"='OTHER_EXPENSE' AND t."subtractFromShift"=true AND t."reversedAt" IS NULL),0) AS "deductedOtherExpenses",
        COALESCE(SUM(t."amount") FILTER (WHERE t."type"='PERCENTAGES' AND t."reversedAt" IS NULL),0) AS "percentages"
      FROM "CashShiftSession" s
      JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
      LEFT JOIN "StoreTransaction" t ON t."sessionId"=s."id" AND t."companyId"=s."companyId" AND t."storeId"=s."storeId"
      WHERE s."companyId"=${companyId}
        AND COALESCE(s."closedAt",NOW())>=${from} AND s."openedAt"<=${to}
        AND (${storeId}::text IS NULL OR s."storeId"=${storeId})
        AND (${status}='ALL' OR s."status"=${status})
        AND (${q}::text IS NULL OR COALESCE(s."openedByName",'') ILIKE ${q?`%${q}%`:null} OR COALESCE(s."closedByName",'') ILIKE ${q?`%${q}%`:null} OR COALESCE(s."shiftLabel",'') ILIKE ${q?`%${q}%`:null} OR st."name" ILIKE ${q?`%${q}%`:null})
      GROUP BY s."id",st."name"
      ORDER BY s."openedAt" DESC
      LIMIT 1500
    `;
    const shifts=rows.map(normalizeShift);
    const summary=shifts.reduce((a,row)=>{a.count++;if(awaitingCount(row)){a.awaitingCount++;a.alerts++;}if(row.status==="OPEN")a.open++;else a.closed++;a.cashSales+=n(row.cashSales);a.cardSales+=n(row.cardSales);a.eftpos+=n(row.eftposTotal);a.expenses+=n(row.expenses);a.variance+=n(row.variance);a.openingVariance+=n(row.openingVariance);a.cardVariance+=n(row.cardVariance);a.alerts+=(Math.abs(n(row.variance))>.009?1:0)+(Math.abs(n(row.openingVariance))>.009?1:0)+(Math.abs(n(row.cardVariance))>.009?1:0)+n(row.reversedCount);return a},{count:0,open:0,closed:0,awaitingCount:0,cashSales:0,cardSales:0,eftpos:0,expenses:0,variance:0,openingVariance:0,cardVariance:0,alerts:0});
    if(summary.awaitingCount)summary.variance=null;
    if(shifts.some(row=>row.status==="CLOSED"&&row.eftposTotal===null))summary.eftpos=null;
    if(shifts.some(row=>row.status==="CLOSED"&&row.cardVariance===null))summary.cardVariance=null;
    if(shifts.some(row=>row.openingOperational!==null&&row.openingVariance===null))summary.openingVariance=null;
    return ({generatedAt:new Date().toISOString(),from,to,stores,summary,shifts});

}
router.get("/report",async(req,res,next)=>{try{await ensureSchema();res.json(await readOwnerShiftReport(req.user.companyId,req.query||{}))}catch(error){next(error)}});

export async function readOwnerShiftDetail(scopeCompanyId,sessionId,{db=prisma}={}){
 const prisma=db;const companyId=scopeCompanyId;
    const shiftRows=await prisma.$queryRaw`
      SELECT s.*,st."name" AS "storeName",EXTRACT(EPOCH FROM (COALESCE(s."closedAt",NOW())-s."openedAt"))/60 AS "durationMinutes"
      FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
      WHERE s."id"=${sessionId} AND s."companyId"=${companyId} LIMIT 1
    `;
    const shift=shiftRows[0]?normalizeShift(shiftRows[0]):null;if(!shift)throw Object.assign(new Error("Δεν βρέθηκε η βάρδια."),{status:404});
    // A time window can overlap another terminal's shift. Resolve each sale's
    // original session instead; mixed payment rows must not multiply sales.
    // Conflicting valid session evidence is excluded rather than guessed.
    const selectedSales=await prisma.$queryRaw`
      WITH ledger_tokens AS MATERIALIZED (
        SELECT token."saleId",t."sessionId",t."description"
        FROM "StoreTransaction" t
        JOIN "CashShiftSession" sh ON sh."id"=t."sessionId" AND sh."companyId"=t."companyId" AND sh."storeId"=t."storeId"
        CROSS JOIN LATERAL unnest(regexp_split_to_array(COALESCE(t."description",''),'[^[:alnum:]_-]+')) AS token("saleId")
        WHERE t."companyId"=${companyId} AND t."storeId"=${shift.storeId}
      ), evidence AS (
        SELECT token."saleId",token."sessionId" FROM ledger_tokens token
        WHERE COALESCE(token."description",'') NOT LIKE ('%αρχική '||token."saleId"||'%')
          AND COALESCE(token."description",'') NOT LIKE ('%αρχική πώληση '||token."saleId"||'%')
        UNION ALL
        SELECT a."details"->>'saleId',a."details"->>'sessionId'
        FROM "StoreOperatorAudit" a
        JOIN "CashShiftSession" sh ON sh."id"=a."details"->>'sessionId' AND sh."companyId"=a."companyId" AND sh."storeId"=a."storeId"
        WHERE a."companyId"=${companyId} AND a."storeId"=${shift.storeId} AND a."eventType"='POS_SALE_COMPLETED'
      ), unique_sessions AS (
        SELECT evidence."saleId" FROM evidence GROUP BY evidence."saleId"
        HAVING COUNT(DISTINCT evidence."sessionId")=1 AND MIN(evidence."sessionId")=${shift.id}
      )
      SELECT s."id" FROM "Sale" s
      JOIN unique_sessions evidence ON evidence."saleId"=s."id"
      WHERE s."companyId"=${companyId} AND s."storeId"=${shift.storeId} AND s."status"='COMPLETED'
    `;
    const saleIds=selectedSales.map(row=>row.id);
    const [transactionsRaw,categoriesRaw,paymentsRaw,salesRaw]=await Promise.all([
      prisma.$queryRaw`
        SELECT t."id",t."type",t."amount",t."description",t."supplierId",t."supplierName",t."subtractFromShift",t."actorId",t."actorName",t."occurredAt",t."createdAt",
          t."reversedAt",t."reversedBy",t."reversedByName",t."reversalReason",t."sourceType",(t."attachmentData" IS NOT NULL) AS "hasAttachment",t."attachmentFilename",
          COALESCE((SELECT json_agg(json_build_object('id',l."id",'productId',l."productId",'description',l."description",'quantity',l."quantity",'unitPrice',l."unitPrice",'lineTotal',l."lineTotal") ORDER BY l."createdAt",l."id")
            FROM "Sale" sale JOIN "SaleLine" l ON l."saleId"=sale."id"
            WHERE sale."companyId"=t."companyId" AND sale."storeId"=t."storeId" AND COALESCE(t."description",'') LIKE ('%'||sale."id"||'%')),'[]'::json) AS "saleLines"
        FROM "StoreTransaction" t WHERE t."companyId"=${companyId} AND t."storeId"=${shift.storeId} AND t."sessionId"=${shift.id} ORDER BY t."occurredAt" ASC
      `,
      prisma.$queryRaw`
        SELECT COALESCE(pc."name",'Χωρίς κατηγορία') AS category,COALESCE(SUM(l."quantity"),0) AS quantity,COALESCE(SUM(l."lineTotal"),0) AS revenue,COUNT(DISTINCT s."id")::int AS sales
        FROM "Sale" s JOIN "SaleLine" l ON l."saleId"=s."id" LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=s."companyId" LEFT JOIN "ProductCategory" pc ON pc."id"=p."categoryId" AND pc."companyId"=s."companyId"
        WHERE s."companyId"=${companyId} AND s."storeId"=${shift.storeId} AND s."status"='COMPLETED' AND s."id"=ANY(${saleIds}::text[])
        GROUP BY COALESCE(pc."name",'Χωρίς κατηγορία') ORDER BY revenue DESC
      `,
      prisma.$queryRaw`
        SELECT p."method",COALESCE(SUM(p."amount"),0) AS amount,COUNT(*)::int AS count
        FROM "Payment" p JOIN "Sale" s ON s."id"=p."saleId"
        WHERE s."companyId"=${companyId} AND s."storeId"=${shift.storeId} AND s."status"='COMPLETED' AND s."id"=ANY(${saleIds}::text[])
        GROUP BY p."method" ORDER BY amount DESC
      `,
      prisma.$queryRaw`
        SELECT COUNT(*)::int AS count,COALESCE(SUM("total"),0) AS total,COALESCE(AVG("total"),0) AS average,MIN("occurredAt") AS "firstAt",MAX("occurredAt") AS "lastAt"
        FROM "Sale" WHERE "companyId"=${companyId} AND "storeId"=${shift.storeId} AND "status"='COMPLETED' AND "id"=ANY(${saleIds}::text[])
      `
    ]);
    const transactions=transactionsRaw.map(normalizeTx),active=transactions.filter(row=>!row.reversedAt),sum=(type,onlyDeducted=false)=>active.filter(row=>row.type===type&&(!onlyDeducted||row.subtractFromShift)).reduce((s,row)=>s+n(row.amount),0);
    const recordedSupplierPayments=sum("SUPPLIER_PAYMENT"),recordedOtherExpenses=sum("OTHER_EXPENSE"),deductedSupplierPayments=sum("SUPPLIER_PAYMENT",true),deductedOtherExpenses=sum("OTHER_EXPENSE",true),percentages=sum("PERCENTAGES");
    const categories=categoriesRaw.map(row=>({...row,quantity:n(row.quantity),revenue:n(row.revenue),sales:n(row.sales)})),paymentMethods=paymentsRaw.map(row=>({...row,amount:n(row.amount),count:n(row.count)})),sales={count:n(salesRaw[0]?.count),total:n(salesRaw[0]?.total),average:n(salesRaw[0]?.average),firstAt:salesRaw[0]?.firstAt||null,lastAt:salesRaw[0]?.lastAt||null};
    const closeAmount=key=>awaitingCount(shift)||shift.closeReconciliationStatus==="COUNTED"?shift[key]:n(shift[key]);
    const difference={
      expectedOpening:shift.expectedOpeningOperational,declaredOpening:n(shift.openingOperational),openingVariance:shift.openingVariance,openingDrawer:n(shift.openingDrawer),openingCustody:n(shift.openingCustody),openingCoins:n(shift.openingCoins),openingSafe:n(shift.openingSafe),
      cashSales:n(shift.cashSales),cardSales:n(shift.cardSales),eftposTotal:closeAmount("eftposTotal"),cardVariance:closeAmount("cardVariance"),recordedSupplierPayments,recordedOtherExpenses,deductedSupplierPayments,deductedOtherExpenses,percentages,
      expectedOperational:n(shift.expectedOperational),actualOperational:closeAmount("actualOperational"),closingDrawer:closeAmount("closingDrawer"),closingCustody:closeAmount("closingCustody"),closingCoins:closeAmount("closingCoins"),closingSafe:closeAmount("closingSafe"),variance:closeAmount("variance"),nextOpeningTotal:closeAmount("nextOpeningTotal"),
      formula:"Διαφορά = Πραγματικό λειτουργικό κλείσιμο − Αναμενόμενο λειτουργικό κλείσιμο"
    };
    const alerts=[];if(awaitingCount(shift))alerts.push({kind:"AWAITING_COUNT",amount:null,label:"Εκκρεμεί καταμέτρηση"});if(Math.abs(difference.openingVariance)>.009)alerts.push({kind:"OPENING_VARIANCE",amount:difference.openingVariance,label:"Διαφορά έναρξης"});if(Math.abs(difference.cardVariance)>.009)alerts.push({kind:"CARD_VARIANCE",amount:difference.cardVariance,label:"Διαφορά Καρτών − EFTPOS"});if(Math.abs(difference.variance)>.009)alerts.push({kind:"CLOSING_VARIANCE",amount:difference.variance,label:"Διαφορά κλεισίματος"});for(const row of transactions.filter(row=>row.reversedAt))alerts.push({kind:"REVERSAL",amount:n(row.amount),label:`Αντιλογισμός: ${row.auditDescription||row.description||row.type}`,transactionId:row.id});for(const item of shift.duplicateReview||[])alerts.push({kind:"DUPLICATE_REVIEW",amount:n(item.total),label:"Πιθανή διαδοχική ίδια πώληση για έλεγχο",detail:item});
    return ({shift,transactions,categories,paymentMethods,sales,difference,alerts,sourceStatus:{vatFiscal:false,note:"Η ανάλυση Τμήματος ΦΠΑ παραμένει κλειδωμένη μέχρι πραγματική φορολογική πηγή/Connector."}});

}
router.get("/:sessionId/detail",async(req,res,next)=>{
  try{
    await ensureSchema();
    if(delegatedClosingCount(req)){
      const {companyId,storeId}=req.user;
      await requireStaffAction(prisma,req,storeId,"shifts.closing-count");
      const [row]=await prisma.$queryRaw`SELECT s."id",s."storeId",s."status",s."closeReconciliationStatus",st."name"
        FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
        WHERE s."id"=${req.params.sessionId} AND s."companyId"=${companyId} AND s."storeId"=${storeId}
        LIMIT 1`;
      if(!row)return res.status(404).json({error:"Δεν βρέθηκε η βάρδια στο επιλεγμένο κατάστημα."});
      const shift={id:row.id,storeId:row.storeId,closeReconciliationStatus:row.closeReconciliationStatus};
      const countEntry=awaitingCount(row)?{requiresEftpos:(await readCashControlRule(prisma,{id:storeId,companyId,name:row.name})).posEftposEnabled}:null;
      await requireStaffAction(prisma,req,storeId,"shifts.closing-count");
      return res.set("Cache-Control","private, no-store").json({shift,countEntry});
    }
    const detail=await readOwnerShiftDetail(req.user.companyId,req.params.sessionId);
    if(canEnterClosingCount(req.user)&&awaitingCount(detail.shift)){
      const store={id:detail.shift.storeId,companyId:req.user.companyId,name:detail.shift.storeName};
      detail.countEntry={requiresEftpos:(await readCashControlRule(prisma,store)).posEftposEnabled};
    }
    res.json(detail);
  }catch(error){if(error.status===404)return res.status(404).json({error:error.message});next(error)}
});

router.post("/:sessionId/force-close",async(req,res,next)=>{
  try{
    await ensureSchema();
    const canForceClose=req.user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER"].includes(req.user?.role);
    const delegated=delegatedForceClose(req);
    if(!canForceClose&&!delegated)return res.status(403).json({error:"Μόνο ο Super Admin ή ο ιδιοκτήτης μπορεί να κλείσει διοικητικά παλιά ανοικτή βάρδια."});
    const body=z.object({reason:z.string().trim().min(3).max(500)}).parse(req.body||{}),companyId=req.user.companyId,actorName=req.user.fullName||req.user.email||(req.user.role==="OWNER"?"Ιδιοκτήτης":"Super Admin"),actorRole=req.user.role;
    const result=await prisma.$transaction(async tx=>{
      const scopedStore=delegated?req.user.storeId:null;
      if(delegated)await requireStaffAction(tx,req,scopedStore,"shifts.force-close");
      const rows=await tx.$queryRaw`SELECT s.* FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId" WHERE s."id"=${req.params.sessionId} AND s."companyId"=${companyId} AND (${scopedStore}::text IS NULL OR s."storeId"=${scopedStore}) AND s."status"='OPEN' LIMIT 1 FOR UPDATE OF s`;
      const shift=rows[0];if(!shift)return null;
      const ledger=await tx.$queryRaw`SELECT "type","amount","subtractFromShift","reversedAt" FROM "StoreTransaction" WHERE "companyId"=${companyId} AND "storeId"=${shift.storeId} AND "sessionId"=${shift.id}`;
      const active=ledger.filter(row=>!row.reversedAt),sum=(type,predicate=()=>true)=>active.filter(row=>row.type===type&&predicate(row)).reduce((total,row)=>total+n(row.amount),0);
      const cashSales=sum("SALE_CASH")+sum("CUSTOMER_RECEIPT_CASH"),cardSales=sum("SALE_CARD")+sum("SALE_IRIS")+sum("CUSTOMER_RECEIPT_CARD"),transferIn=sum("TRANSFER_AMOUNT"),expenses=sum("SUPPLIER_PAYMENT",row=>row.subtractFromShift)+sum("OTHER_EXPENSE",row=>row.subtractFromShift)+sum("BANK_DEPOSIT",row=>row.subtractFromShift),expected=n(shift.openingOperational)+cashSales+transferIn-sum("TRANSFER_OUT")-expenses;
      const note=`Διοικητικό κλείσιμο ${delegated?"Υπευθύνου":actorRole==="OWNER"?"Ιδιοκτήτη":"Super Admin"} χωρίς φυσική καταμέτρηση · ${body.reason}`;
      const closed=await tx.$queryRaw`UPDATE "CashShiftSession" SET "status"='CLOSED',"closedBy"=${req.user.id},"closedByName"=${actorName},"closedAt"=NOW(),"cashSales"=${cashSales},"cardSales"=${cardSales},"eftposTotal"=NULL,"cardVariance"=NULL,"expenses"=${expenses},"closingDrawer"=NULL,"closingCustody"=NULL,"closingCoins"=NULL,"closingSafe"=NULL,"expectedOperational"=${expected},"actualOperational"=NULL,"variance"=NULL,"nextOpeningTotal"=NULL,"closeReconciliationStatus"='AWAITING_COUNT',"closingNote"=${note},"updatedAt"=NOW() WHERE "id"=${shift.id} AND "companyId"=${companyId} AND "status"='OPEN' RETURNING *`;
      if(!closed[0])return null;
      await tx.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${companyId},${shift.storeId},${null},${req.user.id},'SHIFT_FORCE_CLOSED_BY_MANAGEMENT',${JSON.stringify({sessionId:shift.id,terminalPos:shift.terminalPos,shiftLabel:shift.shiftLabel,openedAt:shift.openedAt,reason:body.reason,actorRole,physicalCount:false,expectedOperational:expected,cashSales,cardSales,expenses})}::jsonb)`;
      return closed[0];
    });
    if(!result)return res.status(409).json({error:"Η βάρδια έχει ήδη κλείσει ή δεν είναι πλέον ενεργή."});
    res.json({ok:true,shift:normalizeShift(result),administrativeClose:true,physicalCount:false});
  }catch(error){if(error?.name==="ZodError")return res.status(400).json({error:"Γράψε αιτιολογία τουλάχιστον 3 χαρακτήρων."});next(error)}
});

const canEnterClosingCount=user=>user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER"].includes(user?.role);
const physicalAmount=z.preprocess(value=>declaredEftpos(value)??NaN,z.number().finite().refine(value=>Math.abs(value*100-Math.round(value*100))<0.0001));
const closingCountSchema=z.object({
  storeId:z.string().trim().min(1).max(180),
  drawer:physicalAmount,custody:physicalAmount,coins:physicalAmount,safe:physicalAmount,
  eftposTotal:physicalAmount.optional(),note:z.string().trim().min(3).max(500)
}).strict();
const roundToCents=value=>Math.round(value*100)/100;
const countError=(status,message)=>Object.assign(new Error(message),{status});

const countPermissionDenied=()=>countError(403,"Απαιτείται δικαίωμα καταχώρισης εκκρεμούς καταμέτρησης.");

export async function recordPendingClosingCount(db,user,sessionId,input,{verify}={}){
  const delegated=user?.staffAccess===true&&user.tokenType==="BACKOFFICE_USER"&&Boolean(user.storeId)&&typeof verify==="function";
  if((!canEnterClosingCount(user)&&!delegated)||!user?.companyId||!user.id)throw countPermissionDenied();
  const body=closingCountSchema.parse(input);
  if(delegated&&user.storeId!==body.storeId)throw countPermissionDenied();
  return db.$transaction(async tx=>{
    const companyId=user.companyId;
    if(delegated)await verify(tx,body.storeId);
    const rows=await tx.$queryRaw`SELECT s.*,st."name" AS "storeName"
      FROM "CashShiftSession" s JOIN "Store" st ON st."id"=s."storeId" AND st."companyId"=s."companyId"
      WHERE s."id"=${sessionId} AND s."companyId"=${companyId} AND s."storeId"=${body.storeId}
      LIMIT 1 FOR UPDATE OF s`;
    const shift=rows[0];
    if(!shift)throw countError(404,"Δεν βρέθηκε η βάρδια στο επιλεγμένο κατάστημα.");
    if(!awaitingCount(shift)||!shift.closedAt||shift.expectedOperational==null||shift.cardSales==null){
      throw countError(409,"Η βάρδια δεν έχει εκκρεμή καταμέτρηση ή λείπουν τα ποσά του κλεισίματος.");
    }
    const rule=await readCashControlRule(tx,{id:shift.storeId,companyId,name:shift.storeName});
    if(rule.posEftposEnabled&&body.eftposTotal===undefined){
      throw countError(400,"Καταχώρισε το ποσό EFTPOS της κλεισμένης βάρδιας.");
    }
    const eftposTotal=body.eftposTotal??null;
    const actual=roundToCents(body.drawer+body.custody+body.coins);
    const variance=roundToCents(actual-n(shift.expectedOperational));
    const cardVariance=eftposTotal===null?null:roundToCents(n(shift.cardSales)-eftposTotal);
    const updated=await tx.$queryRaw`UPDATE "CashShiftSession"
      SET "closingDrawer"=${body.drawer},"closingCustody"=${body.custody},"closingCoins"=${body.coins},
          "closingSafe"=${body.safe},"actualOperational"=${actual},"variance"=${variance},
          "nextOpeningTotal"=${actual},"eftposTotal"=${eftposTotal},"cardVariance"=${cardVariance},
          "closeReconciliationStatus"='COUNTED',"updatedAt"=NOW()
      WHERE "id"=${shift.id} AND "companyId"=${companyId} AND "storeId"=${shift.storeId}
        AND "status"='CLOSED' AND "closeReconciliationStatus"='AWAITING_COUNT' RETURNING *`;
    if(!updated[0])throw countError(409,"Η βάρδια δεν έχει πλέον εκκρεμή καταμέτρηση.");
    const details=JSON.stringify({
      sessionId:shift.id,terminalPos:shift.terminalPos,closedAt:shift.closedAt,actorRole:user.role,
      note:body.note,drawer:body.drawer,custody:body.custody,coins:body.coins,safe:body.safe,
      expectedOperational:n(shift.expectedOperational),actualOperational:actual,variance,eftposTotal,cardVariance
    });
    await tx.$executeRaw`INSERT INTO "StoreOperatorAudit"
      ("id","companyId","storeId","operatorId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${shift.storeId},${null},${user.id},'SHIFT_CLOSING_COUNT_RECORDED',${details}::jsonb)`;
    return normalizeShift(updated[0]);
  });
}

router.post("/:sessionId/closing-count",async(req,res,next)=>{
  try{
    const delegated=delegatedClosingCount(req);
    if(!canEnterClosingCount(req.user)&&!delegated)throw countPermissionDenied();
    await ensureSchema();
    const verify=delegated?(tx,storeId)=>requireStaffAction(tx,req,storeId,"shifts.closing-count"):undefined;
    const shift=await recordPendingClosingCount(prisma,req.user,req.params.sessionId,req.body||{},{verify});
    const result=delegated?{id:shift.id,storeId:shift.storeId,closeReconciliationStatus:shift.closeReconciliationStatus}:shift;
    res.json({ok:true,shift:result});
  }catch(error){
    if(error?.name==="ZodError")return res.status(400).json({error:"Συμπλήρωσε τα τέσσερα ποσά καταμέτρησης και την αιτιολογία."});
    if(error?.status)return res.status(error.status).json({error:error.message});
    next(error);
  }
});

export default router;
