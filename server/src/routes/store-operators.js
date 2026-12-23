import {readTillBinding} from '../lib/till-binding.js';
import {chatAccessRevoked} from "../chat-access.mjs";
import {assertPosShiftOwner} from "../lib/pos-shift-owner.js";
import {issueChatOperatorSession} from "../chat-operator-auth.mjs";
import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { auth } from "../middleware/auth.js";
import {createLegacyWorkCardCode,createWorkCardCode,normalizeWorkCard} from "../workforce-card-code.js";
import {lockWorkforcePosOwner,workforcePosPin} from "../services/workforce-pos-account.js";

import {casualName,casualOperatorExpired,casualPhone,expiredCasualOperators,isCasualOperator,startCasualOperator} from "../services/casual-shift.js";
import {sendEmail} from "../services/mail.js";

const router=Router();
let tablesPromise;

const tableStatements=[
  `CREATE TABLE IF NOT EXISTS "StoreOperatorCredential" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "pinHash" TEXT,
    "cardCodeHash" TEXT,
    "cardCodeLast4" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT TRUE,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lastLoginAt" TIMESTAMPTZ,
    UNIQUE ("storeId","employeeId")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "StoreOperatorCredential_card_hash_idx"
   ON "StoreOperatorCredential" ("cardCodeHash") WHERE "cardCodeHash" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "StoreOperatorCredential_store_active_idx"
   ON "StoreOperatorCredential" ("storeId","active")`,
  `CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "operatorId" TEXT,
    "actorId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS "StoreOperatorAudit_store_created_idx"
   ON "StoreOperatorAudit" ("storeId","createdAt" DESC)`,
  `CREATE TABLE IF NOT EXISTS "StoreOperatorLoginGuard" (
    "id" TEXT PRIMARY KEY,
    "storeId" TEXT NOT NULL,
    "subjectKey" TEXT NOT NULL,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "windowStartedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lockedUntil" TIMESTAMPTZ,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("storeId","subjectKey")
  )`,
  `CREATE INDEX IF NOT EXISTS "StoreOperatorLoginGuard_lock_idx"
   ON "StoreOperatorLoginGuard" ("storeId","lockedUntil")`,
  `CREATE TABLE IF NOT EXISTS "StoreOperatorSession" (
    "id" TEXT PRIMARY KEY,
    "operatorId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalPos" TEXT,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "lastSeenAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "expiresAt" TIMESTAMPTZ NOT NULL,
    "revokedAt" TIMESTAMPTZ,
    "userAgent" TEXT,
    "ipAddress" TEXT
  )`,
  // Skip the ALTER entirely when ready: even IF NOT EXISTS requires an exclusive table lock.
  `DO $$
   BEGIN
     IF NOT EXISTS (
       SELECT 1 FROM pg_catalog.pg_attribute
       WHERE attrelid = to_regclass('"StoreOperatorSession"')
         AND attname = 'terminalPos' AND NOT attisdropped
     ) THEN
       ALTER TABLE "StoreOperatorSession" ADD COLUMN IF NOT EXISTS "terminalPos" TEXT;
     END IF;
   END $$`,
  `CREATE INDEX IF NOT EXISTS "StoreOperatorSession_operator_active_idx"
   ON "StoreOperatorSession" ("operatorId","expiresAt") WHERE "revokedAt" IS NULL`,
  `CREATE INDEX IF NOT EXISTS "StoreOperatorSession_expiry_idx"
   ON "StoreOperatorSession" ("expiresAt")`,
  `CREATE TABLE IF NOT EXISTS "StoreInstallationTerminal" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "terminalPos" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "tokenHash" TEXT,
    "tokenExpiresAt" TIMESTAMPTZ,
    "active" BOOLEAN NOT NULL DEFAULT TRUE,
    "activatedAt" TIMESTAMPTZ,
    "lastSeenAt" TIMESTAMPTZ,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE ("storeId","terminalPos")
  )`,
  `CREATE INDEX IF NOT EXISTS "StoreInstallationTerminal_store_active_idx"
   ON "StoreInstallationTerminal" ("storeId","active")`
];

async function ensureTables(){
  if(!tablesPromise){
    tablesPromise=(async()=>{
      for(const sql of tableStatements)await prisma.$executeRawUnsafe(sql);
    })().catch(error=>{tablesPromise=undefined;throw error});
  }
  return tablesPromise;
}

function route(handler){
  return async(req,res)=>{
    try{
      await ensureTables();
      await handler(req,res);
    }catch(error){
      console.error("Store Operator Login:",error);
      if(error?.name==="ZodError")return res.status(400).json({error:"Ελέγξτε τα στοιχεία εισόδου.",details:error.issues});
      if(error?.code==="P2010"||error?.code==="23505"||String(error?.message||"").includes("unique constraint")){
        return res.status(409).json({error:"Η κάρτα χρησιμοποιείται ήδη από άλλον εργαζόμενο."});
      }
      const clientStatus=Number.isInteger(error?.status)&&error.status>=400&&error.status<500?error.status:null;
      const publicError=error?.publicMessage||(clientStatus?error?.message:null)||"Παρουσιάστηκε προσωρινό σφάλμα. Δοκιμάστε ξανά.";
      return res.status(clientStatus||500).json({error:publicError});
    }
  };
}

function requireAdmin(req,res,next){
  if(!["OWNER","ADMIN"].includes(req.user?.role))return res.status(403).json({error:"Απαιτείται δικαίωμα ιδιοκτήτη ή διαχειριστή."});
  next();
}

