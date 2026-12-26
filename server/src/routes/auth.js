import { createHmac } from "node:crypto";
import {assertCustomerDemoRuntimeClosed} from "../customer-demo-runtime.js";
import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { auth } from "../middleware/auth.js";
import {staffAccount,staffError} from '../services/backoffice-staff-access.js';
import {createLoginAttemptGuard,guardIp,LOGIN_LOCK_MESSAGE} from '../services/login-attempt-guard.js';
import {createN40SupportHistoryHandler} from "../services/n40-support-history.mjs";
import {
  buildOtpAuthUri,
  consumeRecoveryCode,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCodes,
  verifyTotp
} from "../security/totp.js";

const router = Router();
const loginGuard=createLoginAttemptGuard({db:prisma});
// Σταθερό, έγκυρο bcrypt: ίδιος χρόνος απάντησης είτε υπάρχει το email είτε όχι.
const ABSENT_USER_HASH="$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW";
const SESSION_HOURS=12;
const SUPPORT_TOKEN_HOURS=2;
const ANDROID_CHAT_SESSION_DAYS=30;
const androidChatRefreshKey=()=>createHmac("sha256",process.env.JWT_SECRET)
  .update("myworkstation/android-chat/refresh/v1").digest();

function androidChatAccessToken(user,sessionId){
  const claims={id:user.id,sessionId,sessionVersion:user.sessionVersion};
  return jwt.sign({...claims,companyId:user.companyId,role:"OWNER",platformRole:"SUPER_ADMIN",
    isSuperAdmin:true,androidChatRemembered:true,fullName:user.fullName,email:user.email,tokenType:"BACKOFFICE_USER"},
    process.env.JWT_SECRET,{expiresIn:`${SESSION_HOURS}h`});
}

function ipAddress(req){
  if(req.headers["cf-connecting-ip"])return guardIp(req);
  const forwarded=req.headers["x-forwarded-for"];
  if(typeof forwarded==="string")return forwarded.split(",")[0].trim().slice(0,120);
  return String(req.ip||req.socket?.remoteAddress||"").slice(0,120)||null;
}

function deviceLabel(value){
  return String(value||"Άγνωστη συσκευή").trim().slice(0,80)||"Άγνωστη συσκευή";
}

function publicUser(user){
  return {
    id:user.id,
    email:user.email,
    fullName:user.fullName,
    role:user.role,
    platformAdmin:user.role==="SUPER_ADMIN",
    mustChangePassword:Boolean(user.mustChangePassword),
    company:user.company
  };
}

async function audit(req,{userId=null,email,event,success,deviceName=null}){
  await prisma.authAudit.create({
    data:{
      userId,
      email:String(email||"").toLowerCase().slice(0,190),
      event,
      success,
      deviceName:deviceLabel(deviceName),
      userAgent:String(req.headers["user-agent"]||"").slice(0,500)||null,
      ipAddress:ipAddress(req)
    }
  }).catch(()=>{});
}

export async function issueSession(user,req,deviceName,db=prisma){
  assertCustomerDemoRuntimeClosed(user);
  const account=user.role==='EMPLOYEE'?await staffAccount(db,user):null;
  if((account&&!account.active)||(!account&&user.email?.endsWith('@staff.myworkstation.invalid')))throw staffError(403,'STAFF_ACCESS_DENIED','Η προσωπική πρόσβαση δεν είναι ενεργή.');
  const staffAccess=Boolean(account);
  const expiresAt=new Date(Date.now()+SESSION_HOURS*60*60*1000);
  const session=await db.userSession.create({
    data:{
      userId:user.id,
      deviceName:deviceLabel(deviceName),
      userAgent:String(req.headers["user-agent"]||"").slice(0,500)||null,
      ipAddress:ipAddress(req),
      expiresAt
    }
  });
  const isSuperAdmin=user.role==="SUPER_ADMIN";
  const token=jwt.sign({
    id:user.id,
    companyId:user.companyId,
    role:isSuperAdmin?"OWNER":user.role,
    platformRole:user.role,
    isSuperAdmin,
    fullName:user.fullName,
    email:user.email,
    mustChangePassword:Boolean(user.mustChangePassword),
    tokenType:"BACKOFFICE_USER",
    ...(staffAccess?{staffAccess:true}:{}),
    sessionId:session.id,
    sessionVersion:user.sessionVersion
  },process.env.JWT_SECRET,{expiresIn:`${SESSION_HOURS}h`});
  return {token,user:{...publicUser(user),...(staffAccess?{staffAccess:true,username:account.username,company:{id:user.company.id,name:user.company.name}}:{})},session:{id:session.id,deviceName:session.deviceName,expiresAt}};
}

