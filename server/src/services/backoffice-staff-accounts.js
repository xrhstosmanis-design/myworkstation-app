import {validPartnerGrant} from '../../../shared/backoffice-partner.mjs';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {z} from 'zod';
import {staffCapabilities,staffDelegatableReadKeys,validStaffCapabilities} from '../../../shared/backoffice-staff.mjs';
import {staffError} from './backoffice-staff-access.js';
import {bindFreshLifecycleRead} from './store-lifecycle-generation.js';
import {staffCompanyCapabilities,validStaffCompanyCapabilities} from '../../../shared/backoffice-staff-company.mjs';
import {isBackofficeCompanyInstalled} from './backoffice-company-profile.js';
import {decodeStoredStaffCapabilities,encodeStoredStaffCapabilities,posPermissionKeys,validPosPermissionCeiling,validBackofficeReadDelegationCeiling} from './staff-pos-permission-ceiling.js';
const staffIdentifier=z.string().trim().toLowerCase().refine(value=>/^[a-z0-9][a-z0-9._-]{2,79}$/.test(value)||z.string().max(254).email().safeParse(value).success,'Συμπλήρωσε έγκυρο username ή email.');
const pin=z.string().regex(/^\d{4,12}$/,'Το PIN πρέπει να έχει 4–12 ψηφία.');
const password=z.string().min(10).max(100).refine(value=>Buffer.byteLength(value,'utf8')<=72,'Ο κωδικός είναι πολύ μεγάλος.');
const posPermissionCeiling=z.array(z.enum(posPermissionKeys)).max(posPermissionKeys.length).refine(validPosPermissionCeiling).nullable().optional();
const backofficeReadDelegationCeiling=z.array(z.enum(staffDelegatableReadKeys)).max(staffDelegatableReadKeys.length).refine(validBackofficeReadDelegationCeiling).optional();
const grants=z.array(z.object({storeId:z.string().trim().min(1).max(200),profile:z.enum(['MANAGER','STOCKTAKER','AUDITOR','PARTNER']),capabilities:z.array(z.enum(staffCapabilities)).max(staffCapabilities.length),posPermissionCeiling,backofficeReadDelegationCeiling}).strict()).max(100).refine(rows=>new Set(rows.map(r=>r.storeId)).size===rows.length,'Διπλό κατάστημα.').refine(rows=>rows.every(r=>validStaffCapabilities(r.capabilities)),'Μη έγκυρα δικαιώματα χειριστή.').refine(rows=>rows.every(r=>r.profile!=='PARTNER'||validPartnerGrant(r)),'Ο συνέταιρος έχει μόνο προβολές και εξαγωγές.');
const companyPolicy=z.array(z.enum(staffCompanyCapabilities)).max(staffCompanyCapabilities.length).refine(validStaffCompanyCapabilities,'Μη έγκυρες εταιρικές παραχωρήσεις.');
const createStaffShape=z.object({username:staffIdentifier,fullName:z.string().trim().min(2).max(180),password:password.optional(),pin:pin.optional(),grants,companyCapabilities:companyPolicy.optional()}).strict();
function validatePartnerAccount(body,ctx){
 const partner=body.grants.some(grant=>grant.profile==='PARTNER');
 if(partner&&(!z.string().email().safeParse(body.username).success||!body.password))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Ο συνέταιρος χρειάζεται email και προσωπικό κωδικό.'});
 if(!partner&&!body.pin)ctx.addIssue({code:z.ZodIssueCode.custom,path:['pin'],message:'Συμπλήρωσε προσωπικό PIN.'});
 if(partner&&(body.grants.some(grant=>grant.profile!=='PARTNER')||body.companyCapabilities?.length))ctx.addIssue({code:z.ZodIssueCode.custom,message:'Ο λογαριασμός συνέταιρου περιορίζεται στα επιλεγμένα καταστήματα.'});
}
export const createStaffInput=createStaffShape.superRefine(validatePartnerAccount);
const workforceStaffInput=createStaffShape.omit({fullName:true}).superRefine(validatePartnerAccount);
const linkWorkforceStaffInput=z.object({accountId:z.string().min(1).max(200),expectedRevision:z.number().int().positive()}).strict();
export const updateStaffInput=z.object({expectedRevision:z.number().int().positive(),active:z.boolean(),grants,password:password.optional(),pin:pin.optional(),companyCapabilities:companyPolicy.optional()}).strict().refine(body=>!body.grants.some(grant=>grant.profile==='PARTNER')||body.grants.every(grant=>grant.profile==='PARTNER')&&!body.companyCapabilities?.length,'Ο συνέταιρος περιορίζεται στα επιλεγμένα καταστήματα.');
async function authorizeCompanyPolicy(tx,actor,input){
 if(!Object.hasOwn(input,'companyCapabilities'))return false;
 if(actor.role!=='OWNER')throw staffError();
 if(!await isBackofficeCompanyInstalled(tx))throw staffError(503,'STAFF_COMPANY_UNAVAILABLE','Οι εταιρικές παραχωρήσεις δεν έχουν εγκατασταθεί.');
 return true;
}
export async function authorizeStaffAdmin(db,user){
  if(user?.tokenType!=='BACKOFFICE_USER'||!user.id||!user.sessionId||user.staffAccess)throw staffError();
  const rows=await db.$queryRaw`SELECT u."id",u."companyId",u."role",u."fullName" FROM "User" u JOIN "UserSession" s ON s."userId"=u."id" WHERE u."id"=${user.id} AND s."id"=${user.sessionId} AND s."revokedAt" IS NULL AND s."expiresAt">clock_timestamp() AND u."sessionVersion"=${user.sessionVersion} AND u."mustChangePassword"=false FOR SHARE OF u,s`;
  const actual=rows[0];
  if(!actual||!['OWNER','SUPER_ADMIN'].includes(actual.role))throw staffError();
  if(actual.role==='SUPER_ADMIN'){
    if(!user.isSuperAdmin||user.platformRole!=='SUPER_ADMIN')throw staffError();
    if(user.supportContext&&user.supportContext.companyId!==user.companyId)throw staffError();
  }else{
    if(user.role!=='OWNER'||user.isSuperAdmin||user.supportContext)throw staffError();
    if(actual.companyId!==user.companyId){
      const access=await db.$queryRaw`SELECT "ownerId" FROM "OwnerCompanyAccess" WHERE "ownerId"=${user.id} AND "companyId"=${user.companyId} FOR SHARE`;
      if(!access.length)throw staffError();
    }
  }
  const company=await db.company.findFirst({where:{id:user.companyId,active:true},select:{id:true}});
  if(!company)throw staffError();
  return actual;
}
async function validateGrants(tx,companyId,rows){
  if(!rows.length)return;
  const stores=await tx.store.findMany({where:{id:{in:rows.map(r=>r.storeId)},companyId,active:true},select:{id:true}});
  if(stores.length!==rows.length)throw staffError(400,'STAFF_STORE_INVALID','Επίλεξε μόνο ενεργά καταστήματα της εταιρείας.');
}
async function writeGrants(tx,user,userId,revision,rows){
  const {companyId}=user;
  // Security configuration is derived anew under its account revision fence.
  // Lock all referenced store epochs before writing any retained grant rows.
  const old=await tx.$queryRaw`SELECT "storeId","capabilities" FROM "BackofficeStaffGrant" WHERE "userId"=${userId} AND "companyId"=${companyId}`;
  const stores=[...new Set([...old.map(r=>r.storeId),...rows.map(r=>r.storeId)])].sort(),generations={};
  for(const storeId of stores){const state=await bindFreshLifecycleRead(tx,{companyId,storeId});generations[storeId]=state.generation;}
  if(stores.length)await tx.$executeRaw`SELECT set_config('mws.lifecycle_generations',${JSON.stringify(generations)},true)`;
  await tx.$executeRaw`UPDATE "BackofficeStaffGrant" SET "active"=false,"revision"="revision"+1,"updatedAt"=NOW() WHERE "userId"=${userId} AND "companyId"=${companyId}`;
  const previousByStore=new Map(old.map(row=>[row.storeId,decodeStoredStaffCapabilities(row.capabilities)]));
  for(const row of rows){
    const prior=previousByStore.get(row.storeId);
    const before=prior?.posPermissionCeiling??null;
    const ceiling=Object.hasOwn(row,"posPermissionCeiling")?row.posPermissionCeiling:before;
    const previousReadCeiling=prior?.backofficeReadDelegationCeiling??[];
    const readCeiling=row.backofficeReadDelegationCeiling??previousReadCeiling;
    const stored=encodeStoredStaffCapabilities(row.capabilities,ceiling,readCeiling);
    await tx.$executeRaw`INSERT INTO "BackofficeStaffGrant" ("userId","companyId","storeId","profile","capabilities") VALUES (${userId},${companyId},${row.storeId},${row.profile},${JSON.stringify(stored)}::jsonb) ON CONFLICT ("userId","storeId") DO UPDATE SET "active"=true,"profile"=EXCLUDED."profile","capabilities"=EXCLUDED."capabilities","updatedAt"=NOW()`;
    if(Object.hasOwn(row,"posPermissionCeiling")&&JSON.stringify(before)!==JSON.stringify(ceiling)){
      await auditStaffGrantChange(tx,user,userId,"POS_PERMISSION_CEILING_CHANGED",{storeId:row.storeId,revision,before,ceiling});
    }
    if(Object.hasOwn(row,"backofficeReadDelegationCeiling")&&JSON.stringify(previousReadCeiling)!==JSON.stringify(readCeiling)){
      await auditStaffGrantChange(tx,user,userId,"BACKOFFICE_READ_CEILING_CHANGED",{storeId:row.storeId,revision,before:previousReadCeiling,ceiling:readCeiling});
    }
  }
}
export async function auditStaffGrantChange(tx,user,target,event,detail){
  await tx.$executeRaw`INSERT INTO "BackofficeStaffAudit" ("id","companyId","actorId","targetUserId","event","detail") VALUES (${crypto.randomUUID()},${user.companyId},${user.id},${target},${event},${JSON.stringify(detail)}::jsonb)`;
}
function authorizeGrantCeilings(actor,grants){
  if(actor.role!=="OWNER"&&grants.some(row=>Object.hasOwn(row,"posPermissionCeiling")||Object.hasOwn(row,"backofficeReadDelegationCeiling")))throw staffError();
}