function normalizeCard(value){
  return normalizeWorkCard(value);
}
function cardHash(value){
  return crypto.createHash("sha256").update(normalizeCard(value)).digest("hex");
}
function activationHash(value){
  return crypto.createHash("sha256").update(String(value||"")).digest("hex");
}
function loginSubject(kind,value){
  return `${kind}:${crypto.createHash("sha256").update(String(value||"")).digest("hex")}`;
}
async function assertLoginAllowed(storeId,subjectKey){
  const rows=await prisma.$queryRaw`
    SELECT "lockedUntil" FROM "StoreOperatorLoginGuard"
    WHERE "storeId"=${storeId} AND "subjectKey"=${subjectKey} LIMIT 1
  `;
  if(rows[0]?.lockedUntil&&new Date(rows[0].lockedUntil).getTime()>Date.now()){
    const error=new Error("Πολλές αποτυχημένες προσπάθειες. Δοκιμάστε ξανά σε 15 λεπτά.");
    error.status=429;
    throw error;
  }
}
async function recordLoginFailure(storeId,subjectKey){
  const lockUntil=new Date(Date.now()+15*60*1000);
  await prisma.$executeRaw`
    INSERT INTO "StoreOperatorLoginGuard"
      ("id","storeId","subjectKey","failedCount","windowStartedAt","lockedUntil","updatedAt")
    VALUES (${crypto.randomUUID()},${storeId},${subjectKey},1,NOW(),NULL,NOW())
    ON CONFLICT ("storeId","subjectKey") DO UPDATE SET
      "failedCount"=CASE
        WHEN "StoreOperatorLoginGuard"."windowStartedAt"<NOW()-INTERVAL '15 minutes' THEN 1
        ELSE "StoreOperatorLoginGuard"."failedCount"+1
      END,
      "windowStartedAt"=CASE
        WHEN "StoreOperatorLoginGuard"."windowStartedAt"<NOW()-INTERVAL '15 minutes' THEN NOW()
        ELSE "StoreOperatorLoginGuard"."windowStartedAt"
      END,
      "lockedUntil"=CASE
        WHEN "StoreOperatorLoginGuard"."windowStartedAt">=NOW()-INTERVAL '15 minutes'
          AND "StoreOperatorLoginGuard"."failedCount"+1>=5 THEN ${lockUntil}
        ELSE NULL
      END,
      "updatedAt"=NOW()
  `;
}
async function clearLoginFailures(storeId,subjectKey){
  await prisma.$executeRaw`
    DELETE FROM "StoreOperatorLoginGuard"
    WHERE "storeId"=${storeId} AND "subjectKey"=${subjectKey}
  `;
}
function last4(value){
  const normalized=normalizeCard(value);
  return normalized.slice(-4)||null;
}
function operatorToken(row,sessionId){
  const permissions=operatorPermissions(row.role);
  return jwt.sign({
    id:row.id,
    operatorId:row.id,
    employeeId:row.employeeId,
    companyId:row.companyId,
    storeId:row.storeId,
    role:row.role,
    fullName:row.displayName,
    tokenType:"STORE_OPERATOR",
    operatorSessionId:sessionId,
    terminalId:row.terminalId||null,
    terminalPos:row.terminalPos||row.terminalpos||null,
    permissions
  },process.env.JWT_SECRET,{expiresIn:"12h"});
}
function mobileEmployeeToken(row){
  return jwt.sign({id:row.id,operatorId:row.id,employeeId:row.employeeId,companyId:row.companyId,storeId:row.storeId,role:row.role,fullName:row.displayName,tokenType:"WORKFORCE_MOBILE",permissions:["WORK_CARD_SELF"]},process.env.JWT_SECRET,{expiresIn:"12h"});
}