// Renew only an already authenticated, non-revoked BackOffice session. Keep the
// support scope identical to the verified token; a client cannot choose a company.
router.post("/renew",auth,async(req,res,next)=>{
  try{
    if(req.user.tokenType!=="BACKOFFICE_USER"||!req.user.sessionId||req.user.androidChatRemembered)return res.status(403).json({error:"Η ανανέωση αφορά μόνο ενεργή σύνδεση BackOffice."});
    const user=await prisma.user.findUnique({where:{id:req.user.id},include:{company:true}});
    const platformRole=req.user.platformRole||req.user.role;
    if(!user||user.role!==platformRole||user.sessionVersion!==req.user.sessionVersion||(!user.company.active&&user.role!=="SUPER_ADMIN"))return res.status(401).json({error:"Η συνεδρία δεν είναι πλέον ενεργή."});
    const supportContext=req.user.supportContext;
    if(supportContext&&user.role!=="SUPER_ADMIN")return res.status(403).json({error:"Η πρόσβαση υποστήριξης δεν είναι έγκυρη."});
    const extended=await prisma.userSession.updateMany({where:{id:req.user.sessionId,userId:user.id,revokedAt:null,expiresAt:{gt:new Date()}},data:{expiresAt:new Date(Date.now()+SESSION_HOURS*60*60*1000),lastSeenAt:new Date()}});
    if(extended.count!==1)return res.status(401).json({error:"Η συνεδρία δεν είναι πλέον ενεργή."});
    const base={id:user.id,companyId:user.companyId,role:user.role==="SUPER_ADMIN"?"OWNER":user.role,platformRole:user.role,isSuperAdmin:user.role==="SUPER_ADMIN",fullName:user.fullName,email:user.email,mustChangePassword:Boolean(user.mustChangePassword),tokenType:"BACKOFFICE_USER",sessionId:req.user.sessionId,sessionVersion:user.sessionVersion,...(req.user.staffAccess?{staffAccess:true}:{})};
    const platformToken=jwt.sign(base,process.env.JWT_SECRET,{expiresIn:`${SESSION_HOURS}h`});
    let ownerCompanyId=null;
    if(!supportContext&&user.role==="OWNER"&&req.user.ownerCompanyId&&req.user.ownerCompanyId!==user.companyId){
      const access=await prisma.$queryRaw`SELECT 1 FROM "OwnerCompanyAccess" a JOIN "Company" c ON c."id"=a."companyId" WHERE a."ownerId"=${user.id} AND a."companyId"=${req.user.ownerCompanyId} AND c."active"=TRUE LIMIT 1`;
      if(!access.length)return res.status(401).json({error:"Η πρόσβαση στην εταιρεία έληξε."});
      ownerCompanyId=req.user.ownerCompanyId;
    }
    const token=supportContext?jwt.sign({...base,companyId:supportContext.companyId,role:"OWNER",supportContext},process.env.JWT_SECRET,{expiresIn:`${SUPPORT_TOKEN_HOURS}h`}):ownerCompanyId?jwt.sign({...base,companyId:ownerCompanyId,ownerCompanyId},process.env.JWT_SECRET,{expiresIn:`${SESSION_HOURS}h`}):platformToken;
    res.json({token,...(supportContext?{platformToken}:{})});
  }catch(error){next(error)}
});

router.get("/owner-companies",auth,async(req,res,next)=>{
  try{
    if(req.user.role!=="OWNER"||req.user.isSuperAdmin||req.user.supportContext)return res.status(403).json({error:"Η επιλογή εταιρείας αφορά τον ιδιοκτήτη."});
    const user=await prisma.user.findUnique({where:{id:req.user.id},select:{companyId:true}});
    if(!user)return res.status(401).json({error:"Η συνεδρία δεν είναι ενεργή."});
    const access=await prisma.$queryRaw`SELECT "companyId" FROM "OwnerCompanyAccess" WHERE "ownerId"=${req.user.id}`;
    const ids=[...new Set([user.companyId,...access.map(row=>row.companyId)])];
    const companies=await prisma.company.findMany({where:{id:{in:ids},active:true},select:{id:true,name:true,taxId:true,stores:{where:{active:true},select:{id:true,name:true,city:true},orderBy:{name:"asc"}}},orderBy:{name:"asc"}});
    res.json({companies,currentCompanyId:req.user.companyId});
  }catch(error){next(error)}
});