async function workforceEmployeeForStaff(db,companyId,id,{lock=false}={}){
  if(typeof id!=="string"||!id||id.length>200)throw staffError(404,"STAFF_WORKFORCE_EMPLOYEE_NOT_FOUND");
  const rows=lock?await db.$queryRaw`
    SELECT "id","fullName","userId" FROM "WorkforceEmployee"
    WHERE "id"=${id} AND "companyId"=${companyId} AND "active" FOR UPDATE`
    :await db.$queryRaw`
    SELECT "id","fullName","userId" FROM "WorkforceEmployee"
    WHERE "id"=${id} AND "companyId"=${companyId} AND "active"`;
  if(!rows[0])throw staffError(404,"STAFF_WORKFORCE_EMPLOYEE_NOT_FOUND","Δεν βρέθηκε ενεργός εργαζόμενος στην εταιρεία.");
  return rows[0];
}

export async function workforceStaffAccount(db,user,id){
  await authorizeStaffAdmin(db,user);
  return workforceEmployeeForStaff(db,user.companyId,id);
}

export async function linkWorkforceStaffAccount(db,user,id,input){
  const {accountId,expectedRevision}=linkWorkforceStaffInput.parse(input);
  return db.$transaction(async tx=>{
    await authorizeStaffAdmin(tx,user);
    const employee=await workforceEmployeeForStaff(tx,user.companyId,id,{lock:true});
    if(employee.userId&&employee.userId!==accountId)throw staffError(409,"STAFF_WORKFORCE_ACCOUNT_LINKED","Η καρτέλα έχει ήδη συνδεδεμένο λογαριασμό.");
    const [account]=await tx.$queryRaw`
      SELECT a."revision"
      FROM "BackofficeStaffAccount" a
      JOIN "User" u ON u."id"=a."userId" AND u."companyId"=a."companyId" AND u."role"::text='EMPLOYEE'
      WHERE a."userId"=${accountId} AND a."companyId"=${user.companyId}
      FOR UPDATE OF a`;
    if(!account)throw staffError(404,"STAFF_NOT_FOUND","Δεν βρέθηκε λογαριασμός Backoffice στην εταιρεία.");
    if(account.revision!==expectedRevision)throw staffError(409,"STAFF_STALE","Ο λογαριασμός άλλαξε. Ανανέωσε πριν συνεχίσεις.");
    const linked=await tx.workforceEmployee.findUnique({where:{userId:accountId},select:{id:true}});
    if(linked&&linked.id!==id)throw staffError(409,"STAFF_WORKFORCE_ACCOUNT_LINKED","Ο λογαριασμός ανήκει ήδη σε άλλη καρτέλα.");
    if(!employee.userId){
      await tx.workforceEmployee.update({where:{id},data:{userId:accountId},select:{id:true}});
      await auditStaffGrantChange(tx,user,accountId,"WORKFORCE_ACCOUNT_LINKED",{workforceEmployeeId:id});
    }
    return {id:accountId,revision:account.revision};
  },{timeout:15000});
}

