import {ensureChatAccess,chatAccessRevoked,chatAccessRoster} from "../chat-access.mjs";
import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {chatGroupRoster} from "../chat-groups.mjs";
import {ensureChatGroups,mountChatGroups} from "../chat-groups.mjs";
import {ensureChatNotificationPreferences,mutedChatUsers,setChatTopicMuted} from "../chat-notification-preferences.js";
import {categoryTopic,chatTopic,topicRow} from '../chat-topics.mjs';
import {searchChatMessages,forwardChatMessage,forwardInput} from "../chat-search-forward.mjs";
import {mobileChatStores} from "../chat-mobile.mjs";
import {ensureStoreChatInteractions,chatSendContext,chatMessageId,acknowledgeChatDelivery,setChatReaction} from "../chat-interactions.mjs";
import {sendNativeChatPush,nativePushStatus} from '../native-chat-push.mjs';
import {renewChatOperatorSession} from '../chat-operator-auth.mjs';
import {parseVoiceAttachment} from '../chat-voice.mjs';
import {parseVideoAttachment} from '../chat-video.mjs';
import {mobileUploads} from "./mobile-invoice-upload.js";
import crypto from "node:crypto";
import {greeceRangeDate} from "../../../shared/greece-time.mjs";
import express from "express";
import {prisma} from "../prisma.js";
import {companyModuleState,effectiveModuleEnabled,isPlatformSuperAdmin,requireStoreModule} from "../middleware/module-access.js";
import {ensureStoreChatPushSchema,saveStoreChatPushSubscription,sendStoreChatPush,storeChatPushPublicKey} from "../store-chat-push.js";

const router=express.Router();
const TYPES=new Set(["GENERAL","SHIFT","CASH","INVOICE","PAYMENT","STOCK_SHORTAGE","EQUIPMENT","ORDER","ANNOUNCEMENT","INCIDENT","CLEANING_TASKS"]);
const ATTACHMENT_TYPES=new Set(["image/jpeg","image/png","image/webp","application/pdf"]),MAX_ATTACHMENT_BYTES=7*1024*1024;