router.post("/owner-companies/select",auth,async(req,res,next)=>{
  try{
    if(req.user.role!=="OWNER"||req.user.isSuperAdmin||req.user.supportContext||req.user.tokenType!=="BACKOFFICE_USER"||!req.user.sessionId)return res.status(403).json({error:"Η επιλογή εταιρείας αφορά μόνο τον ιδιοκτήτη."});
    const {companyId}=z.object({companyId:z.string().min(1)}).strict().parse(req.body||{});
    const user=await prisma.user.findUnique({where:{id:req.user.id},include:{company:true}});
    if(!user||user.role!=="OWNER")return res.status(401).json({error:"Η συνεδρία δεν είναι ενεργή."});
    if(companyId!==user.companyId){
      const access=await prisma.$queryRaw`SELECT 1 FROM "OwnerCompanyAccess" WHERE "ownerId"=${user.id} AND "companyId"=${companyId} LIMIT 1`;
      if(!access.length)return res.status(403).json({error:"Δεν έχεις πρόσβαση σε αυτή την εταιρεία."});
    }
    const company=await prisma.company.findFirst({where:{id:companyId,active:true}});
    if(!company)return res.status(404).json({error:"Δεν βρέθηκε ενεργή εταιρεία."});
    const token=jwt.sign({id:user.id,companyId,ownerCompanyId:companyId,role:"OWNER",platformRole:"OWNER",isSuperAdmin:false,fullName:user.fullName,email:user.email,mustChangePassword:Boolean(user.mustChangePassword),tokenType:"BACKOFFICE_USER",sessionId:req.user.sessionId,sessionVersion:user.sessionVersion},process.env.JWT_SECRET,{expiresIn:`${SESSION_HOURS}h`});
    await audit(req,{userId:user.id,email:user.email,event:"OWNER_COMPANY_SELECTED",success:true});
    res.json({token,user:{...publicUser(user),company}});
  }catch(error){next(error)}
});

router.post("/login", async (req,res,next)=>{
  try{
    const {email,password,deviceName}=z.object({
      email:z.string().email(),
      password:z.string().min(6),
      deviceName:z.string().max(80).optional()
    }).parse(req.body);
    const normalizedEmail=email.toLowerCase();
    const attempt={email:normalizedEmail,ip:guardIp(req)};
    if(await loginGuard.blocked(attempt)){
      await audit(req,{email:normalizedEmail,event:"PASSWORD_LOCKED",success:false,deviceName});
      return res.status(429).json({error:LOGIN_LOCK_MESSAGE,code:"LOGIN_LOCKED"});
    }
    const user=await prisma.user.findUnique({where:{email:normalizedEmail},include:{company:true}});
    if(!(await bcrypt.compare(password,user?.passwordHash||ABSENT_USER_HASH)) || !user){
      await loginGuard.failed(attempt);
      await audit(req,{email:normalizedEmail,event:"PASSWORD_REJECTED",success:false,deviceName});
      return res.status(401).json({error:"Λανθασμένο email ή κωδικός."});
    }

    await loginGuard.succeeded(attempt);
    assertCustomerDemoRuntimeClosed(user);
    const isSuperAdmin=user.role==="SUPER_ADMIN";
    if(!user.company.active && !isSuperAdmin){
      await audit(req,{userId:user.id,email:user.email,event:"COMPANY_INACTIVE",success:false,deviceName});
      return res.status(403).json({error:"Η συνδρομή της εταιρείας είναι ανενεργή. Επικοινωνήστε με το MyWorkStation."});
    }

    if(isSuperAdmin&&!user.totpEnabled){
      const secret=generateTotpSecret();
      const pendingSecret=encryptTotpSecret(secret);
      const setupToken=jwt.sign({id:user.id,purpose:"TOTP_SETUP",pendingSecret},process.env.JWT_SECRET,{expiresIn:"10m"});
      await audit(req,{userId:user.id,email:user.email,event:"TOTP_SETUP_STARTED",success:true,deviceName});
      return res.json({
        setupRequired:true,
        setupToken,
        secret,
        otpAuthUri:buildOtpAuthUri({email:user.email,secret}),
        user:{id:user.id,email:user.email,fullName:user.fullName,role:user.role}
      });
    }

    if(isSuperAdmin){
      const challengeToken=jwt.sign({id:user.id,purpose:"TOTP_CHALLENGE"},process.env.JWT_SECRET,{expiresIn:"5m"});
      await audit(req,{userId:user.id,email:user.email,event:"PASSWORD_ACCEPTED_MFA_REQUIRED",success:true,deviceName});
      return res.json({mfaRequired:true,challengeToken,user:{id:user.id,email:user.email,fullName:user.fullName,role:user.role}});
    }

    const result=await issueSession(user,req,deviceName);
    await audit(req,{
      userId:user.id,
      email:user.email,
      event:user.mustChangePassword?"TEMPORARY_PASSWORD_LOGIN":"LOGIN_SUCCESS",
      success:true,
      deviceName
    });
    res.json(result);
  }catch(e){next(e)}
});