export async function createStaffAccount(db,user,input,{workforceEmployeeId}={}){
  const b=(workforceEmployeeId===undefined?createStaffInput:workforceStaffInput).parse(input),userId=crypto.randomUUID();
  // PIN-only identities never reuse the short PIN as an ordinary password.
  // The random fallback is not returned, stored in plaintext or shared.
  const [passwordHash,pinHash]=await Promise.all([bcrypt.hash(b.password??crypto.randomBytes(32).toString('hex'),12),bcrypt.hash(b.pin??crypto.randomBytes(32).toString('hex'),12)]);
  return db.$transaction(async tx=>{
    const actor=await authorizeStaffAdmin(tx,user);const companyChanged=await authorizeCompanyPolicy(tx,actor,b);authorizeGrantCeilings(actor,b.grants);await validateGrants(tx,user.companyId,b.grants);
    const employee=workforceEmployeeId===undefined?null:await workforceEmployeeForStaff(tx,user.companyId,workforceEmployeeId,{lock:true});
    if(employee?.userId)throw staffError(409,"STAFF_WORKFORCE_ACCOUNT_LINKED","Η καρτέλα έχει ήδη συνδεδεμένο λογαριασμό.");
    const fullName=employee?.fullName??b.fullName;
    // New identity only: never attach privileges to an existing company User.
    await tx.user.create({data:{id:userId,email:`${userId}@staff.myworkstation.invalid`,fullName,passwordHash,role:'EMPLOYEE',companyId:user.companyId,mustChangePassword:false},select:{id:true}});
    await tx.$executeRaw`INSERT INTO "BackofficeStaffAccount" ("userId","companyId","username","pinHash") VALUES (${userId},${user.companyId},${b.username},${pinHash})`;
    if(employee)await tx.workforceEmployee.update({where:{id:employee.id},data:{userId},select:{id:true}});
    if(companyChanged)await tx.$executeRaw`UPDATE "BackofficeStaffAccount" SET "companyCapabilities"=${JSON.stringify(b.companyCapabilities)}::jsonb WHERE "userId"=${userId} AND "companyId"=${user.companyId}`;
    await writeGrants(tx,user,userId,1,b.grants);
    await auditStaffGrantChange(tx,user,userId,'CREATED',{username:b.username,fullName,active:true,grants:b.grants,...(employee?{workforceEmployeeId:employee.id}:{}),...(companyChanged?{companyCapabilities:b.companyCapabilities}:{})});
    return {id:userId,username:b.username,revision:1};
  },{timeout:15000});
}
export async function revokeStaffSessions(tx,userId,passwordHash=null){
  await tx.user.update({where:{id:userId},data:{sessionVersion:{increment:1},...(passwordHash?{passwordHash}:{})},select:{id:true}});
  await tx.userSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:new Date()}});
}
export async function updateStaffAccount(db,user,userId,input){
  const b=updateStaffInput.parse(input);
  const passwordHash=b.password?await bcrypt.hash(b.password,12):null,pinHash=b.pin?await bcrypt.hash(b.pin??crypto.randomBytes(32).toString('hex'),12):null;
  return db.$transaction(async tx=>{
    const actor=await authorizeStaffAdmin(tx,user);const companyChanged=await authorizeCompanyPolicy(tx,actor,b);authorizeGrantCeilings(actor,b.grants);await validateGrants(tx,user.companyId,b.grants);
    const rows=await tx.$queryRaw`SELECT "userId","active","revision","username" FROM "BackofficeStaffAccount" WHERE "userId"=${userId} AND "companyId"=${user.companyId} FOR UPDATE`;
    const before=rows[0];if(!before)throw staffError(404,'STAFF_NOT_FOUND','Δεν βρέθηκε ο λογαριασμός.');
    if(before.revision!==b.expectedRevision)throw staffError(409,'STAFF_STALE','Υπάρχει νεότερη αλλαγή. Ανανέωσε πριν αποθηκεύσεις.');
    const companyBefore=companyChanged?(await tx.$queryRaw`SELECT a."companyCapabilities" FROM "BackofficeStaffAccount" a JOIN "User" u ON u."id"=a."userId" AND u."companyId"=a."companyId" WHERE a."userId"=${userId} AND a."companyId"=${user.companyId} AND u."role"::text='EMPLOYEE' FOR SHARE OF u`)[0]?.companyCapabilities:undefined;
    if(companyChanged&&!validStaffCompanyCapabilities(companyBefore))throw staffError();
    const previous=await tx.$queryRaw`SELECT "storeId","profile","capabilities","active" FROM "BackofficeStaffGrant" WHERE "userId"=${userId} AND "companyId"=${user.companyId} ORDER BY "storeId"`;
    if(b.grants.some(grant=>grant.profile==='PARTNER')){
      if(!z.string().email().safeParse(before.username).success||!previous.length||previous.some(grant=>grant.profile!=='PARTNER'))throw staffError(400,'STAFF_PARTNER_NEW_IDENTITY','Δημιούργησε νέο λογαριασμό συνέταιρου με email και προσωπικό κωδικό.');
      const metadata=await tx.$queryRaw`SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='BackofficeStaffAccount' AND column_name='companyCapabilities'`;
      if(metadata.length){
        const policy=(await tx.$queryRaw`SELECT "companyCapabilities" FROM "BackofficeStaffAccount" WHERE "userId"=${userId} AND "companyId"=${user.companyId}`)[0]?.companyCapabilities;
        if(!Array.isArray(policy)||policy.length)throw staffError(403,'STAFF_PARTNER_STORE_ONLY','Ανάκλησε πρώτα τα εταιρικά δικαιώματα· ο συνέταιρος περιορίζεται στα επιλεγμένα καταστήματα.');
      }
    }

    await tx.$executeRaw`UPDATE "BackofficeStaffAccount" SET "active"=${b.active},"revision"="revision"+1,"updatedAt"=NOW() WHERE "userId"=${userId} AND "companyId"=${user.companyId}`;
    if(companyChanged)await tx.$executeRaw`UPDATE "BackofficeStaffAccount" SET "companyCapabilities"=${JSON.stringify(b.companyCapabilities)}::jsonb WHERE "userId"=${userId} AND "companyId"=${user.companyId}`;
    if(pinHash)await tx.$executeRaw`UPDATE "BackofficeStaffAccount" SET "pinHash"=${pinHash} WHERE "userId"=${userId} AND "companyId"=${user.companyId}`;
    await writeGrants(tx,user,userId,before.revision+1,b.grants);
    await revokeStaffSessions(tx,userId,passwordHash);
    await auditStaffGrantChange(tx,user,userId,'UPDATED',{before:{active:before.active,revision:before.revision,grants:previous.map(row=>({...row,...decodeStoredStaffCapabilities(row.capabilities)})),...(companyChanged?{companyCapabilities:companyBefore}:{})},after:{active:b.active,revision:before.revision+1,grants:b.grants,...(companyChanged?{companyCapabilities:b.companyCapabilities}:{})},passwordChanged:Boolean(passwordHash),pinChanged:Boolean(pinHash)});
    return {id:userId,revision:before.revision+1};
  },{timeout:15000});
}
export const staffLoginInput=z.object({username:staffIdentifier,password:z.string().min(1).max(100).optional(),pin:pin.optional()}).strict().refine(b=>Boolean(b.password)!==Boolean(b.pin),'Συμπλήρωσε κωδικό ή PIN.');
// Durable per-IP AND per-username limits include nonexistent accounts. Guard
// keys are HMACs, never raw identifiers. Failed credentials commit the attempts.
export async function verifyStaffLogin(db,input,ip,secret,issue){
  const b=staffLoginInput.parse(input);
  if(!secret)throw staffError(503,'STAFF_LOGIN_UNAVAILABLE');
  const key=value=>crypto.createHmac('sha256',secret).update(value).digest('hex');
  return db.$transaction(async tx=>{
    const keys=[{key:key('ip:'+String(ip||'unknown').slice(0,200)),limit:300},{key:key('user:'+b.username),limit:5}];
    for(const row of keys){
      await tx.$executeRaw`INSERT INTO "BackofficeStaffLoginGuard" ("key") VALUES (${row.key}) ON CONFLICT DO NOTHING`;
      await tx.$queryRaw`SELECT "key" FROM "BackofficeStaffLoginGuard" WHERE "key"=${row.key} FOR UPDATE`;
      await tx.$executeRaw`UPDATE "BackofficeStaffLoginGuard" SET "attempts"=0,"windowStartedAt"=NOW(),"blockedUntil"=NULL WHERE "key"=${row.key} AND "windowStartedAt"<NOW()-INTERVAL '15 minutes' AND ("blockedUntil" IS NULL OR "blockedUntil"<=NOW())`;
      const state=(await tx.$queryRaw`SELECT "attempts","blockedUntil">NOW() AS "blocked" FROM "BackofficeStaffLoginGuard" WHERE "key"=${row.key}`)[0];
      if(state.blocked||state.attempts>=row.limit)return {ok:false,limited:true};
    }
    for(const row of keys)await tx.$executeRaw`UPDATE "BackofficeStaffLoginGuard" SET "attempts"="attempts"+1,"blockedUntil"=CASE WHEN "attempts"+1>=${row.limit} THEN NOW()+INTERVAL '15 minutes' ELSE NULL END WHERE "key"=${row.key}`;
    const rows=await tx.$queryRaw`SELECT a."userId",a."companyId",a."pinHash",a."active",u."passwordHash" FROM "BackofficeStaffAccount" a JOIN "User" u ON u."id"=a."userId" AND u."companyId"=a."companyId" JOIN "Company" c ON c."id"=u."companyId" WHERE a."username"=${b.username} AND u."role"::text='EMPLOYEE' AND c."active"=true FOR SHARE OF a,u,c`;
    const account=rows[0],hash=b.pin?account?.pinHash:account?.passwordHash;
    // Fixed valid dummy bcrypt hash equalizes absent-user work without issuance.
    const valid=await bcrypt.compare(b.pin||b.password,hash||'$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW');
    if(!account?.active||!valid)return {ok:false};
    const usernameKey=key('user:'+b.username);
    await tx.$executeRaw`UPDATE "BackofficeStaffLoginGuard" SET "attempts"=0,"blockedUntil"=NULL WHERE "key"=${usernameKey}`;
    const user=await tx.user.findUnique({where:{id:account.userId},select:{id:true,email:true,fullName:true,role:true,companyId:true,mustChangePassword:true,sessionVersion:true,company:{select:{id:true,name:true,active:true}}}});
    if(!user)return {ok:false};
    return {ok:true,userId:account.userId,...(issue?{session:await issue(tx,user)}:{})};
  },{timeout:15000});
}