export async function ensureStoreChatSchema(){
  await ensureStoreChatPushSchema();
  await ensureChatNotificationPreferences();
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreChatMessage" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"senderId" TEXT NOT NULL,"category" TEXT NOT NULL DEFAULT 'GENERAL',"body" TEXT NOT NULL,"important" BOOLEAN NOT NULL DEFAULT false,"pinned" BOOLEAN NOT NULL DEFAULT false,"completed" BOOLEAN NOT NULL DEFAULT false,"createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMP NOT NULL DEFAULT NOW())`);
  for(const sql of [`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "attachmentName" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "cashDay" DATE`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "attachmentMimeType" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "attachmentSize" INTEGER`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "attachmentChecksum" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "attachmentData" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "completedBy" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "completedAt" TIMESTAMP`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "aiReaderJobId" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "aiReaderSentBy" TEXT`,`ALTER TABLE "StoreChatMessage" ADD COLUMN IF NOT EXISTS "aiReaderSentAt" TIMESTAMP`])await prisma.$executeRawUnsafe(sql);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StoreChatMessage_store_created_idx" ON "StoreChatMessage" ("storeId","createdAt")`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreChatRead" ("messageId" TEXT NOT NULL,"userId" TEXT NOT NULL,"readAt" TIMESTAMP NOT NULL DEFAULT NOW(),PRIMARY KEY ("messageId","userId"))`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreChatTask" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"messageId" TEXT NOT NULL UNIQUE,"title" TEXT NOT NULL,"status" TEXT NOT NULL DEFAULT 'OPEN',"createdBy" TEXT NOT NULL,"createdAt" TIMESTAMP NOT NULL DEFAULT NOW(),"completedBy" TEXT,"completedAt" TIMESTAMP)`);
  for(const column of ['"assigneeEmployeeId" TEXT','"assignedBy" TEXT','"assignedAt" TIMESTAMP'])await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatTask" ADD COLUMN IF NOT EXISTS ${column}`);
  await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "StoreChatTask_store_status_idx" ON "StoreChatTask" ("storeId","status","createdAt")`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreChatSettings" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"invoiceAiReaderEnabled" BOOLEAN NOT NULL DEFAULT false,"updatedBy" TEXT,"updatedAt" TIMESTAMP NOT NULL DEFAULT NOW())`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "announcementAcknowledgementRequired" BOOLEAN NOT NULL DEFAULT false`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "photosEnabled" BOOLEAN NOT NULL DEFAULT true`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "pdfEnabled" BOOLEAN NOT NULL DEFAULT true`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "downloadsEnabled" BOOLEAN NOT NULL DEFAULT true`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "employeeDownloadsEnabled" BOOLEAN NOT NULL DEFAULT false`);
  await prisma.$executeRawUnsafe(`ALTER TABLE "StoreChatSettings" ADD COLUMN IF NOT EXISTS "employeeTaskCreationEnabled" BOOLEAN NOT NULL DEFAULT true`);
  await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreChatAcknowledgement" ("messageId" TEXT NOT NULL,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"userId" TEXT NOT NULL,"acknowledgedAt" TIMESTAMP NOT NULL DEFAULT NOW(),PRIMARY KEY ("messageId","userId"))`);
  await ensureStoreChatInteractions(prisma);
  await ensureChatGroups(prisma);
  await ensureChatAccess(prisma);
}
// Read-only delegated Chat. Participation is its own right; auth admitted the exact request.
const readsOnly=req=>req.user?.staffAccess===true&&req.staffOwnerAction!=="chat.participate";
async function storeFor(req,res){const id=String(req.params.storeId||req.body?.storeId||"");if(req.user?.staffAccess===true&&req.staffOwnerAction==="chat.participate"){if(req.user.storeId!==id)throw staffError();await requireStaffGrant(prisma,req.user,id,"chat.participate");}else if(req.user?.staffAccess===true){if(req.method!=='GET'||req.user.storeId!==id||req.staffGrant?.capability!=='chat.read'||!/^\/api\/store-chat\/stores\/[^/]+\/messages(?:\/search|\/[^/]+\/attachment)?$/.test(String(req.originalUrl||'').split('?')[0]))throw staffError();await requireStaffGrant(prisma,req.user,id,'chat.read');}if(!id){res.status(400).json({error:"Δεν προσδιορίστηκε κατάστημα."});return null;}const store=await prisma.store.findUnique({where:{id},select:{id:true,companyId:true,name:true}}),user=req.user||{};if(!store||(!isPlatformSuperAdmin(user)&&String(user.companyId)!==String(store.companyId))||(user.tokenType==="STORE_OPERATOR"&&String(user.storeId)!==String(id))){res.status(404).json({error:"Δεν βρέθηκε κατάστημα."});return null;}
 if(await chatAccessRevoked(prisma,store,user.id)){
   res.status(403).json({error:"Η πρόσβαση στο Chat αυτού του καταστήματος έχει ανακληθεί.",code:"STORE_CHAT_ACCESS_REVOKED"});
   return null;
 }
 return store;
}
function canPin(user){return isPlatformSuperAdmin(user)||(user?.tokenType!=="STORE_OPERATOR"&&user?.role==="OWNER")}
function canDownload(user,settings){if(isPlatformSuperAdmin(user))return true;if(!settings.downloadsEnabled)return false;if(user?.tokenType==="STORE_OPERATOR")return settings.employeeDownloadsEnabled;return user?.role==="OWNER"}
function canCreateTask(user,settings){return user?.tokenType!=="STORE_OPERATOR"||settings.employeeTaskCreationEnabled}
async function audit(req,store,action,details,db=prisma){await db.$executeRaw`INSERT INTO "WorkforceAuditLog" ("id","companyId","storeId","actorUserId","action","entityType","entityId","afterJson","createdAt") VALUES (${`chat-${Date.now()}-${Math.random().toString(36).slice(2)}`},${store.companyId},${store.id},${req.user.id},${action},'STORE_CHAT',${details.messageId||null},${JSON.stringify(details)}::jsonb,NOW())`}
async function chatSettings(store){const rows=await prisma.$queryRaw`SELECT "invoiceAiReaderEnabled","announcementAcknowledgementRequired","photosEnabled","pdfEnabled","downloadsEnabled","employeeDownloadsEnabled","employeeTaskCreationEnabled","updatedAt" FROM "StoreChatSettings" WHERE "storeId"=${store.id} AND "companyId"=${store.companyId} LIMIT 1`,row=rows[0];return {invoiceAiReaderEnabled:Boolean(row?.invoiceAiReaderEnabled),announcementAcknowledgementRequired:Boolean(row?.announcementAcknowledgementRequired),photosEnabled:row?.photosEnabled??true,pdfEnabled:row?.pdfEnabled??true,downloadsEnabled:row?.downloadsEnabled??true,employeeDownloadsEnabled:Boolean(row?.employeeDownloadsEnabled),employeeTaskCreationEnabled:row?.employeeTaskCreationEnabled??true,updatedAt:row?.updatedAt||null}}
async function storeHasAiReader(req,store){if(isPlatformSuperAdmin(req.user))return true;const state=await companyModuleState(store.companyId);if(!state?.licenseAllowed)return false;const rows=await prisma.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${store.id} AND "moduleKey"='AI_READER' LIMIT 1`,row=rows[0],override=row?{...row,configured:true}:{configured:false};return effectiveModuleEnabled(state.activeModules.includes("AI_READER"),override)}

function parseAttachment(value){
  if(!value)return null;
  const name=String(value.name||value.filename||"αρχείο").replace(/[\r\n"\\]/g,"_").slice(0,180),mimeType=String(value.mimeType||"").toLowerCase();
  if(!ATTACHMENT_TYPES.has(mimeType))throw Object.assign(new Error("Επιτρέπονται μόνο φωτογραφίες JPG/PNG/WEBP και PDF."),{status:400});
  const match=String(value.dataUrl||"").match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
  if(!match||match[1].toLowerCase()!==mimeType)throw Object.assign(new Error("Μη έγκυρο αρχείο Chat."),{status:400});
  const buffer=Buffer.from(match[2],"base64");
  if(!buffer.length||buffer.length>MAX_ATTACHMENT_BYTES)throw Object.assign(new Error("Το αρχείο πρέπει να είναι έως 7 MB."),{status:400});
  const valid=mimeType==="application/pdf"?buffer.subarray(0,5).toString()==="%PDF-":mimeType==="image/jpeg"?buffer[0]===0xff&&buffer[1]===0xd8:mimeType==="image/png"?buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):buffer.subarray(0,4).toString()==="RIFF"&&buffer.subarray(8,12).toString()==="WEBP";
  if(!valid)throw Object.assign(new Error("Το περιεχόμενο του αρχείου δεν συμφωνεί με τον τύπο του."),{status:400});
  return {name,mimeType,size:buffer.length,checksum:crypto.createHash("sha256").update(buffer).digest("hex"),data:match[2]};
}


function mayForward(user){return !user?.staffAccess&&user?.tokenType==="BACKOFFICE_USER"&&(["OWNER","ADMIN","MANAGER"].includes(user.role)||isPlatformSuperAdmin(user))}
async function forwardTargets(req,source){
 if(!mayForward(req.user))return [];
 const result=await mobileChatStores(req.user),platform=isPlatformSuperAdmin(req.user)&&!req.user.supportContext;
 return result.stores.filter(s=>s.id!==source.id&&(platform||s.companyId===source.companyId)).map(({id,name,companyId,companyName})=>({id,name,companyId,companyName}));
}
async function selectedChatStore(req,res){
 const store=await storeFor(req,res);if(!store)return null;
 if(req.user.supportContext&&String(req.user.companyId)!==store.companyId){res.status(404).json({error:"Δεν βρέθηκε κατάστημα."});return null;}
 return store;
}
async function checkedChatModule(req,res,id){
 const probe=Object.create(req);Object.defineProperties(probe,{params:{value:{storeId:id}},body:{value:{}},query:{value:{}}});
 let allowed=false;await requireStoreModule("STORE_CHAT")(probe,res,error=>{if(error)throw error;allowed=true});
 return allowed?probe.targetStore:null;
}
function canModerate(user) {
 return canPin(user)&&!user.supportContext&&!user.staffAccess;
}
async function accessModerationStore(req,res){
 if(!canModerate(req.user)){
   res.status(403).json({error:"Δεν έχεις δικαίωμα διαχείρισης πρόσβασης στο Chat."});
   return null;
 }
 const store=await selectedChatStore(req,res);
 return store&&await checkedChatModule(req,res,store.id)?store:null;
}
router.get("/stores/:storeId/access-moderation",async(req,res,next)=>{try{
 res.setHeader("Cache-Control","no-store, private");
 const store=await accessModerationStore(req,res);
 if(!store)return;
 const members=await chatAccessRoster(prisma,store,req.user.id,isPlatformSuperAdmin(req.user));
 res.json({members});
}catch(error){next(error)}});
router.put("/stores/:storeId/access-moderation",async(req,res,next)=>{try{
 const store=await accessModerationStore(req,res);
 if(!store)return;
 const {userId,revoked}=req.body||{};
 if(typeof userId!=="string"||!userId||userId.length>120||typeof revoked!=="boolean"){
   return res.status(400).json({error:"Μη έγκυρη αλλαγή πρόσβασης στο Chat."});
 }
 const found=await prisma.$transaction(async tx=>{
   const members=await chatAccessRoster(tx,store,req.user.id,isPlatformSuperAdmin(req.user));
   if(!members.some(member=>member.id===userId))return false;
   const changed=revoked
     ? await tx.$executeRaw`INSERT INTO "StoreChatAccessRevocation" ("companyId","storeId","userId")
         VALUES (${store.companyId},${store.id},${userId}) ON CONFLICT DO NOTHING`
     : await tx.$executeRaw`DELETE FROM "StoreChatAccessRevocation" WHERE "companyId"=${store.companyId}
         AND "storeId"=${store.id} AND "userId"=${userId}`;
   if(changed)await audit(req,store,revoked?"STORE_CHAT_ACCESS_REVOKED":"STORE_CHAT_ACCESS_RESTORED",{userId},tx);
   return true;
 });
 if(!found)return res.status(404).json({error:"Ο χρήστης δεν είναι διαθέσιμος για διαχείριση πρόσβασης."});
 res.json({ok:true});
}catch(error){next(error)}});
mountChatGroups(router, {
  db:prisma, selectStore:selectedChatStore, checkModule:checkedChatModule,
  canModerate,
  auditModeration:audit,
  canManage:user=>canPin(user)||(user?.tokenType!=="STORE_OPERATOR"&&user?.role==="MANAGER"),
});
router.get("/stores/:storeId/messages/search",async(req,res,next)=>{try{
 res.setHeader("Cache-Control","no-store, private");
 const store=await selectedChatStore(req,res);if(!store)return;if(!await checkedChatModule(req,res,store.id))return;
 const result=await searchChatMessages(prisma,store,req.query.q,req.query.before,req.query.topic);
 if(readsOnly(req))await requireStaffGrant(prisma,req.user,store.id,'chat.read');
 res.json({...result,...(readsOnly(req)?{companyId:store.companyId,storeId:store.id}:{})});
}catch(e){if(e?.meta?.code==="57014"||e?.code==="57014")return res.status(503).json({error:"Η αναζήτηση χρειάζεται πιο συγκεκριμένο κείμενο. Δοκίμασε ξανά."});next(e)}});
router.get("/stores/:storeId/forward-targets",async(req,res,next)=>{try{
 res.setHeader("Cache-Control","no-store, private");const store=await selectedChatStore(req,res);if(!store)return;if(!await checkedChatModule(req,res,store.id))return;
 res.json({store,stores:await forwardTargets(req,store)});
}catch(e){next(e)}});
router.post("/stores/:storeId/messages/:messageId/forward",async(req,res,next)=>{try{
 res.setHeader("Cache-Control","no-store, private");
 const source=await selectedChatStore(req,res);if(!source)return;
 if(!mayForward(req.user))return res.status(403).json({error:"Δεν υπάρχει δικαίωμα προώθησης σε άλλη συνομιλία."});
 if(!await checkedChatModule(req,res,source.id))return;
 const input=forwardInput(req.body),eligible=await forwardTargets(req,source),candidate=eligible.find(s=>s.id===input.targetStoreId&&s.companyId===input.targetCompanyId);
 if(!candidate)return res.status(404).json({error:"Δεν βρέθηκε διαθέσιμη συνομιλία προορισμού."});
 const target=await checkedChatModule(req,res,candidate.id);if(!target)return;target.name=candidate.name;
 const sourceSettings=await chatSettings(source),targetSettings=await chatSettings(target);
 const result=await forwardChatMessage(prisma,{source,target,user:req.user,messageId:req.params.messageId,requestId:input.requestId,topic:input.topic,attachmentPolicy:{canCopyAttachment:canDownload(req.user,sourceSettings),photosEnabled:targetSettings.photosEnabled,pdfEnabled:targetSettings.pdfEnabled}},
  (tx,id)=>audit(req,target,"STORE_CHAT_MESSAGE_FORWARDED",{messageId:id,category:input.topic||"GENERAL"},tx));
 if(!result.replayed){
  await sendStoreChatPush({store:target,senderId:req.user.id,messageId:result.id,topic:result.topic}).catch(()=>({attempted:0,delivered:0}));
  if(nativePushStatus().configured)setImmediate(()=>{sendNativeChatPush({store:target,senderId:req.user.id,messageId:result.id,topic:result.topic}).catch(()=>{});});
 }
 res.status(result.replayed?200:201).json(result);
}catch(e){next(e)}});

// Recent messages by others that this user has not opened, for the till's sound reminder.
router.get("/stores/:storeId/unread",async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const rows=await prisma.$queryRaw`SELECT m."category",COUNT(*)::int AS "count" FROM "StoreChatMessage" m
    WHERE m."companyId"=${store.companyId} AND m."storeId"=${store.id} AND m."senderId"<>${req.user.id} AND m."createdAt">NOW()-INTERVAL '24 hours'
      AND NOT EXISTS(SELECT 1 FROM "StoreChatRead" r WHERE r."messageId"=m."id" AND r."userId"=${req.user.id}) GROUP BY m."category"`;
  const muted=rows.length?await prisma.$queryRaw`SELECT "topic" FROM "StoreChatMutedTopic" WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "userId"=${req.user.id}`:[];
  const silent=new Set(muted.map(row=>row.topic));
  res.setHeader("Cache-Control","no-store, private");
  res.json({storeId:store.id,count:rows.reduce((sum,row)=>silent.has(categoryTopic(row.category))?sum:sum+Number(row.count),0)});
}catch(error){next(error)}});

router.get("/stores/:storeId/messages",async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const topic=chatTopic(req.query.topic);
  // Προαιρετικό διάστημα ημερών (ώρα Ελλάδας), ώστε παλιά αδιάβαστα να μην κρύβουν τα ζητούμενα.
  const chatDay=(value,end)=>value==null||value===""?null:/^\d{4}-\d{2}-\d{2}$/.test(String(value))?greeceRangeDate(String(value),end):greeceRangeDate("");
  const dayFrom=chatDay(req.query.from,false),dayTo=chatDay(req.query.to,true);
  const requested=Number(req.query.limit||100),limit=Number.isFinite(requested)?Math.min(Math.max(Math.trunc(requested),1),200):100;
  const fetched=await prisma.$queryRaw`
    WITH timeline AS MATERIALIZED (
      SELECT candidate."id" FROM "StoreChatMessage" candidate
      WHERE candidate."companyId"=${store.companyId} AND candidate."storeId"=${store.id}
      AND (${topic}::text IS NULL OR CASE WHEN candidate."category" IN ('CASH','SHIFT') THEN 'CASH' WHEN candidate."category" IN ('INVOICE','CLEANING_TASKS') THEN candidate."category" ELSE 'GENERAL' END=${topic})
      AND (${dayFrom}::timestamptz IS NULL OR candidate."createdAt">=(${dayFrom}::timestamptz AT TIME ZONE 'UTC')) AND (${dayTo}::timestamptz IS NULL OR candidate."createdAt"<=(${dayTo}::timestamptz AT TIME ZONE 'UTC'))
      ORDER BY (candidate."senderId"=${req.user.id} OR EXISTS(SELECT 1 FROM "StoreChatRead" mine WHERE mine."messageId"=candidate."id" AND mine."userId"=${req.user.id})) ASC,candidate."pinned" DESC,candidate."createdAt" DESC
      LIMIT ${limit}
    ), pin_candidates AS MATERIALIZED (
      SELECT pin."id" FROM "StoreChatMessage" pin WHERE pin."companyId"=${store.companyId} AND pin."storeId"=${store.id} AND pin."pinned"=true AND pin."category"='ANNOUNCEMENT'
      ORDER BY pin."createdAt" DESC LIMIT 20
    )
    SELECT EXISTS(SELECT 1 FROM timeline candidate WHERE candidate."id"=m."id") AS "inTimeline",m."id",m."senderId",COALESCE(NULLIF(su."fullName",''),NULLIF(su."email",''),NULLIF(so."displayName",''),m."senderId") AS "senderName",
      m."category",m."body",(m."forwardBinding" IS NOT NULL) AS "forwarded",m."replyToId",(m."senderId"=${req.user.id}) AS "ownMessage",
      CASE WHEN parent."id" IS NULL THEN NULL ELSE json_build_object('id',parent."id",'category',parent."category",'senderName',COALESCE(NULLIF(pu."fullName",''),NULLIF(po."displayName",''),'Χρήστης'),'body',LEFT(parent."body",280),'attachmentName',parent."attachmentName") END AS "replyTo",m."important",m."pinned",m."completed",m."completedAt",m."completedBy",m."aiReaderJobId",m."aiReaderSentAt",m."aiReaderSentBy",
      COALESCE(NULLIF(au."fullName",''),NULLIF(au."email",''),NULLIF(ao."displayName",''),m."aiReaderSentBy") AS "aiReaderSentByName",
      COALESCE(NULLIF(cu."fullName",''),NULLIF(cu."email",''),NULLIF(co."displayName",''),m."completedBy") AS "completedByName",
      t."assigneeEmployeeId" AS "taskAssigneeEmployeeId",te."fullName" AS "taskAssigneeName",t."assignedBy" AS "taskAssignedBy",t."assignedAt" AS "taskAssignedAt",
      t."id" AS "taskId",t."title" AS "taskTitle",t."status" AS "taskStatus",t."createdAt" AS "taskCreatedAt",t."completedAt" AS "taskCompletedAt",t."completedBy" AS "taskCompletedBy",
      COALESCE(NULLIF(tu."fullName",''),NULLIF(tu."email",''),NULLIF(to2."displayName",''),t."createdBy") AS "taskCreatedByName",
      COALESCE(NULLIF(tcu."fullName",''),NULLIF(tcu."email",''),NULLIF(tco."displayName",''),t."completedBy") AS "taskCompletedByName",
      m."createdAt",m."attachmentName",m."attachmentMimeType",m."attachmentSize",
      (m."attachmentData" IS NOT NULL) AS "hasAttachment",
      (m."senderId"=${req.user.id} OR EXISTS(SELECT 1 FROM "StoreChatRead" mine WHERE mine."messageId"=m."id" AND mine."userId"=${req.user.id})) AS "readByMe",
      (m."senderId"=${req.user.id} OR EXISTS(SELECT 1 FROM "StoreChatAcknowledgement" mine WHERE mine."messageId"=m."id" AND mine."companyId"=m."companyId" AND mine."storeId"=m."storeId" AND mine."userId"=${req.user.id})) AS "acknowledgedByMe",
      (SELECT COALESCE(json_agg(json_build_object('id',a."userId",'name',COALESCE(NULLIF(u2."fullName",''),NULLIF(u2."email",''),NULLIF(o2."displayName",''),a."userId"),'acknowledgedAt',a."acknowledgedAt") ORDER BY a."acknowledgedAt"),'[]'::json)
        FROM "StoreChatAcknowledgement" a
        LEFT JOIN "User" u2 ON u2."id"=a."userId" AND u2."companyId"=m."companyId"
        LEFT JOIN "StoreOperatorCredential" o2 ON o2."id"=a."userId" AND o2."companyId"=m."companyId" AND o2."storeId"=m."storeId"
        WHERE a."messageId"=m."id" AND a."companyId"=m."companyId" AND a."storeId"=m."storeId") AS "acknowledgements",
      (m."senderId"=${req.user.id} OR EXISTS(SELECT 1 FROM "StoreChatDelivery" mine WHERE mine."messageId"=m."id" AND mine."userId"=${req.user.id} AND mine."companyId"=m."companyId" AND mine."storeId"=m."storeId")) AS "deliveredByMe",
      (SELECT COALESCE(json_agg(json_build_object('id',d."userId",'name',COALESCE(NULLIF(du."fullName",''),NULLIF(dop."displayName",''),'Χρήστης'),'deliveredAt',d."deliveredAt") ORDER BY d."deliveredAt"),'[]'::json)
       FROM "StoreChatDelivery" d LEFT JOIN "User" du ON du."id"=d."userId" AND du."companyId"=m."companyId"
       LEFT JOIN "StoreOperatorCredential" dop ON dop."id"=d."userId" AND dop."companyId"=m."companyId" AND dop."storeId"=m."storeId"
       WHERE d."messageId"=m."id" AND d."companyId"=m."companyId" AND d."storeId"=m."storeId" AND d."userId"<>m."senderId") AS "deliveries",
      (SELECT COALESCE(json_agg(json_build_object('id',rx."userId",'name',COALESCE(NULLIF(ru."fullName",''),NULLIF(rop."displayName",''),'Χρήστης'),'reaction',rx."reaction",'mine',rx."userId"=${req.user.id}) ORDER BY rx."updatedAt"),'[]'::json)
       FROM "StoreChatReaction" rx LEFT JOIN "User" ru ON ru."id"=rx."userId" AND ru."companyId"=m."companyId"
       LEFT JOIN "StoreOperatorCredential" rop ON rop."id"=rx."userId" AND rop."companyId"=m."companyId" AND rop."storeId"=m."storeId"
       WHERE rx."messageId"=m."id" AND rx."companyId"=m."companyId" AND rx."storeId"=m."storeId") AS "reactions",
      (SELECT COALESCE(json_agg(json_build_object('id',r."userId",'name',COALESCE(NULLIF(u."fullName",''),NULLIF(u."email",''),NULLIF(o."displayName",''),r."userId")) ORDER BY r."readAt"),'[]'::json)
        FROM "StoreChatRead" r
        LEFT JOIN "User" u ON u."id"=r."userId" AND u."companyId"=m."companyId"
        LEFT JOIN "StoreOperatorCredential" o ON o."id"=r."userId" AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
        WHERE r."messageId"=m."id") AS "readers"
    FROM "StoreChatMessage" m
    LEFT JOIN "StoreChatMessage" parent ON parent."id"=m."replyToId" AND parent."companyId"=m."companyId" AND parent."storeId"=m."storeId"
    LEFT JOIN "User" pu ON pu."id"=parent."senderId" AND pu."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" po ON po."id"=parent."senderId" AND po."companyId"=m."companyId" AND po."storeId"=m."storeId"
    LEFT JOIN "User" su ON su."id"=m."senderId" AND su."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" so ON so."id"=m."senderId" AND so."companyId"=m."companyId" AND so."storeId"=m."storeId"
    LEFT JOIN "User" cu ON cu."id"=m."completedBy" AND cu."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" co ON co."id"=m."completedBy" AND co."companyId"=m."companyId" AND co."storeId"=m."storeId"
    LEFT JOIN "User" au ON au."id"=m."aiReaderSentBy" AND au."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" ao ON ao."id"=m."aiReaderSentBy" AND ao."companyId"=m."companyId" AND ao."storeId"=m."storeId"
    LEFT JOIN "StoreChatTask" t ON t."messageId"=m."id" AND t."companyId"=m."companyId" AND t."storeId"=m."storeId"
    LEFT JOIN "Employee" te ON te."id"=t."assigneeEmployeeId" AND te."storeId"=m."storeId"
    LEFT JOIN "User" tu ON tu."id"=t."createdBy" AND tu."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" to2 ON to2."id"=t."createdBy" AND to2."companyId"=m."companyId" AND to2."storeId"=m."storeId"
    LEFT JOIN "User" tcu ON tcu."id"=t."completedBy" AND tcu."companyId"=m."companyId"
    LEFT JOIN "StoreOperatorCredential" tco ON tco."id"=t."completedBy" AND tco."companyId"=m."companyId" AND tco."storeId"=m."storeId"
    WHERE m."companyId"=${store.companyId} AND m."storeId"=${store.id} AND m."id" IN (SELECT "id" FROM timeline UNION SELECT "id" FROM pin_candidates)
    ORDER BY "readByMe" ASC,m."pinned" DESC,m."createdAt" DESC`;
  res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");
  const settings=await chatSettings(store);
  const assignees=!readsOnly(req)&&canPin(req.user)?await prisma.employee.findMany({where:{storeId:store.id,active:true},select:{id:true,fullName:true},orderBy:[{fullName:"asc"},{id:"asc"}]}):[];
  const publicRow=({inTimeline,...row})=>topicRow(row);
  if(readsOnly(req))await requireStaffGrant(prisma,req.user,store.id,'chat.read');
  const delegated=readsOnly(req);
  res.json({...(delegated?{companyId:store.companyId,storeId:store.id}:{}),store,topic,topicsAvailable:true,rows:fetched.filter(row=>row.inTimeline).map(publicRow),interactionsAvailable:!delegated,searchForwardAvailable:!delegated,pinnedAnnouncements:fetched.filter(row=>row.pinned&&row.category==="ANNOUNCEMENT").slice(0,20).map(publicRow),settings,voiceMessagesAvailable:!delegated,videoMessagesAvailable:!delegated&&settings.photosEnabled,assignees,permissions:delegated?{canForward:false,canPin:false,canDownload:false,canComplete:false,canCreateTask:false,canManageTask:false,canManageSettings:false}:{canForward:mayForward(req.user),canPin:canPin(req.user),canDownload:canDownload(req.user,settings),canComplete:canPin(req.user),canCreateTask:canCreateTask(req.user,settings),canManageTask:canPin(req.user),canManageSettings:canPin(req.user)}});
}catch(e){next(e)}});

// Delivery is acknowledged by a recipient client after accepting the actual response, never by Push/save.
router.post("/stores/:storeId/messages/delivered",async(req,res,next)=>{try{
 const store=await storeFor(req,res);if(!store)return;
 const result=await acknowledgeChatDelivery(prisma,store,req.user,req.body?.messageIds);
 res.setHeader("Cache-Control","no-store, private");res.json(result);
}catch(e){next(e)}});
router.put("/stores/:storeId/messages/:messageId/reaction",async(req,res,next)=>{try{
 const store=await storeFor(req,res);if(!store)return;
 const result=await setChatReaction(prisma,store,req.user,req.params.messageId,req.body?.reaction);
 res.setHeader("Cache-Control","no-store, private");res.json(result);
}catch(e){next(e)}});

// A notification reply inherits the live category from its scoped parent message.
router.post('/stores/:storeId/messages/:messageId/notification-reply',async(req,res,next)=>{try{
  res.setHeader('Cache-Control','no-store, private');
  const store=await selectedChatStore(req,res);if(!store)return;
  const parent=chatMessageId(req.params.messageId);
  const requestId=req.body?.requestId;
  const body=typeof req.body?.body==='string'?req.body.body.trim():'';
  if(!body||body.length>5000||typeof requestId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId))
    return res.status(400).json({error:'Μη έγκυρη απάντηση από ειδοποίηση.'});
  const id='chat-notification-'+crypto.createHash('sha256').update(JSON.stringify([req.user.id,requestId])).digest('hex');
  const saved=await prisma.$transaction(async tx=>{
    const {replyToId,category}=await chatSendContext(tx,store,parent);
    const inserted=await tx.$queryRaw`INSERT INTO "StoreChatMessage" ("id","companyId","storeId","senderId","category","body","replyToId","createdAt","updatedAt") VALUES (${id},${store.companyId},${store.id},${req.user.id},${category},${body},${replyToId},NOW(),NOW()) ON CONFLICT ("id") DO NOTHING RETURNING "id"`;
    if(!inserted.length){
      const previous=await tx.$queryRaw`SELECT "id" FROM "StoreChatMessage" WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id} AND "senderId"=${req.user.id} AND "replyToId"=${replyToId} AND "body"=${body}`;
      if(previous.length!==1)throw Object.assign(new Error('Η απάντηση από ειδοποίηση έχει ήδη χρησιμοποιηθεί.'),{status:409});
    }else await audit(req,store,'STORE_CHAT_MESSAGE_SENT',{messageId:id,category,hasAttachment:false},tx);
    return {topic:categoryTopic(category),created:inserted.length===1};
  });
  if(saved.created){
    const {topic}=saved;
    setImmediate(()=>{
      sendStoreChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>{});
      if(nativePushStatus().configured)sendNativeChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>{});
    });
  }
  res.status(saved.created?201:200).json({ok:true,id});
}catch(e){next(e)}});

// Independent voice endpoint: old image/PDF parsing and invoice handling stay unchanged.
router.post('/stores/:storeId/voice-messages',async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const text=req.body?.body??'';
  if(typeof text!=='string'||text.trim().length>5000||(req.body?.topic===undefined&&req.body?.category!==undefined&&req.body.category!=='GENERAL'))return res.status(400).json({error:'Μη έγκυρο φωνητικό μήνυμα.'});
  const attachment=parseVoiceAttachment(req.body?.attachment),body=text.trim(),id=crypto.randomUUID();
  const topic=await prisma.$transaction(async tx=>{
    const {replyToId,category}=await chatSendContext(tx,store,req.body?.replyToId,req.body);
    await tx.$executeRaw`INSERT INTO "StoreChatMessage" ("id","companyId","storeId","senderId","category","body","attachmentName","attachmentMimeType","attachmentSize","attachmentChecksum","attachmentData","replyToId","createdAt","updatedAt") VALUES (${id},${store.companyId},${store.id},${req.user.id},${category},${body},${attachment.name},${attachment.mimeType},${attachment.size},${attachment.checksum},${attachment.data},${replyToId},NOW(),NOW())`;
    await audit(req,store,'STORE_CHAT_MESSAGE_SENT',{messageId:id,category,hasAttachment:true,attachmentName:attachment.name,attachmentMimeType:attachment.mimeType,attachmentSize:attachment.size,attachmentChecksum:attachment.checksum,durationMs:attachment.durationMs},tx);
    return categoryTopic(category);
  });
  const push=await sendStoreChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>({attempted:0,delivered:0}));
  if(nativePushStatus().configured)setImmediate(()=>{sendNativeChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>{});});
  res.setHeader('Cache-Control','no-store, private');res.status(201).json({ok:true,id,push});
}catch(e){next(e)}});

// Independent video endpoint: old image/PDF parsing and invoice handling stay unchanged.
router.post('/stores/:storeId/video-messages',async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const settings=await chatSettings(store);if(!settings.photosEnabled)return res.status(403).json({error:'Τα βίντεο είναι ανενεργά για το Chat αυτού του καταστήματος.',code:'STORE_CHAT_PHOTOS_DISABLED'});
  const text=req.body?.body??'';
  if(typeof text!=='string'||text.trim().length>5000||(req.body?.topic===undefined&&req.body?.category!==undefined&&req.body.category!=='GENERAL'))return res.status(400).json({error:'Μη έγκυρο βίντεο μήνυμα.'});
  const attachment=parseVideoAttachment(req.body?.attachment),body=text.trim(),id=crypto.randomUUID();
  const topic=await prisma.$transaction(async tx=>{
    const {replyToId,category}=await chatSendContext(tx,store,req.body?.replyToId,req.body);
    await tx.$executeRaw`INSERT INTO "StoreChatMessage" ("id","companyId","storeId","senderId","category","body","attachmentName","attachmentMimeType","attachmentSize","attachmentChecksum","attachmentData","replyToId","createdAt","updatedAt") VALUES (${id},${store.companyId},${store.id},${req.user.id},${category},${body},${attachment.name},${attachment.mimeType},${attachment.size},${attachment.checksum},${attachment.data},${replyToId},NOW(),NOW())`;
    await audit(req,store,'STORE_CHAT_MESSAGE_SENT',{messageId:id,category,hasAttachment:true,attachmentName:attachment.name,attachmentMimeType:attachment.mimeType,attachmentSize:attachment.size,attachmentChecksum:attachment.checksum,durationMs:attachment.durationMs},tx);
    return categoryTopic(category);
  });
  const push=await sendStoreChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>({attempted:0,delivered:0}));
  if(nativePushStatus().configured)setImmediate(()=>{sendNativeChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>{});});
  res.setHeader('Cache-Control','no-store, private');res.status(201).json({ok:true,id,push});
}catch(e){next(e)}});

router.get("/stores/:storeId/mention-choices", async (req,res,next) => {try {
  const store=await selectedChatStore(req,res);if(!store||!await checkedChatModule(req,res,store.id))return;
  const members=await chatGroupRoster(prisma,store);
  res.setHeader("Cache-Control","no-store, private");
  res.json({members});
} catch(error) {next(error)}});

router.get("/stores/:storeId/notification-preferences/:topic", async (req,res,next) => {try {
  const store=await selectedChatStore(req,res);if(!store||!await checkedChatModule(req,res,store.id))return;
  const muted=await mutedChatUsers(store,req.params.topic);
  res.setHeader("Cache-Control","no-store, private");
  res.json({muted:muted.has(req.user.id)});
} catch(error) {next(error)}});
router.put("/stores/:storeId/notification-preferences/:topic", async (req,res,next) => {try {
  const store=await selectedChatStore(req,res);if(!store||!await checkedChatModule(req,res,store.id))return;
  res.setHeader("Cache-Control","no-store, private");
  await setChatTopicMuted(store,req.user.id,req.params.topic,req.body?.muted);
  res.json({muted:req.body.muted});
} catch(error) {next(error)}});

router.get("/stores/:storeId/push-key",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;res.setHeader("Cache-Control","no-store");res.json({publicKey:await storeChatPushPublicKey()})}catch(e){next(e)}});
router.post("/stores/:storeId/push-subscription",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;await saveStoreChatPushSubscription({store,user:req.user,subscription:req.body?.subscription});await audit(req,store,"STORE_CHAT_PUSH_SUBSCRIBED",{messageId:null});res.status(201).json({ok:true})}catch(e){next(e)}});

router.put("/stores/:storeId/settings",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;if(!canPin(req.user))return res.status(403).json({error:"Μόνο ο Ιδιοκτήτης ή ο Super Admin μπορεί να αλλάξει τις ρυθμίσεις Chat."});const current=await chatSettings(store),hasAi=typeof req.body?.invoiceAiReaderEnabled==="boolean",hasAck=typeof req.body?.announcementAcknowledgementRequired==="boolean",hasPhotos=typeof req.body?.photosEnabled==="boolean",hasPdf=typeof req.body?.pdfEnabled==="boolean",hasDownloads=typeof req.body?.downloadsEnabled==="boolean",hasEmployeeDownloads=typeof req.body?.employeeDownloadsEnabled==="boolean",hasEmployeeTasks=typeof req.body?.employeeTaskCreationEnabled==="boolean";if(!hasAi&&!hasAck&&!hasPhotos&&!hasPdf&&!hasDownloads&&!hasEmployeeDownloads&&!hasEmployeeTasks)return res.status(400).json({error:"Δεν δόθηκε έγκυρη ρύθμιση Chat."});const invoiceAiReaderEnabled=hasAi?req.body.invoiceAiReaderEnabled:current.invoiceAiReaderEnabled,announcementAcknowledgementRequired=hasAck?req.body.announcementAcknowledgementRequired:current.announcementAcknowledgementRequired,photosEnabled=hasPhotos?req.body.photosEnabled:current.photosEnabled,pdfEnabled=hasPdf?req.body.pdfEnabled:current.pdfEnabled,downloadsEnabled=hasDownloads?req.body.downloadsEnabled:current.downloadsEnabled,employeeTaskCreationEnabled=hasEmployeeTasks?req.body.employeeTaskCreationEnabled:current.employeeTaskCreationEnabled;let employeeDownloadsEnabled=hasEmployeeDownloads?req.body.employeeDownloadsEnabled:current.employeeDownloadsEnabled;if(!downloadsEnabled)employeeDownloadsEnabled=false;if(hasEmployeeDownloads&&req.body.employeeDownloadsEnabled&&!downloadsEnabled)return res.status(400).json({error:"Ενεργοποίησε πρώτα τις λήψεις αρχείων για το κατάστημα."});if(invoiceAiReaderEnabled&&hasAi&&!(await storeHasAiReader(req,store)))return res.status(403).json({error:"Ενεργοποίησε πρώτα το πληρωμένο module AI Reader για το κατάστημα.",code:"MODULE_DISABLED",moduleKey:"AI_READER"});await prisma.$executeRaw`INSERT INTO "StoreChatSettings" ("storeId","companyId","invoiceAiReaderEnabled","announcementAcknowledgementRequired","photosEnabled","pdfEnabled","downloadsEnabled","employeeDownloadsEnabled","employeeTaskCreationEnabled","updatedBy","updatedAt") VALUES (${store.id},${store.companyId},${invoiceAiReaderEnabled},${announcementAcknowledgementRequired},${photosEnabled},${pdfEnabled},${downloadsEnabled},${employeeDownloadsEnabled},${employeeTaskCreationEnabled},${req.user.id},NOW()) ON CONFLICT ("storeId") DO UPDATE SET "companyId"=EXCLUDED."companyId","invoiceAiReaderEnabled"=EXCLUDED."invoiceAiReaderEnabled","announcementAcknowledgementRequired"=EXCLUDED."announcementAcknowledgementRequired","photosEnabled"=EXCLUDED."photosEnabled","pdfEnabled"=EXCLUDED."pdfEnabled","downloadsEnabled"=EXCLUDED."downloadsEnabled","employeeDownloadsEnabled"=EXCLUDED."employeeDownloadsEnabled","employeeTaskCreationEnabled"=EXCLUDED."employeeTaskCreationEnabled","updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW()`;if(hasAi)await audit(req,store,invoiceAiReaderEnabled?"STORE_CHAT_INVOICE_AI_READER_ENABLED":"STORE_CHAT_INVOICE_AI_READER_DISABLED",{invoiceAiReaderEnabled});if(hasAck)await audit(req,store,announcementAcknowledgementRequired?"STORE_CHAT_ANNOUNCEMENT_ACK_REQUIRED":"STORE_CHAT_ANNOUNCEMENT_ACK_DISABLED",{announcementAcknowledgementRequired});if(hasPhotos)await audit(req,store,photosEnabled?"STORE_CHAT_PHOTOS_ENABLED":"STORE_CHAT_PHOTOS_DISABLED",{photosEnabled});if(hasPdf)await audit(req,store,pdfEnabled?"STORE_CHAT_PDF_ENABLED":"STORE_CHAT_PDF_DISABLED",{pdfEnabled});if(hasDownloads)await audit(req,store,downloadsEnabled?"STORE_CHAT_DOWNLOADS_ENABLED":"STORE_CHAT_DOWNLOADS_DISABLED",{downloadsEnabled});if(hasEmployeeDownloads||hasDownloads&&!downloadsEnabled)await audit(req,store,employeeDownloadsEnabled?"STORE_CHAT_EMPLOYEE_DOWNLOADS_ENABLED":"STORE_CHAT_EMPLOYEE_DOWNLOADS_DISABLED",{employeeDownloadsEnabled});if(hasEmployeeTasks)await audit(req,store,employeeTaskCreationEnabled?"STORE_CHAT_EMPLOYEE_TASK_CREATION_ENABLED":"STORE_CHAT_EMPLOYEE_TASK_CREATION_DISABLED",{employeeTaskCreationEnabled});res.json({ok:true,settings:await chatSettings(store)})}catch(e){next(e)}});