router.post("/change-password",auth,async(req,res,next)=>{
  try{
    const {newPassword,confirmPassword,deviceName}=z.object({
      newPassword:z.string().min(10,"Ο νέος κωδικός πρέπει να έχει τουλάχιστον 10 χαρακτήρες.").max(100),
      confirmPassword:z.string().min(10).max(100),
      deviceName:z.string().max(80).optional()
    }).parse(req.body||{});
    if(newPassword!==confirmPassword)return res.status(400).json({error:"Οι δύο νέοι κωδικοί δεν είναι ίδιοι."});

    const user=await prisma.user.findUnique({where:{id:req.user.id},include:{company:true}});
    if(!user)return res.status(404).json({error:"Δεν βρέθηκε ο λογαριασμός."});
    if(user.role==="SUPER_ADMIN")return res.status(403).json({error:"Η αλλαγή αυτή αφορά λογαριασμούς πελατών."});
    if(await bcrypt.compare(newPassword,user.passwordHash)){
      return res.status(400).json({error:"Ο νέος κωδικός πρέπει να είναι διαφορετικός από τον προσωρινό."});
    }

    const updated=await prisma.user.update({
      where:{id:user.id},
      data:{
        passwordHash:await bcrypt.hash(newPassword,12),
        mustChangePassword:false,
        sessionVersion:{increment:1}
      },
      include:{company:true}
    });
    await prisma.userSession.updateMany({
      where:{userId:user.id,revokedAt:null},
      data:{revokedAt:new Date()}
    });
    const result=await issueSession(updated,req,deviceName||"Backoffice πελάτη");
    await audit(req,{userId:user.id,email:user.email,event:"TEMPORARY_PASSWORD_REPLACED",success:true,deviceName});
    res.json(result);
  }catch(error){next(error)}
});

router.post("/2fa/enable",async(req,res,next)=>{
  try{
    const {setupToken,code,deviceName}=z.object({
      setupToken:z.string().min(20),
      code:z.string().min(6).max(20),
      deviceName:z.string().max(80).optional()
    }).parse(req.body||{});
    const payload=jwt.verify(setupToken,process.env.JWT_SECRET);
    if(payload.purpose!=="TOTP_SETUP"||!payload.pendingSecret)return res.status(401).json({error:"Η διαδικασία ενεργοποίησης έληξε. Συνδέσου ξανά."});
    const user=await prisma.user.findUnique({where:{id:payload.id},include:{company:true}});
    if(!user||user.role!=="SUPER_ADMIN")return res.status(403).json({error:"Δεν επιτρέπεται ενεργοποίηση 2FA."});
    assertCustomerDemoRuntimeClosed(user);
    if(user.totpEnabled)return res.status(409).json({error:"Το 2FA είναι ήδη ενεργό."});
    if(await loginGuard.blocked({userId:user.id}))return res.status(429).json({error:LOGIN_LOCK_MESSAGE,code:"LOGIN_LOCKED"});
    const secret=decryptTotpSecret(payload.pendingSecret);
    if(!verifyTotp(secret,code)){
      await loginGuard.failed({userId:user.id});
      await audit(req,{userId:user.id,email:user.email,event:"TOTP_SETUP_REJECTED",success:false,deviceName});
      return res.status(401).json({error:"Ο εξαψήφιος κωδικός δεν είναι σωστός. Περίμενε τον επόμενο και δοκίμασε ξανά."});
    }
    const recoveryCodes=generateRecoveryCodes();
    const recoveryHashes=await hashRecoveryCodes(recoveryCodes);
    const updated=await prisma.user.update({
      where:{id:user.id},
      data:{
        totpSecret:encryptTotpSecret(secret),
        totpEnabled:true,
        totpRecoveryCodes:JSON.stringify(recoveryHashes),
        sessionVersion:{increment:1}
      },
      include:{company:true}
    });
    const result=await issueSession(updated,req,deviceName);
    await audit(req,{userId:user.id,email:user.email,event:"TOTP_ENABLED_LOGIN_SUCCESS",success:true,deviceName});
    res.json({...result,recoveryCodes});
  }catch(error){
    if(error?.name==="JsonWebTokenError"||error?.name==="TokenExpiredError")return res.status(401).json({error:"Η διαδικασία ενεργοποίησης έληξε. Συνδέσου ξανά."});
    next(error);
  }
});