async function createOperatorSession(req,row,expectedPinHash){
  row.terminalPos=String(row.terminalPos||"MAIN").trim().toUpperCase()||"MAIN";
  const sessionId=crypto.randomUUID();
  const expiresAt=new Date(Date.now()+12*60*60*1000);
  await prisma.$transaction(async tx=>{
    // Serialize different operators entering the same terminal, including before shift opening.
    const terminalLock=JSON.stringify(["POS_OPERATOR",row.companyId,row.storeId,row.terminalPos]);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${terminalLock},0))::text AS locked`;
    await assertPosShiftOwner(tx,{companyId:row.companyId,storeId:row.storeId,operatorId:row.id,terminalPos:row.terminalPos});
    await lockWorkforcePosOwner(tx,row);
    // Serialize logins for this operator: two concurrent POS requests must not both pass the check.
    const [credential]=await tx.$queryRaw`
      SELECT "id","pinHash" FROM "StoreOperatorCredential" WHERE "id"=${row.id}
        AND "companyId"=${row.companyId} AND "storeId"=${row.storeId} AND "active"=TRUE FOR UPDATE`;
    const identity=credential?await workforcePosPin(tx,{...row,pinHash:credential.pinHash}):null;
    if(identity?.allowed&&expectedPinHash!==undefined&&identity.pinHash!==expectedPinHash){
      const error=new Error("Το PIN άλλαξε. Χρησιμοποίησε το νέο PIN.");
      error.status=401;
      error.code="STORE_OPERATOR_PIN_CHANGED";
      throw error;
    }
    const [profile]=credential?await tx.$queryRaw`
      SELECT "posAccess" FROM "StoreOperatorProfile"
      WHERE "companyId"=${row.companyId} AND "storeId"=${row.storeId} AND "employeeId"=${row.employeeId}`:[];
    if(!credential||!identity?.allowed||profile?.posAccess===false){
      const error=new Error("Η πρόσβαση POS του χειριστή δεν είναι ενεργή.");
      error.status=403;error.code="STORE_OPERATOR_POS_ACCESS_DISABLED";throw error;
    }
    const other=(await tx.$queryRaw`
      SELECT "terminalPos" FROM "StoreOperatorSession"
      WHERE "operatorId"=${row.id} AND "storeId"=${row.storeId}
        AND "revokedAt" IS NULL AND "expiresAt">NOW()
        AND "terminalPos" IS NOT NULL AND "terminalPos"<>${row.terminalPos}
      LIMIT 1
    `)[0];
    if(other){
      const error=new Error(`Ο χειριστής είναι ήδη συνδεδεμένος στο ${other.terminalPos}. Αποσυνδεθείτε εκεί πριν χρησιμοποιήσετε άλλο POS.`);
      error.status=409;
      throw error;
    }
    const occupied=(await tx.$queryRaw`
      SELECT "id" FROM "StoreOperatorSession"
      WHERE "companyId"=${row.companyId} AND "storeId"=${row.storeId}
        AND UPPER(COALESCE(NULLIF(TRIM("terminalPos"),''),'MAIN'))=${row.terminalPos}
        AND "operatorId"<>${row.id} AND "revokedAt" IS NULL AND "expiresAt">NOW()
        AND NOT EXISTS (
          SELECT 1 FROM "CashShiftSession" shift
          WHERE shift."companyId"=${row.companyId} AND shift."storeId"=${row.storeId}
            AND shift."status"='OPEN' AND shift."openedBy"=${row.id}
            AND UPPER(COALESCE(NULLIF(TRIM(shift."terminalPos"),''),'MAIN'))=${row.terminalPos}
        )
      LIMIT 1
    `)[0];
    if(occupied){
      const error=new Error("Στο συγκεκριμένο POS είναι ήδη συνδεδεμένος άλλος χειριστής. Πρέπει πρώτα να αποσυνδεθεί με «Αλλαγή χειριστή».");
      error.status=409;error.code="POS_TERMINAL_OCCUPIED";throw error;
    }
    // A successful reauthentication replaces this operator's older sessions here only.
    // Logout remains exact-session so an old tab cannot disconnect a newer login.
    await tx.$executeRaw`
      UPDATE "StoreOperatorSession" SET "revokedAt"=NOW()
      WHERE "companyId"=${row.companyId} AND "storeId"=${row.storeId} AND "operatorId"=${row.id}
        AND UPPER(COALESCE(NULLIF(TRIM("terminalPos"),''),'MAIN'))=${row.terminalPos}
        AND "revokedAt" IS NULL
    `;
    await tx.$executeRaw`
      INSERT INTO "StoreOperatorSession"
        ("id","operatorId","companyId","storeId","terminalPos","expiresAt","userAgent","ipAddress")
      VALUES (${sessionId},${row.id},${row.companyId},${row.storeId},${row.terminalPos||null},${expiresAt},${req.headers["user-agent"]||null},${req.ip||null})
    `;
  });
  return sessionId;
}
async function assertOperatorTerminalAvailable(operator){
  operator.terminalPos=String(operator.terminalPos||"MAIN").trim().toUpperCase()||"MAIN";
  await assertPosShiftOwner(prisma,{companyId:operator.companyId,storeId:operator.storeId,operatorId:operator.id,terminalPos:operator.terminalPos});
  const active=(await prisma.$queryRaw`SELECT "terminalPos" FROM "CashShiftSession" WHERE "companyId"=${operator.companyId} AND "storeId"=${operator.storeId} AND "openedBy"=${operator.id} AND "status"='OPEN' AND "terminalPos"<>${operator.terminalPos} ORDER BY "openedAt" DESC LIMIT 1`)[0];
  if(active){const error=new Error(`Ο χειριστής έχει ήδη ενεργή βάρδια στο ${active.terminalPos}. Μόνο Super Admin μπορεί να εγκρίνει αλλαγή POS.`);error.status=409;throw error;}
}
function operatorPermissions(role){
  const common=["CASH_CONTROL","ATTENDANCE","STORE_LEDGER"];
  return role==="MANAGER"?[...common,"STORE_LEDGER_REVIEW","TRANSACTION_REVERSAL"]:common;
}
function operatorLogin(operator,operatorSessionId){
  return {
    token:operatorToken(operator,operatorSessionId),
    user:{id:operator.id,employeeId:operator.employeeId,fullName:operator.displayName,role:operator.role,operator:true,permissions:operatorPermissions(operator.role)},
    store:{id:operator.storeId,name:operator.storeName,terminalPos:operator.terminalPos},
    company:{id:operator.companyId,name:operator.companyName}
  };
}
const CASUAL_EXPIRED="Το PIN της έκτακτης βάρδιας έληξε. Για νέα βάρδια πάτησε «Είμαι έκτακτος».";
async function notifyCasualShift(store,operator){
  const owners=await prisma.user.findMany({where:{companyId:store.companyId,role:"OWNER"},select:{email:true}});
  const to=[...new Set([store.responsibleEmail,...owners.map(row=>row.email)].map(value=>String(value||"").trim().toLowerCase()).filter(Boolean))];
  if(!to.length)return;
  const subject=`Έκτακτη βάρδια · ${store.name}`;
  const text=[`Κατάστημα: ${store.name}`,`Εργαζόμενος: ${operator.displayName}`,`Ταμείο: ${operator.terminalPos}`,`Ώρα: ${new Date().toLocaleString("el-GR",{timeZone:"Europe/Athens",hour12:false})}`,"",operator.returning?"Έχει ξαναδουλέψει στο κατάστημα.":"Πρώτη φορά στο κατάστημα. Όρισε την αμοιβή του στη Μισθοδοσία.","Αν δεν τον γνωρίζεις, απενεργοποίησε τον χειριστή από τους Χειριστές POS."].join("\n");
  const safe=text.replace(/[&<>"]/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"})[char]).replace(/\n/g,"<br>");
  await sendEmail({companyId:store.companyId,storeId:store.id,to,subject,text,html:`<div style="font-family:Arial,sans-serif">${safe}</div>`});
}

async function audit({companyId,storeId,operatorId=null,actorId,eventType,details={}}){
  await prisma.$executeRaw`
    INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${companyId},${storeId},${operatorId},${actorId},${eventType},CAST(${JSON.stringify(details)} AS jsonb))
  `;
}
async function activeStore(storeId){
  const store=await prisma.store.findFirst({where:{id:storeId,active:true},include:{company:true}});
  if(!store){const error=new Error("Δεν βρέθηκε ενεργό κατάστημα.");error.status=404;throw error}
  if(!store.company.active){const error=new Error("Η άδεια του καταστήματος είναι σε αναστολή ή έχει λήξει.");error.status=403;throw error}
  return store;
}
async function ownedStore(storeId,companyId){
  const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true},include:{company:true}});
  if(!store){const error=new Error("Δεν βρέθηκε ενεργό κατάστημα.");error.status=404;throw error}
  if(!store.company.active){const error=new Error("Η άδεια του πελάτη είναι σε αναστολή ή έχει λήξει.");error.status=403;throw error}
  return store;
}

async function resolveLoginTerminal(storeId,terminalToken,fallbackTerminal){
  if(!terminalToken)return {terminalPos:fallbackTerminal||null,terminalId:null};
  let payload;
  try{payload=jwt.verify(terminalToken,process.env.JWT_SECRET)}catch{
    const error=new Error("Η εγκατάσταση αυτού του PC δεν είναι έγκυρη. Ζητήστε νέο link εγκατάστασης.");error.status=401;throw error;
  }
  if(payload.tokenType!=="STORE_TERMINAL"||payload.storeId!==storeId||!payload.terminalId){
    const error=new Error("Η εγκατάσταση δεν ανήκει σε αυτό το κατάστημα.");error.status=403;throw error;
  }
  const rows=await prisma.$queryRaw`
    UPDATE "StoreInstallationTerminal" SET "lastSeenAt"=NOW(),"updatedAt"=NOW()
    WHERE "id"=${payload.terminalId} AND "storeId"=${storeId}
      AND "terminalPos"=${payload.terminalPos} AND "active"=TRUE
    RETURNING "terminalPos","displayName"
  `;
  if(!rows[0]){const error=new Error("Αυτό το τερματικό έχει απενεργοποιηθεί.");error.status=403;throw error}
  return {terminalPos:rows[0].terminalPos,terminalId:payload.terminalId};
}

router.post("/stores/:storeId/activate-terminal",route(async(req,res)=>{
  const body=z.object({terminalPos:z.string().trim().min(2).max(40),activationToken:z.string().min(32).max(200)}).parse(req.body||{});
  const store=await activeStore(req.params.storeId);
  const terminalPos=body.terminalPos.toUpperCase();
  const rows=await prisma.$queryRaw`
    UPDATE "StoreInstallationTerminal"
    SET "tokenHash"=NULL,"tokenExpiresAt"=NULL,"activatedAt"=NOW(),"lastSeenAt"=NOW(),"updatedAt"=NOW()
    WHERE "storeId"=${store.id} AND "terminalPos"=${terminalPos} AND "active"=TRUE
      AND "tokenHash"=${activationHash(body.activationToken)} AND "tokenExpiresAt">NOW()
    RETURNING "id","companyId","storeId","terminalPos","displayName"
  `;
  const terminal=rows[0];
  if(!terminal){const error=new Error("Το link εγκατάστασης δεν είναι έγκυρο, έχει λήξει ή έχει ήδη χρησιμοποιηθεί.");error.status=410;throw error}
  const terminalToken=jwt.sign({tokenType:"STORE_TERMINAL",terminalId:terminal.id,companyId:terminal.companyId,storeId:terminal.storeId,terminalPos:terminal.terminalPos},process.env.JWT_SECRET,{expiresIn:"365d"});
  await audit({companyId:terminal.companyId,storeId:terminal.storeId,actorId:terminal.id,eventType:"TERMINAL_ACTIVATED",details:{terminalPos:terminal.terminalPos,displayName:terminal.displayName}});
  res.json({terminalToken,terminal:{id:terminal.id,terminalPos:terminal.terminalPos,displayName:terminal.displayName}});
}));

router.get("/stores/:storeId/directory",route(async(req,res)=>{
  const store=await activeStore(req.params.storeId);
  const rows=await prisma.$queryRaw`
    SELECT c."id",c."employeeId",c."displayName",
           (CASE WHEN profile."permissions"->'workforcePosLink'->>'usesWorkforcePin'='true' THEN
               CASE WHEN w."legacyEmployeeId" IS NULL THEN w."pinHash"
                    WHEN base."active" THEN base."pinHash" END
             ELSE c."pinHash" END IS NOT NULL) AS "hasPin",
           (c."cardCodeHash" IS NOT NULL) AS "hasCard"
    FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId"
    LEFT JOIN "StoreOperatorProfile" profile ON profile."employeeId"=e."id" AND profile."storeId"=c."storeId" AND profile."companyId"=c."companyId"
    LEFT JOIN "WorkforceEmployee" w ON w."id"=profile."permissions"->'workforcePosLink'->>'employeeId' AND w."companyId"=c."companyId" AND w."active"
    LEFT JOIN "WorkforceEmployeeStoreAccess" access ON access."employeeId"=w."id" AND access."storeId"=c."storeId" AND access."active"
    LEFT JOIN "StoreOperatorCredential" base ON base."companyId"=w."companyId" AND base."storeId"=w."baseStoreId"
      AND base."employeeId"=w."legacyEmployeeId"
    WHERE c."storeId"=${store.id} AND c."active"=TRUE AND e."active"=TRUE
      AND (NOT COALESCE(profile."permissions"?'workforcePosLink',false) OR (w."id" IS NOT NULL AND (w."baseStoreId"=c."storeId" OR access."id" IS NOT NULL)
           AND profile."posAccess" IS DISTINCT FROM false))
    ORDER BY c."displayName" ASC
  `;
  const ended=rows.some(row=>isCasualOperator(row.id))?await expiredCasualOperators(prisma,{companyId:store.companyId,storeId:store.id}):new Set();
  res.json({store:{id:store.id,name:store.name,companyName:store.company.name},operators:rows.filter(row=>!ended.has(row.id))});
}));

router.post("/login/pin",route(async(req,res)=>{
  const body=z.object({storeId:z.string().min(2),employeeId:z.string().min(2),pin:z.string().regex(/^\d{4,8}$/),terminalToken:z.string().optional().nullable()}).parse(req.body);
  await activeStore(body.storeId);
  const subjectKey=loginSubject("PIN",body.employeeId);
  await assertLoginAllowed(body.storeId,subjectKey);
  const rows=await prisma.$queryRaw`
    SELECT c.*,p."terminalPos" AS "terminalPos",e."active" AS "employeeActive",s."name" AS "storeName",co."name" AS "companyName"
    FROM "StoreOperatorCredential" c
    LEFT JOIN "StoreOperatorProfile" p ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
    JOIN "Employee" e ON e."id"=c."employeeId"
    JOIN "Store" s ON s."id"=c."storeId"
    JOIN "Company" co ON co."id"=c."companyId"
    WHERE c."storeId"=${body.storeId} AND c."employeeId"=${body.employeeId}
      AND c."active"=TRUE AND e."active"=TRUE AND s."active"=TRUE AND co."active"=TRUE
    LIMIT 1
  `;
  const operator=rows[0];
  const identity=operator?await workforcePosPin(prisma,operator):null;
  if(!identity?.allowed||!identity.pinHash||!(await bcrypt.compare(body.pin,identity.pinHash))){
    await recordLoginFailure(body.storeId,subjectKey);
    return res.status(401).json({error:"Λανθασμένο PIN."});
  }
  if(await casualOperatorExpired(prisma,operator))return res.status(401).json({error:CASUAL_EXPIRED,code:"CASUAL_SHIFT_ENDED"});
  Object.assign(operator,await resolveLoginTerminal(body.storeId,body.terminalToken,operator.terminalPos));
  await assertOperatorTerminalAvailable(operator);
  await clearLoginFailures(body.storeId,subjectKey);
  await prisma.$executeRaw`UPDATE "StoreOperatorCredential" SET "lastLoginAt"=NOW() WHERE "id"=${operator.id}`;
  const operatorSessionId=await createOperatorSession(req,operator,identity.pinHash);
  await audit({companyId:operator.companyId,storeId:operator.storeId,operatorId:operator.id,actorId:operator.id,eventType:"OPERATOR_LOGIN_PIN",details:{employeeId:operator.employeeId,terminalPos:operator.terminalPos}});
  res.json(operatorLogin(operator,operatorSessionId));
}));

// «Είμαι έκτακτος»: only from an activated till of the store, never from a plain web page.
router.post("/login/casual",route(async(req,res)=>{
  const body=z.object({storeId:z.string().min(2),fullName:z.string().max(200),phone:z.string().max(40),pin:z.string().regex(/^\d{4,8}$/),terminalToken:z.string().min(20)}).parse(req.body);
  const store=await activeStore(body.storeId),terminal=await resolveLoginTerminal(store.id,body.terminalToken,null);
  const subjectKey=loginSubject("CASUAL",terminal.terminalId);
  await assertLoginAllowed(store.id,subjectKey);
  const fullName=casualName(body.fullName),phone=casualPhone(body.phone);
  if(/^(\d)\1+$/.test(body.pin)||"0123456789".includes(body.pin))return res.status(400).json({error:"Διάλεξε PIN που δεν μαντεύεται εύκολα."});
  await assertPosShiftOwner(prisma,{companyId:store.companyId,storeId:store.id,operatorId:"casual",terminalPos:String(terminal.terminalPos||"MAIN").trim().toUpperCase()});
  const pinHash=await bcrypt.hash(body.pin,12);
  let operator;
  try{operator=await prisma.$transaction(tx=>startCasualOperator(tx,{store,terminal,fullName,phone,pinHash}))}
  catch(error){if(error?.status===409)await recordLoginFailure(store.id,subjectKey);throw error}
  Object.assign(operator,terminal,{storeName:store.name,companyName:store.company.name});
  const operatorSessionId=await createOperatorSession(req,operator,pinHash);
  await clearLoginFailures(store.id,subjectKey);
  await prisma.$executeRaw`UPDATE "StoreOperatorCredential" SET "lastLoginAt"=NOW() WHERE "id"=${operator.id}`;
  res.status(201).json(operatorLogin(operator,operatorSessionId));
  notifyCasualShift(store,operator).catch(error=>console.error("Casual shift email failed:",error?.message||error));
}));

router.post("/login/chat-pin",route(async(req,res)=>{
  const body=z.object({storeId:z.string().min(2),employeeId:z.string().min(2),pin:z.string().regex(/^\d{4,8}$/)}).parse(req.body);
  await activeStore(body.storeId);
  const subjectKey=loginSubject("MOBILE_PIN",body.employeeId);await assertLoginAllowed(body.storeId,subjectKey);
  const rows=await prisma.$queryRaw`SELECT c.*,e."active" AS "employeeActive",s."name" AS "storeName",co."name" AS "companyName" FROM "StoreOperatorCredential" c JOIN "Employee" e ON e."id"=c."employeeId" JOIN "Store" s ON s."id"=c."storeId" JOIN "Company" co ON co."id"=c."companyId" WHERE c."storeId"=${body.storeId} AND c."employeeId"=${body.employeeId} AND c."active"=TRUE AND e."active"=TRUE AND s."active"=TRUE AND co."active"=TRUE LIMIT 1`;
  const operator=rows[0];
  if(!operator||!operator.pinHash||!(await bcrypt.compare(body.pin,operator.pinHash))){await recordLoginFailure(body.storeId,subjectKey);return res.status(401).json({error:"Λανθασμένο PIN."});}
  if(await casualOperatorExpired(prisma,operator))return res.status(401).json({error:CASUAL_EXPIRED,code:"CASUAL_SHIFT_ENDED"});
  await clearLoginFailures(body.storeId,subjectKey);
  if(await chatAccessRevoked(prisma,{id:operator.storeId,companyId:operator.companyId},operator.id)){
    return res.status(403).json({error:"Η πρόσβαση στο Chat αυτού του καταστήματος έχει ανακληθεί.",code:"STORE_CHAT_ACCESS_REVOKED"});
  }
  await audit({companyId:operator.companyId,storeId:operator.storeId,operatorId:operator.id,actorId:operator.id,eventType:"STORE_CHAT_MOBILE_LOGIN",details:{employeeId:operator.employeeId}});
  res.json({token:await issueChatOperatorSession(operator,req),user:{id:operator.id,employeeId:operator.employeeId,fullName:operator.displayName,role:operator.role,operator:true,permissions:["STORE_CHAT"]},store:{id:operator.storeId,name:operator.storeName},company:{id:operator.companyId,name:operator.companyName}});
}));

router.post("/login/mobile-pin",route(async(req,res)=>{
  const body=z.object({storeId:z.string().min(2),employeeId:z.string().min(2),pin:z.string().regex(/^\d{4,8}$/)}).parse(req.body);
  await activeStore(body.storeId);
  const subjectKey=loginSubject("MOBILE_PIN",body.employeeId);await assertLoginAllowed(body.storeId,subjectKey);
  const rows=await prisma.$queryRaw`SELECT c.*,e."active" AS "employeeActive",s."name" AS "storeName",co."name" AS "companyName" FROM "StoreOperatorCredential" c JOIN "Employee" e ON e."id"=c."employeeId" JOIN "Store" s ON s."id"=c."storeId" JOIN "Company" co ON co."id"=c."companyId" WHERE c."storeId"=${body.storeId} AND c."employeeId"=${body.employeeId} AND c."active"=TRUE AND e."active"=TRUE AND s."active"=TRUE AND co."active"=TRUE LIMIT 1`;
  const operator=rows[0];
  if(!operator||!operator.pinHash||!(await bcrypt.compare(body.pin,operator.pinHash))){await recordLoginFailure(body.storeId,subjectKey);return res.status(401).json({error:"Λανθασμένο PIN."});}
  if(await casualOperatorExpired(prisma,operator))return res.status(401).json({error:CASUAL_EXPIRED,code:"CASUAL_SHIFT_ENDED"});
  await clearLoginFailures(body.storeId,subjectKey);
  await audit({companyId:operator.companyId,storeId:operator.storeId,operatorId:operator.id,actorId:operator.id,eventType:"WORKFORCE_MOBILE_LOGIN",details:{employeeId:operator.employeeId}});
  res.json({token:mobileEmployeeToken(operator),user:{id:operator.id,employeeId:operator.employeeId,fullName:operator.displayName,role:operator.role,operator:true,permissions:["WORK_CARD_SELF"]},store:{id:operator.storeId,name:operator.storeName},company:{id:operator.companyId,name:operator.companyName}});
}));

router.post("/login/card",route(async(req,res)=>{
  const body=z.object({storeId:z.string().min(2),cardCode:z.string().min(3).max(120),terminalToken:z.string().optional().nullable()}).parse(req.body);
  await activeStore(body.storeId);
  const normalized=normalizeCard(body.cardCode);
  if(normalized.length<3)return res.status(400).json({error:"Η κάρτα δεν είναι έγκυρη."});
  const hash=cardHash(normalized);
  const subjectKey=loginSubject("CARD",hash);
  await assertLoginAllowed(body.storeId,subjectKey);
  const rows=await prisma.$queryRaw`
    SELECT c.*,p."terminalPos" AS "terminalPos",e."active" AS "employeeActive",s."name" AS "storeName",co."name" AS "companyName"
    FROM "StoreOperatorCredential" c
    LEFT JOIN "StoreOperatorProfile" p ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
    JOIN "Employee" e ON e."id"=c."employeeId"
    JOIN "Store" s ON s."id"=c."storeId"
    JOIN "Company" co ON co."id"=c."companyId"
    WHERE c."storeId"=${body.storeId} AND c."cardCodeHash"=${hash}
      AND c."active"=TRUE AND e."active"=TRUE AND s."active"=TRUE AND co."active"=TRUE
    LIMIT 1
  `;
  const operator=rows[0];
  if(!operator){
    await recordLoginFailure(body.storeId,subjectKey);
    return res.status(401).json({error:"Η κάρτα δεν αναγνωρίστηκε."});
  }
  Object.assign(operator,await resolveLoginTerminal(body.storeId,body.terminalToken,operator.terminalPos));
  await assertOperatorTerminalAvailable(operator);
  await clearLoginFailures(body.storeId,subjectKey);
  await prisma.$executeRaw`UPDATE "StoreOperatorCredential" SET "lastLoginAt"=NOW() WHERE "id"=${operator.id}`;
  const operatorSessionId=await createOperatorSession(req,operator);
  await audit({companyId:operator.companyId,storeId:operator.storeId,operatorId:operator.id,actorId:operator.id,eventType:"OPERATOR_LOGIN_CARD",details:{employeeId:operator.employeeId,cardLast4:operator.cardCodeLast4,terminalPos:operator.terminalPos}});
  res.json({
    token:operatorToken(operator,operatorSessionId),
    user:{id:operator.id,employeeId:operator.employeeId,fullName:operator.displayName,role:operator.role,operator:true,permissions:operatorPermissions(operator.role)},
    store:{id:operator.storeId,name:operator.storeName,terminalPos:operator.terminalPos},
    company:{id:operator.companyId,name:operator.companyName}
  });
}));

router.get("/me/work-card",route(async(req,res)=>{
  const token=req.headers.authorization?.replace("Bearer ","");let mobile;
  try{mobile=jwt.verify(token||"",process.env.JWT_SECRET)}catch{return res.status(401).json({error:"Η σύνδεση εργαζομένου έληξε. Συνδέσου ξανά."})}
  if(mobile?.tokenType!=="WORKFORCE_MOBILE"||!mobile?.employeeId||!mobile?.storeId)return res.status(403).json({error:"Απαιτείται προσωπική σύνδεση εργαζομένου."});
  req.user=mobile;
  const rows=await prisma.$queryRaw`SELECT "id","companyId","storeId","employeeId","displayName","cardCodeHash","cardCodeLast4","active" FROM "StoreOperatorCredential" WHERE "id"=${req.user.operatorId||req.user.id} AND "storeId"=${req.user.storeId} AND "employeeId"=${req.user.employeeId} AND "active"=TRUE LIMIT 1`;
  const operator=rows[0];
  if(!operator?.cardCodeHash)return res.status(409).json({error:"Δεν έχει εκδοθεί ακόμη κάρτα εργασίας. Ζήτησε από τον υπεύθυνο να την ενεργοποιήσει."});
  const secret=process.env.WORKFORCE_CARD_SECRET||process.env.JWT_SECRET;
  const args={companyId:operator.companyId,storeId:operator.storeId,employeeId:operator.employeeId,secret};
  const current=createWorkCardCode(args),legacy=createLegacyWorkCardCode(args);
  const cardCode=cardHash(current)===operator.cardCodeHash?current:cardHash(legacy)===operator.cardCodeHash?legacy:null;
  if(!cardCode)return res.status(409).json({error:"Η υπάρχουσα κάρτα δεν μπορεί να εμφανιστεί στο κινητό. Χρειάζεται επανέκδοση από το BackOffice."});
  res.set("Cache-Control","no-store").json({employee:{id:operator.employeeId,fullName:operator.displayName},storeId:operator.storeId,cardCode,cardCodeLast4:operator.cardCodeLast4});
}));

router.get("/terminal-binding",auth,route(async(req,res)=>{
  if(req.user.tokenType!=="STORE_OPERATOR")return res.status(403).json({error:"Απαιτείται σύνδεση χειριστή POS."});
  res.set("Cache-Control","private, no-store").json(await readTillBinding(prisma,req.user));
}));

router.post("/logout",auth,route(async(req,res)=>{
  if(req.user?.tokenType!=="STORE_OPERATOR"||!req.user?.operatorSessionId){
    return res.status(400).json({error:"Δεν υπάρχει ενεργή συνεδρία Store Mode."});
  }
  await prisma.$executeRaw`
    UPDATE "StoreOperatorSession" SET "revokedAt"=COALESCE("revokedAt",NOW())
    WHERE "id"=${req.user.operatorSessionId}
      AND "operatorId"=${req.user.operatorId||req.user.id}
      AND "storeId"=${req.user.storeId}
  `;
  await audit({companyId:req.user.companyId,storeId:req.user.storeId,operatorId:req.user.operatorId||req.user.id,actorId:req.user.operatorId||req.user.id,eventType:"OPERATOR_LOGOUT"});
  res.json({ok:true});
}));

router.get("/inspection/:storeId",route(async(req,res)=>{
  const token=String(req.query.token||"");let payload;try{payload=jwt.verify(token,process.env.JWT_SECRET)}catch{return res.status(401).json({error:"Ο σύνδεσμος ελέγχου έληξε ή δεν είναι έγκυρος."})}
  if(payload?.tokenType!=="POS_INSPECTOR"||payload.storeId!==req.params.storeId||payload.isSuperAdmin!==true)return res.status(403).json({error:"Δεν επιτρέπεται πρόσβαση ελέγχου."});
  const store=await prisma.store.findFirst({where:{id:payload.storeId,companyId:payload.companyId},select:{id:true,name:true}});const terminal=await prisma.$queryRaw`SELECT "terminalPos","displayName" FROM "StoreInstallationTerminal" WHERE "id"=${payload.terminalId} AND "storeId"=${payload.storeId} LIMIT 1`;const shift=await prisma.$queryRaw`SELECT "openedAt" FROM "CashShiftSession" WHERE "companyId"=${payload.companyId} AND "storeId"=${payload.storeId} AND "terminalPos"=${payload.terminalPos} AND "status"='OPEN' LIMIT 1`;if(!store||!terminal[0])return res.status(404).json({error:"Το τερματικό δεν είναι διαθέσιμο."});res.json({store,terminal:terminal[0],openShift:Boolean(shift[0]),openedAt:shift[0]?.openedAt||null,readOnly:true});
}));

router.use(auth,requireAdmin);

router.get("/stores/:storeId",route(async(req,res)=>{
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const rows=await prisma.$queryRaw`
    SELECT e."id" AS "employeeId",e."fullName",e."position",e."active" AS "employeeActive",
           c."id" AS "credentialId",COALESCE(c."role",'EMPLOYEE') AS "role",
           COALESCE(c."active",FALSE) AS "active",
           (c."pinHash" IS NOT NULL) AS "hasPin",
           (c."cardCodeHash" IS NOT NULL) AS "hasCard",
           c."cardCodeLast4",c."lastLoginAt",c."updatedAt"
    FROM "Employee" e
    LEFT JOIN "StoreOperatorCredential" c
      ON c."employeeId"=e."id" AND c."storeId"=e."storeId"
    WHERE e."storeId"=${store.id}
    ORDER BY e."fullName" ASC
  `;
  res.json({store:{id:store.id,name:store.name,operatorUrl:`/store/${store.id}`},operators:rows});
}));

router.put("/stores/:storeId/employees/:employeeId",route(async(req,res)=>{
  const store=await ownedStore(req.params.storeId,req.user.companyId);
  const body=z.object({
    role:z.enum(["MANAGER","EMPLOYEE"]).default("EMPLOYEE"),
    active:z.boolean().default(true),
    pin:z.string().regex(/^\d{4,8}$/).optional().or(z.literal("")),
    cardCode:z.string().max(120).optional().or(z.literal("")),
    clearPin:z.boolean().optional().default(false),
    clearCard:z.boolean().optional().default(false)
  }).parse(req.body||{});
  const employee=await prisma.employee.findFirst({where:{id:req.params.employeeId,storeId:store.id}});
  if(!employee)return res.status(404).json({error:"Δεν βρέθηκε εργαζόμενος στο κατάστημα."});

  const existingRows=await prisma.$queryRaw`
    SELECT * FROM "StoreOperatorCredential"
    WHERE "storeId"=${store.id} AND "employeeId"=${employee.id} LIMIT 1
  `;
  const existing=existingRows[0];
  const pinHash=body.clearPin?null:body.pin?await bcrypt.hash(body.pin,12):(existing?.pinHash||null);
  const normalized=body.cardCode?normalizeCard(body.cardCode):"";
  const cardCodeHash=body.clearCard?null:normalized?cardHash(normalized):(existing?.cardCodeHash||null);
  const cardCodeLast4=body.clearCard?null:normalized?last4(normalized):(existing?.cardCodeLast4||null);
  const id=existing?.id||crypto.randomUUID();

  await prisma.$executeRaw`
    INSERT INTO "StoreOperatorCredential"
      ("id","companyId","storeId","employeeId","displayName","role","pinHash","cardCodeHash","cardCodeLast4","active","createdBy","updatedAt")
    VALUES
      (${id},${store.companyId},${store.id},${employee.id},${employee.fullName},${body.role},${pinHash},${cardCodeHash},${cardCodeLast4},${body.active},${req.user.id},NOW())
    ON CONFLICT ("storeId","employeeId") DO UPDATE SET
      "displayName"=EXCLUDED."displayName",
      "role"=EXCLUDED."role",
      "pinHash"=EXCLUDED."pinHash",
      "cardCodeHash"=EXCLUDED."cardCodeHash",
      "cardCodeLast4"=EXCLUDED."cardCodeLast4",
      "active"=EXCLUDED."active",
      "updatedAt"=NOW()
  `;
  // A credential reset by an administrator must also release any previous
  // failed-login guard for this employee and their old/new card.
  await clearLoginFailures(store.id,loginSubject("PIN",employee.id));
  if(existing?.cardCodeHash)await clearLoginFailures(store.id,loginSubject("CARD",existing.cardCodeHash));
  if(cardCodeHash)await clearLoginFailures(store.id,loginSubject("CARD",cardCodeHash));
  await audit({companyId:store.companyId,storeId:store.id,operatorId:id,actorId:req.user.id,eventType:"OPERATOR_CREDENTIAL_UPDATED",details:{employeeId:employee.id,role:body.role,active:body.active,hasPin:!!pinHash,hasCard:!!cardCodeHash}});
  res.json({ok:true,employeeId:employee.id,credentialId:id,hasPin:!!pinHash,hasCard:!!cardCodeHash,cardCodeLast4,active:body.active,role:body.role});
}));

export default router;