router.post("/stores/:storeId/messages/:messageId/acknowledge",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const settings=await chatSettings(store);if(!settings.announcementAcknowledgementRequired)return res.status(403).json({error:"Η επιβεβαίωση ανακοινώσεων είναι ανενεργή για αυτό το κατάστημα.",code:"CHAT_ANNOUNCEMENT_ACK_DISABLED"});const messageId=String(req.params.messageId),found=await prisma.$queryRaw`SELECT "id","category" FROM "StoreChatMessage" WHERE "id"=${messageId} AND "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1`;if(!found.length)return res.status(404).json({error:"Δεν βρέθηκε μήνυμα."});if(found[0].category!=="ANNOUNCEMENT")return res.status(400).json({error:"Μόνο ανακοίνωση μπορεί να επιβεβαιωθεί."});const inserted=await prisma.$queryRaw`INSERT INTO "StoreChatAcknowledgement" ("messageId","companyId","storeId","userId","acknowledgedAt") VALUES (${messageId},${store.companyId},${store.id},${req.user.id},NOW()) ON CONFLICT ("messageId","userId") DO NOTHING RETURNING "acknowledgedAt"`;if(inserted.length)await audit(req,store,"STORE_CHAT_ANNOUNCEMENT_ACKNOWLEDGED",{messageId,acknowledgedAt:inserted[0].acknowledgedAt});res.status(inserted.length?201:200).json({ok:true,alreadyAcknowledged:!inserted.length})}catch(e){next(e)}});