router.post("/2fa/verify",async(req,res,next)=>{
  try{
    const {challengeToken,code,deviceName,rememberAndroidChat}=z.object({
      challengeToken:z.string().min(20),
      code:z.string().min(6).max(20),
      deviceName:z.string().max(80).optional(),
      rememberAndroidChat:z.boolean().optional()
    }).parse(req.body||{});
    const payload=jwt.verify(challengeToken,process.env.JWT_SECRET);
    if(payload.purpose!=="TOTP_CHALLENGE")return res.status(401).json({error:"Η επιβεβαίωση έληξε. Συνδέσου ξανά."});
    const user=await prisma.user.findUnique({where:{id:payload.id},include:{company:true}});
    if(!user||user.role!=="SUPER_ADMIN"||!user.totpEnabled||!user.totpSecret)return res.status(403).json({error:"Το 2FA δεν είναι διαθέσιμο."});

    assertCustomerDemoRuntimeClosed(user);
    if(await loginGuard.blocked({userId:user.id})){
      await audit(req,{userId:user.id,email:user.email,event:"TOTP_LOCKED",success:false,deviceName});
      return res.status(429).json({error:LOGIN_LOCK_MESSAGE,code:"LOGIN_LOCKED"});
    }
    let accepted=verifyTotp(decryptTotpSecret(user.totpSecret),code);
    let usedRecovery=false;
    let remainingRecoveryCodes=user.totpRecoveryCodes;
    if(!accepted){
      const recovery=await consumeRecoveryCode(user.totpRecoveryCodes,code);
      accepted=recovery.matched;
      usedRecovery=recovery.matched;
      remainingRecoveryCodes=recovery.remaining;
    }
    if(!accepted){
      await loginGuard.failed({userId:user.id});
      await audit(req,{userId:user.id,email:user.email,event:"TOTP_REJECTED",success:false,deviceName});
      return res.status(401).json({error:"Ο κωδικός 2FA δεν είναι σωστός."});
    }
    await loginGuard.succeeded({userId:user.id});
    if(usedRecovery){
      await prisma.user.update({where:{id:user.id},data:{totpRecoveryCodes:remainingRecoveryCodes}});
    }
    const result=await issueSession(user,req,deviceName);
    await audit(req,{userId:user.id,email:user.email,event:usedRecovery?"RECOVERY_LOGIN_SUCCESS":"TOTP_LOGIN_SUCCESS",success:true,deviceName});
    if(rememberAndroidChat&&!user.mustChangePassword){
      const expiresAt=new Date(Date.now()+ANDROID_CHAT_SESSION_DAYS*86400000);
      const updated=await prisma.userSession.updateMany({
        where:{id:result.session.id,userId:user.id,revokedAt:null},
        data:{expiresAt}
      });
      if(updated.count!==1)return res.status(401).json({error:"Η συνεδρία δεν είναι πλέον ενεργή."});
      const refreshToken=jwt.sign({id:user.id,sessionId:result.session.id,sessionVersion:user.sessionVersion},
        androidChatRefreshKey(),{algorithm:"HS256",audience:"android-chat-refresh",expiresIn:`${ANDROID_CHAT_SESSION_DAYS}d`});
      return res.json({...result,token:androidChatAccessToken(user,result.session.id),session:{...result.session,expiresAt},refreshToken,usedRecovery});
    }
    res.json({...result,usedRecovery});
  }catch(error){
    if(error?.name==="JsonWebTokenError"||error?.name==="TokenExpiredError")return res.status(401).json({error:"Η επιβεβαίωση έληξε. Συνδέσου ξανά."});
    next(error);
  }
});

