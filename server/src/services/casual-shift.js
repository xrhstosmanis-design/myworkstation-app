import crypto from "node:crypto";

// A casual worker opens one shift under their own name from an activated till. The id prefix is
// server-owned, so a later profile edit cannot turn a one-shift PIN into a permanent one.
export const CASUAL_PREFIX="casual-";
export const CASUAL_STARTED="CASUAL_SHIFT_STARTED";
const UNUSED_HOURS=12,DAILY_LIMIT=6;
const CASHIER_PERMISSIONS={cash:true,cards:true,initialCash:true,closeShift:true,centralCashPos:false,shiftTransactionsPos:true,allShiftTransactionsPos:false};
const fail=(status,message,code)=>Object.assign(new Error(message),{status,code});

export const isCasualOperator=id=>String(id||"").startsWith(CASUAL_PREFIX);
export const nameKey=value=>String(value||"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/Σ|ς/g,"Σ").replace(/\s+/g," ").trim();
export function casualName(value){
  const name=String(value||"").replace(/\s+/g," ").trim(),words=name.split(" ");
  if(name.length>80||words.length<2||words.some(word=>!/^[\p{L}][\p{L}.'-]+$/u.test(word))||/ΕΚΤΑΚΤ|ΔΟΚΙΜ|ΧΕΙΡΙΣΤ|ΥΠΑΛΛΗΛ/.test(nameKey(name)))throw fail(400,"Γράψε το πραγματικό σου όνομα και επώνυμο.");
  return name;
}
export function casualPhone(value){
  const digits=String(value||"").replace(/[\s().-]/g,"").replace(/^(\+|00)/,"").replace(/^30(?=\d{10}$)/,"");
  if(!/^\d{10,15}$/.test(digits))throw fail(400,"Γράψε σωστό κινητό τηλέφωνο.");
  return digits;
}
const samePhone=(stored,phone)=>{try{return casualPhone(stored)===phone}catch{return false}};

// Ids of casual operators whose PIN has ended: own shift closed since it was issued by any
// closing path, or never used within 12 hours.
export async function expiredCasualOperators(db,{companyId,storeId,operatorId=null}){
  const rows=await db.$queryRaw`
    SELECT c."id" FROM "StoreOperatorCredential" c
    LEFT JOIN LATERAL (SELECT MAX(a."createdAt") AS "at" FROM "StoreOperatorAudit" a
      WHERE a."storeId"=c."storeId" AND a."operatorId"=c."id" AND a."eventType"=${CASUAL_STARTED}) issued ON TRUE
    WHERE c."companyId"=${companyId} AND c."storeId"=${storeId} AND c."id" LIKE ${CASUAL_PREFIX+"%"}
      AND (${operatorId}::text IS NULL OR c."id"=${operatorId})
      AND NOT EXISTS (SELECT 1 FROM "CashShiftSession" s WHERE s."storeId"=c."storeId" AND s."openedBy"=c."id" AND s."status"='OPEN')
      AND (issued."at" IS NULL OR issued."at"<NOW()-make_interval(hours=>${UNUSED_HOURS}::int)
        OR EXISTS (SELECT 1 FROM "CashShiftSession" s WHERE s."storeId"=c."storeId" AND s."openedBy"=c."id" AND s."status"='CLOSED' AND s."closedAt">=issued."at"))`;
  return new Set(rows.map(row=>row.id));
}
export async function casualOperatorExpired(db,{id,companyId,storeId}){
  return isCasualOperator(id)&&(await expiredCasualOperators(db,{companyId,storeId,operatorId:id})).has(id);
}

// Creates or reuses the person's own operator and payroll card. Pay stays unset for the owner.
export async function startCasualOperator(tx,{store,terminal,fullName,phone,pinHash}){
  const scope={companyId:store.companyId,storeId:store.id};
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"casual-shift:"+store.id},0))::text AS locked`;
  const [recent]=await tx.$queryRaw`SELECT COUNT(*)::int AS "count" FROM "StoreOperatorAudit" WHERE "storeId"=${store.id} AND "eventType"=${CASUAL_STARTED} AND "createdAt">NOW()-INTERVAL '24 hours'`;
  if(Number(recent?.count||0)>=DAILY_LIMIT)throw fail(429,"Ξεκίνησαν ήδη πολλές έκτακτες βάρδιες σήμερα. Μίλησε με τον ιδιοκτήτη.");
  const key=nameKey(fullName);
  const operators=await tx.$queryRaw`
    SELECT c."id",c."employeeId",c."displayName",c."active",e."active" AS "employeeActive",e."phone",p."mobilePhone"
    FROM "StoreOperatorCredential" c JOIN "Employee" e ON e."id"=c."employeeId"
    LEFT JOIN "StoreOperatorProfile" p ON p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
    WHERE c."companyId"=${scope.companyId} AND c."storeId"=${scope.storeId}`;
  const hasPhone=row=>samePhone(row.phone,phone)||samePhone(row.mobilePhone,phone);
  if(operators.some(row=>!isCasualOperator(row.id)&&row.active&&row.employeeActive&&(nameKey(row.displayName)===key||hasPhone(row))))
    throw fail(409,"Υπάρχει ήδη χειριστής με αυτά τα στοιχεία. Μπες με το δικό του PIN ή μίλησε με τον υπεύθυνο.");
  const casuals=operators.filter(row=>isCasualOperator(row.id)),same=casuals.find(row=>nameKey(row.displayName)===key||hasPhone(row));
  if(same&&(nameKey(same.displayName)!==key||!hasPhone(same)))throw fail(409,"Το όνομα και το κινητό δεν ταιριάζουν με την προηγούμενη έκτακτη βάρδια. Έλεγξέ τα.");
  if(same&&(!same.active||!same.employeeActive))throw fail(403,"Η πρόσβασή σου σε αυτό το κατάστημα έχει απενεργοποιηθεί από τον υπεύθυνο.");
  let operatorId=same?.id,employeeId=same?.employeeId;
  if(same){
    const [open]=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "storeId"=${store.id} AND "openedBy"=${same.id} AND "status"='OPEN' LIMIT 1`;
    if(open)throw fail(409,"Έχεις ήδη ανοιχτή βάρδια. Μπες με το όνομα και το PIN σου.");
    await tx.$executeRaw`UPDATE "StoreOperatorCredential" SET "pinHash"=${pinHash},"updatedAt"=NOW() WHERE "id"=${same.id}`;
    await tx.$executeRaw`UPDATE "StoreOperatorSession" SET "revokedAt"=NOW() WHERE "operatorId"=${same.id} AND "revokedAt" IS NULL`;
  }else{
    const cards=(await tx.workforceEmployee.findMany({where:{companyId:scope.companyId,OR:[{baseStoreId:scope.storeId},{storeAccess:{some:{storeId:scope.storeId,active:true}}}]},select:{id:true,fullName:true,phone:true,active:true,legacyEmployeeId:true}})).filter(card=>nameKey(card.fullName)===key);
    const card=cards[0]||null;
    if(cards.length>1||card&&(!card.active||card.legacyEmployeeId||card.phone&&!samePhone(card.phone,phone)))throw fail(409,"Υπάρχει ήδη εργαζόμενος με αυτό το όνομα. Μίλησε με τον υπεύθυνο.");
    operatorId=CASUAL_PREFIX+crypto.randomUUID();
    employeeId=(await tx.employee.create({data:{storeId:scope.storeId,fullName,phone,position:"Έκτακτος",type:"TEMPORARY",active:true},select:{id:true}})).id;
    await tx.$executeRaw`INSERT INTO "StoreOperatorCredential" ("id","companyId","storeId","employeeId","displayName","role","pinHash","active","createdBy") VALUES (${operatorId},${scope.companyId},${scope.storeId},${employeeId},${fullName},'EMPLOYEE',${pinHash},TRUE,${operatorId})`;
    await tx.$executeRaw`INSERT INTO "StoreOperatorProfile" ("id","companyId","storeId","employeeId","mobilePhone","posAccess","permissions","createdBy") VALUES (${crypto.randomUUID()},${scope.companyId},${scope.storeId},${employeeId},${phone},TRUE,CAST(${JSON.stringify(CASHIER_PERMISSIONS)} AS jsonb),${operatorId})`;
    if(card)await tx.workforceEmployee.update({where:{id:card.id},data:{legacyEmployeeId:employeeId,phone}});
    else{
      const role=await tx.workforceRole.findFirst({where:{companyId:scope.companyId,active:true,name:{equals:"Εργαζόμενος",mode:"insensitive"}},select:{id:true}});
      await tx.workforceEmployee.create({data:{companyId:scope.companyId,baseStoreId:scope.storeId,legacyEmployeeId:employeeId,fullName,phone,paymentType:"UNSET",notes:"Έκτακτος: άνοιξε μόνος του βάρδια από το ταμείο.",
        ...(role?{roleAssignments:{create:{id:crypto.randomUUID(),roleId:role.id,primary:true}}}:{}),
        storeAccess:{create:{id:crypto.randomUUID(),storeId:scope.storeId,isBaseStore:true,canSchedule:true,active:true}}}});
    }
  }
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${scope.companyId},${scope.storeId},${operatorId},${operatorId},${CASUAL_STARTED},CAST(${JSON.stringify({employeeId,fullName,terminalPos:terminal.terminalPos,terminalId:terminal.terminalId,returning:Boolean(same)})} AS jsonb))`;
  return {id:operatorId,employeeId,companyId:scope.companyId,storeId:scope.storeId,displayName:fullName,role:"EMPLOYEE",pinHash,returning:Boolean(same)};
}