router.post("/stores/:storeId/messages/:messageId/ai-reader",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;if(!(await storeHasAiReader(req,store)))return res.status(403).json({error:"Το module AI Reader δεν είναι ενεργό για το κατάστημα.",code:"MODULE_DISABLED",moduleKey:"AI_READER"});const settings=await chatSettings(store);if(!settings.invoiceAiReaderEnabled)return res.status(403).json({error:"Η αποστολή τιμολογίων Chat στο AI Reader είναι ανενεργή για αυτό το κατάστημα.",code:"CHAT_AI_READER_DISABLED"});const messageId=String(req.params.messageId),result=await prisma.$transaction(async tx=>{const rows=await tx.$queryRaw`SELECT "id","category","attachmentName","attachmentMimeType","attachmentChecksum","attachmentData","aiReaderJobId" FROM "StoreChatMessage" WHERE "id"=${messageId} AND "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1 FOR UPDATE`,message=rows[0];if(!message)throw Object.assign(new Error("Δεν βρέθηκε μήνυμα."),{status:404});if(message.category!=="INVOICE")throw Object.assign(new Error("Μόνο συνημμένο κατηγορίας Τιμολόγιο μπορεί να σταλεί στο AI Reader."),{status:400});if(!message.attachmentData)throw Object.assign(new Error("Το μήνυμα δεν έχει φωτογραφία ή PDF."),{status:400});if(message.aiReaderJobId)return {jobId:message.aiReaderJobId,alreadyLinked:true};const existing=await tx.$queryRaw`SELECT "id" FROM "DocumentAttachment" WHERE "companyId"=${store.companyId} AND "storeId"=${store.id} AND "checksum"=${message.attachmentChecksum} LIMIT 1`,attachmentId=existing[0]?.id||crypto.randomUUID();if(!existing[0])await tx.$executeRaw`INSERT INTO "DocumentAttachment" ("id","companyId","storeId","documentType","filename","mimeType","storageKey","checksum","contentData") VALUES (${attachmentId},${store.companyId},${store.id},'AI_READER_SOURCE',${message.attachmentName},${message.attachmentMimeType},${`DATABASE:${message.attachmentChecksum}`},${message.attachmentChecksum},${`data:${message.attachmentMimeType};base64,${message.attachmentData}`})`;const jobId=crypto.randomUUID(),requestedBy=req.user?.tokenType==="STORE_OPERATOR"?null:req.user.id;await tx.$executeRaw`INSERT INTO "AiReaderJob" ("id","companyId","storeId","attachmentId","stage","status","localConfidence","resultJson","requestedByUserId") VALUES (${jobId},${store.companyId},${store.id},${attachmentId},'CHAT','PENDING',0,${JSON.stringify({rawText:"",lines:[],source:"STORE_CHAT",messageId,pdfNote:"Παραλήφθηκε από το Chat καταστήματος. Απαιτείται χειροκίνητος επανέλεγχος με AI."})}::jsonb,${requestedBy})`;await tx.$executeRaw`UPDATE "StoreChatMessage" SET "aiReaderJobId"=${jobId},"aiReaderSentBy"=${req.user.id},"aiReaderSentAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${messageId} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;return {jobId,alreadyLinked:false}});if(!result.alreadyLinked)await audit(req,store,"STORE_CHAT_INVOICE_SENT_TO_AI_READER",{messageId,jobId:result.jobId,stockChanged:false});res.status(result.alreadyLinked?200:201).json({ok:true,...result,status:"PENDING",stockChanged:false})}catch(e){next(e)}});

router.get("/stores/:storeId/messages/:messageId/attachment",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const id=String(req.params.messageId),download=req.query.download==="1",settings=await chatSettings(store);if(download&&!canDownload(req.user,settings))return res.status(403).json({error:"Δεν έχεις δικαίωμα λήψης αρχείου από αυτό το Chat."});const rows=await prisma.$queryRaw`SELECT "attachmentName","attachmentMimeType","attachmentSize","attachmentChecksum","attachmentData" FROM "StoreChatMessage" WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1`;const row=rows[0];if(!row?.attachmentData)return res.status(404).json({error:"Δεν βρέθηκε αρχείο."});
 if(readsOnly(req)){
  if(download)throw staffError();
  const dataUrl=`data:${row.attachmentMimeType};base64,${row.attachmentData}`;
  const value={name:row.attachmentName,mimeType:row.attachmentMimeType,dataUrl};
  const attachment=ATTACHMENT_TYPES.has(row.attachmentMimeType)?parseAttachment(value):row.attachmentMimeType==='audio/wav'?parseVoiceAttachment(value):row.attachmentMimeType==='video/mp4'?parseVideoAttachment(value):null;
  if(!attachment||attachment.size!==Number(row.attachmentSize)||attachment.checksum!==row.attachmentChecksum)throw staffError(409,'STAFF_SOURCE_CHANGED','Δεν επιβεβαιώθηκε το περιεχόμενο του συνημμένου.');
  await requireStaffGrant(prisma,req.user,store.id,'chat.read');
  // Preserve the native actor-bound access audit. This is not a read receipt.
  await audit(req,store,'STORE_CHAT_ATTACHMENT_OPENED',{messageId:id,filename:attachment.name,mimeType:attachment.mimeType,size:attachment.size,checksum:attachment.checksum});
  await requireStaffGrant(prisma,req.user,store.id,'chat.read');
  res.setHeader('Cache-Control','no-store, private');
  return res.json({companyId:store.companyId,storeId:store.id,messageId:id,filename:attachment.name,mimeType:attachment.mimeType,dataUrl:`data:${attachment.mimeType};base64,${attachment.data}`});
 }
 const buffer=Buffer.from(row.attachmentData,"base64");res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Pragma","no-cache");res.setHeader("Expires","0");res.setHeader("Content-Type",row.attachmentMimeType);res.setHeader("Content-Length",String(buffer.length));res.setHeader("Content-Disposition",`${download?"attachment":"inline"}; filename*=UTF-8''${encodeURIComponent(row.attachmentName||"chat-file")}`);await audit(req,store,download?"STORE_CHAT_ATTACHMENT_DOWNLOADED":"STORE_CHAT_ATTACHMENT_OPENED",{messageId:id,filename:row.attachmentName,mimeType:row.attachmentMimeType,size:row.attachmentSize,checksum:row.attachmentChecksum});res.end(buffer)}catch(e){next(e)}});

router.patch("/stores/:storeId/messages/:messageId",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const id=String(req.params.messageId),hasPinned=typeof req.body?.pinned==="boolean",hasCompleted=typeof req.body?.completed==="boolean",important=Boolean(req.body?.important),pinned=Boolean(req.body?.pinned),completed=Boolean(req.body?.completed);const found=await prisma.$queryRaw`SELECT "id","category" FROM "StoreChatMessage" WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;if(!found.length)return res.status(404).json({error:"Δεν βρέθηκε μήνυμα."});if(hasCompleted){if(!canPin(req.user))return res.status(403).json({error:"Μόνο ο Ιδιοκτήτης ή ο Super Admin μπορεί να κλείσει μήνυμα ως ολοκληρωμένο."});await prisma.$executeRaw`UPDATE "StoreChatMessage" SET "completed"=${completed},"completedBy"=${completed?req.user.id:null},"completedAt"=${completed?new Date():null},"updatedAt"=NOW() WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;await audit(req,store,completed?"STORE_CHAT_MESSAGE_COMPLETED":"STORE_CHAT_MESSAGE_REOPENED",{messageId:id,completed});return res.json({ok:true})}if(hasPinned){if(!canPin(req.user))return res.status(403).json({error:"Μόνο ο Ιδιοκτήτης ή ο Super Admin μπορεί να καρφιτσώσει ανακοίνωση."});if(found[0].category!=="ANNOUNCEMENT")return res.status(400).json({error:"Μόνο μήνυμα κατηγορίας Ανακοίνωση μπορεί να καρφιτσωθεί."});await prisma.$executeRaw`UPDATE "StoreChatMessage" SET "pinned"=${pinned},"updatedAt"=NOW() WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;await audit(req,store,pinned?"STORE_CHAT_ANNOUNCEMENT_PINNED":"STORE_CHAT_ANNOUNCEMENT_UNPINNED",{messageId:id,pinned});return res.json({ok:true})}await prisma.$executeRaw`UPDATE "StoreChatMessage" SET "important"=${important},"updatedAt"=NOW() WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;await audit(req,store,important?"STORE_CHAT_MESSAGE_MARKED_IMPORTANT":"STORE_CHAT_MESSAGE_UNMARKED_IMPORTANT",{messageId:id,important});res.json({ok:true})}catch(e){next(e)}});
router.post("/stores/:storeId/messages/:messageId/read",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const id=String(req.params.messageId);await prisma.$executeRaw`INSERT INTO "StoreChatRead" ("messageId","userId","readAt") SELECT ${id},${req.user.id},NOW() WHERE EXISTS (SELECT 1 FROM "StoreChatMessage" WHERE "id"=${id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}) ON CONFLICT ("messageId","userId") DO UPDATE SET "readAt"=NOW()`;await audit(req,store,"STORE_CHAT_MESSAGE_READ",{messageId:id});res.json({ok:true})}catch(e){next(e)}});
router.post("/stores/:storeId/messages/:messageId/task",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const settings=await chatSettings(store);if(!canCreateTask(req.user,settings))return res.status(403).json({error:"Δεν έχεις δικαίωμα δημιουργίας εκκρεμότητας από μήνυμα Chat.",code:"STORE_CHAT_EMPLOYEE_TASK_CREATION_DISABLED"});const messageId=String(req.params.messageId),taskId=`chat-task-${Date.now()}-${Math.random().toString(36).slice(2)}`,found=await prisma.$queryRaw`SELECT "body","attachmentName" FROM "StoreChatMessage" WHERE "id"=${messageId} AND "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1`;if(!found.length)return res.status(404).json({error:"Δεν βρέθηκε μήνυμα."});const title=String(found[0].body||found[0].attachmentName||"Εκκρεμότητα από Chat").trim().slice(0,300),created=await prisma.$queryRaw`INSERT INTO "StoreChatTask" ("id","companyId","storeId","messageId","title","status","createdBy","createdAt") VALUES (${taskId},${store.companyId},${store.id},${messageId},${title},'OPEN',${req.user.id},NOW()) ON CONFLICT ("messageId") DO NOTHING RETURNING "id"`;if(!created.length)return res.status(409).json({error:"Το μήνυμα έχει ήδη συνδεθεί με εκκρεμότητα."});await audit(req,store,"STORE_CHAT_TASK_CREATED",{messageId,taskId,title,status:"OPEN"});res.status(201).json({ok:true,taskId})}catch(e){next(e)}});
router.patch("/stores/:storeId/tasks/:taskId",async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  if(!canPin(req.user))return res.status(403).json({error:"Μόνο ο Ιδιοκτήτης ή ο Super Admin μπορεί να διαχειριστεί εκκρεμότητα."});
  const assigning=Object.prototype.hasOwnProperty.call(req.body||{},"assigneeEmployeeId");
  if(assigning){
    const employeeId=req.body.assigneeEmployeeId;
    if((employeeId!==null&&(typeof employeeId!=="string"||!employeeId.trim()||employeeId.length>200))||Object.prototype.hasOwnProperty.call(req.body,"completed"))return res.status(400).json({error:"Μη έγκυρη ανάθεση εκκρεμότητας."});
    const result=await prisma.$transaction(async db=>{
      const found=await db.$queryRaw`SELECT "id","messageId","assigneeEmployeeId" FROM "StoreChatTask" WHERE "id"=${String(req.params.taskId)} AND "companyId"=${store.companyId} AND "storeId"=${store.id} FOR UPDATE`;
      const task=found[0];if(!task)return {status:404,error:"Δεν βρέθηκε εκκρεμότητα."};
      if(employeeId!==null){
        // Lock the eligible employee through commit: concurrent deactivation/store moves cannot race assignment.
        const employees=await db.$queryRaw`SELECT e."id" FROM "Employee" e JOIN "Store" s ON s."id"=e."storeId" WHERE e."id"=${employeeId} AND e."active"=true AND e."storeId"=${store.id} AND s."companyId"=${store.companyId} FOR SHARE OF e,s`;
        if(!employees.length)return {status:400,error:"Ο υπεύθυνος πρέπει να είναι ενεργός υπάλληλος του ίδιου καταστήματος."};
      }
      if((task.assigneeEmployeeId||null)===employeeId)return {status:200,changed:false};
      await db.$executeRaw`UPDATE "StoreChatTask" SET "assigneeEmployeeId"=${employeeId},"assignedBy"=${req.user.id},"assignedAt"=${new Date()} WHERE "id"=${task.id} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;
      await audit(req,store,employeeId===null?"STORE_CHAT_TASK_UNASSIGNED":"STORE_CHAT_TASK_ASSIGNED",{messageId:task.messageId,taskId:task.id,previousAssigneeEmployeeId:task.assigneeEmployeeId||null,assigneeEmployeeId:employeeId},db);
      return {status:200,changed:true};
    });
    return res.status(result.status).json(result.error?{error:result.error}:{ok:true,changed:result.changed});
  }
  if(typeof req.body?.completed!=="boolean")return res.status(400).json({error:"Μη έγκυρη κατάσταση εκκρεμότητας."});
  const taskId=String(req.params.taskId),completed=req.body.completed,found=await prisma.$queryRaw`SELECT "id","messageId" FROM "StoreChatTask" WHERE "id"=${taskId} AND "companyId"=${store.companyId} AND "storeId"=${store.id} LIMIT 1`;
  if(!found.length)return res.status(404).json({error:"Δεν βρέθηκε εκκρεμότητα."});
  await prisma.$executeRaw`UPDATE "StoreChatTask" SET "status"=${completed?"COMPLETED":"OPEN"},"completedBy"=${completed?req.user.id:null},"completedAt"=${completed?new Date():null} WHERE "id"=${taskId} AND "companyId"=${store.companyId} AND "storeId"=${store.id}`;
  await audit(req,store,completed?"STORE_CHAT_TASK_COMPLETED":"STORE_CHAT_TASK_REOPENED",{messageId:found[0].messageId,taskId,status:completed?"COMPLETED":"OPEN"});res.json({ok:true});
}catch(e){next(e)}});
// One photo from a phone that is not signed in. The secret link lives ten minutes and only
// hands the file to the same person's open Chat. Nothing is sent until they press send there.
router.post("/stores/:storeId/photo-sessions",async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const settings=await chatSettings(store);
  if(!settings.photosEnabled)return res.status(403).json({error:"Οι φωτογραφίες είναι ανενεργές για το Chat αυτού του καταστήματος.",code:"STORE_CHAT_PHOTOS_DISABLED"});
  const id=crypto.randomUUID(),token=crypto.randomBytes(24).toString("base64url");
  mobileUploads.set(id,{chat:true,companyId:store.companyId,storeId:store.id,ownerId:req.user.id,photosOnly:!settings.pdfEnabled,token,maxFiles:1,expires:Date.now()+600000});
  setTimeout(()=>mobileUploads.delete(id),600000).unref();
  res.set("Cache-Control","private, no-store").status(201).json({id,url:`${req.protocol}://${req.get("host")}/mobile-invoice-upload/${id}/${token}`});
}catch(e){next(e)}});
router.get("/stores/:storeId/photo-sessions/:sessionId",async(req,res,next)=>{try{
  const store=await storeFor(req,res);if(!store)return;
  const session=mobileUploads.get(req.params.sessionId);
  if(session?.chat!==true||session.storeId!==store.id||session.ownerId!==req.user.id||session.expires<Date.now())return res.status(404).json({error:"Το QR έληξε."});
  res.set("Cache-Control","private, no-store").json(session.dataUrl?{dataUrl:session.dataUrl,filename:session.filename,mimeType:session.mimeType}:{status:"WAITING"});
}catch(e){next(e)}});

router.post("/stores/:storeId/messages",async(req,res,next)=>{try{const store=await storeFor(req,res);if(!store)return;const body=String(req.body?.body||"").trim(),requestedCategory=String(req.body?.category||"GENERAL").toUpperCase(),attachment=parseAttachment(req.body?.attachment),settings=await chatSettings(store);if(attachment?.mimeType.startsWith("image/")&&!settings.photosEnabled)return res.status(403).json({error:"Οι φωτογραφίες είναι ανενεργές για το Chat αυτού του καταστήματος.",code:"STORE_CHAT_PHOTOS_DISABLED"});if(attachment?.mimeType==="application/pdf"&&!settings.pdfEnabled)return res.status(403).json({error:"Τα PDF είναι ανενεργά για το Chat αυτού του καταστήματος.",code:"STORE_CHAT_PDF_DISABLED"});const cashDay=req.body?.cashDay??null;if(cashDay!==null){const stamp=typeof cashDay==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(cashDay)?Date.parse(cashDay+"T00:00:00Z"):NaN;const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Athens",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());if(!attachment||!Number.isFinite(stamp)||new Date(stamp).toISOString().slice(0,10)!==cashDay||cashDay>today)return res.status(400).json({error:"Μη έγκυρη ημερομηνία ταμείου."});}if((!body&&!attachment)||body.length>5000||!TYPES.has(requestedCategory))return res.status(400).json({error:"Μη έγκυρο μήνυμα ή κατηγορία."});const id=`chat-${Date.now()}-${Math.random().toString(36).slice(2)}`;const topic=await prisma.$transaction(async tx=>{const {replyToId,category}=await chatSendContext(tx,store,req.body?.replyToId,{topic:req.body?.topic,category:requestedCategory});await tx.$executeRaw`INSERT INTO "StoreChatMessage" ("id","companyId","storeId","senderId","category","body","attachmentName","attachmentMimeType","attachmentSize","attachmentChecksum","attachmentData","replyToId","cashDay","createdAt","updatedAt") VALUES (${id},${store.companyId},${store.id},${req.user.id},${category},${body},${attachment?.name||null},${attachment?.mimeType||null},${attachment?.size||null},${attachment?.checksum||null},${attachment?.data||null},${replyToId},${categoryTopic(category)==="CASH"?cashDay:null}::date,NOW(),NOW())`;await audit(req,store,"STORE_CHAT_MESSAGE_SENT",{messageId:id,category,hasAttachment:Boolean(attachment),attachmentName:attachment?.name||null,attachmentMimeType:attachment?.mimeType||null,attachmentSize:attachment?.size||null,attachmentChecksum:attachment?.checksum||null},tx);return categoryTopic(category);});const push=await sendStoreChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>({attempted:0,delivered:0}));if(nativePushStatus().configured)setImmediate(()=>{sendNativeChatPush({store,senderId:req.user.id,messageId:id,topic}).catch(()=>{});});res.status(201).json({ok:true,id,push})}catch(e){next(e)}});
router.post("/stores/:storeId/mobile-renew",async(req,res,next)=>{try{
 const store=await storeFor(req,res);if(!store)return;
 res.setHeader("Cache-Control","no-store");
 res.json(await renewChatOperatorSession(req.user));
}catch(e){next(e)}});
router.post("/stores/:storeId/mobile-logout",async(req,res,next)=>{try{
 const store=await storeFor(req,res);if(!store)return;
 if(!req.user.chatSessionId)return res.status(403).json({error:"Απαιτείται σύνδεση εφαρμογής Chat."});
 await prisma.$executeRawUnsafe('UPDATE "StoreChatMobileSession" SET "revokedAt"=NOW() WHERE "id"=$1 AND "operatorId"=$2 AND "storeId"=$3 AND "companyId"=$4',req.user.chatSessionId,req.user.id,store.id,store.companyId);
 res.json({ok:true});
}catch(e){next(e)}});
export default router;