router.post("/android-chat/refresh",async(req,res,next)=>{
  try{
    const refreshToken=req.body?.refreshToken;
    if(typeof refreshToken!=="string"||refreshToken.length>4096)return res.sendStatus(401);
    const claims=jwt.verify(refreshToken,androidChatRefreshKey(),{algorithms:["HS256"],audience:"android-chat-refresh"});
    const user=await prisma.user.findUnique({where:{id:claims.id}});
    if(!user||user.role!=="SUPER_ADMIN"||!user.totpEnabled||user.mustChangePassword||
      user.sessionVersion!==claims.sessionVersion)return res.sendStatus(401);
    assertCustomerDemoRuntimeClosed(user);
    const updated=await prisma.userSession.updateMany({
      where:{id:claims.sessionId,userId:user.id,revokedAt:null,expiresAt:{gt:new Date()},
        user:{role:"SUPER_ADMIN",sessionVersion:claims.sessionVersion,totpEnabled:true,mustChangePassword:false}},
      data:{lastSeenAt:new Date()}
    });
    if(updated.count!==1)return res.sendStatus(401);
    res.json({token:androidChatAccessToken(user,claims.sessionId)});
  }catch(error){
    if(["JsonWebTokenError","TokenExpiredError","NotBeforeError"].includes(error?.name))return res.sendStatus(401);
    next(error);
  }
});

router.get("/security/n40-stock-support-history",auth,createN40SupportHistoryHandler({prisma}));

router.get("/security",auth,async(req,res,next)=>{
  try{
    if(!req.user.isSuperAdmin)return res.status(403).json({error:"Απαιτείται Platform Super Admin."});
    const [user,sessions,audits]=await Promise.all([
      prisma.user.findUnique({where:{id:req.user.id},select:{totpEnabled:true,totpRecoveryCodes:true}}),
      prisma.userSession.findMany({where:{userId:req.user.id},orderBy:{createdAt:"desc"},take:30}),
      prisma.authAudit.findMany({where:{userId:req.user.id},orderBy:{createdAt:"desc"},take:30})
    ]);
    let recoveryCount=0;
    try{recoveryCount=JSON.parse(user?.totpRecoveryCodes||"[]").length}catch{}
    res.json({
      totpEnabled:!!user?.totpEnabled,
      recoveryCount,
      currentSessionId:req.user.sessionId,
      sessions:sessions.map(session=>({
        id:session.id,
        deviceName:session.deviceName,
        ipAddress:session.ipAddress,
        createdAt:session.createdAt,
        lastSeenAt:session.lastSeenAt,
        expiresAt:session.expiresAt,
        revokedAt:session.revokedAt,
        current:session.id===req.user.sessionId
      })),
      audits
    });
  }catch(error){next(error)}
});

router.post("/sessions/:sessionId/revoke",auth,async(req,res,next)=>{
  try{
    if(!req.user.isSuperAdmin)return res.status(403).json({error:"Απαιτείται Platform Super Admin."});
    const session=await prisma.userSession.findFirst({where:{id:req.params.sessionId,userId:req.user.id}});
    if(!session)return res.status(404).json({error:"Δεν βρέθηκε η συσκευή."});
    await prisma.userSession.update({where:{id:session.id},data:{revokedAt:new Date()}});
    await audit(req,{userId:req.user.id,email:req.user.email,event:"SESSION_REVOKED",success:true,deviceName:session.deviceName});
    res.json({ok:true,current:session.id===req.user.sessionId});
  }catch(error){next(error)}
});

router.post("/sessions/revoke-others",auth,async(req,res,next)=>{
  try{
    if(!req.user.isSuperAdmin)return res.status(403).json({error:"Απαιτείται Platform Super Admin."});
    const result=await prisma.userSession.updateMany({
      where:{userId:req.user.id,id:{not:req.user.sessionId},revokedAt:null},
      data:{revokedAt:new Date()}
    });
    await audit(req,{userId:req.user.id,email:req.user.email,event:"OTHER_SESSIONS_REVOKED",success:true,deviceName:"Platform Admin"});
    res.json({ok:true,count:result.count});
  }catch(error){next(error)}
});

router.post("/logout",auth,async(req,res,next)=>{
  try{
    if(req.user.sessionId){
      await prisma.userSession.updateMany({where:{id:req.user.sessionId,userId:req.user.id},data:{revokedAt:new Date()}});
    }
    res.json({ok:true});
  }catch(error){next(error)}
});

export default router;
