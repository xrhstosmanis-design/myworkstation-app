import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {Router} from "express";
import crypto from "node:crypto";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {companyModuleState} from "../middleware/module-access.js";
import {ensureVideoEventsSchema} from "../video-events-bootstrap.js";
import {jumboCameraKey,JUMBO_CONNECTOR_TYPE,JUMBO_LAB_STORE_ID} from "../services/jumbo-lab-video-command.js";
import {enqueueVideoCommand,readyVideoArtifact,videoConnectorStatus} from "../services/video-connector-commands.js";

import {sendHikvisionPrecheck,sendHikvisionInstaller,sendJumboLabInstaller} from "../services/video-installation-package.js";

const router=Router();
const videoReadFields=(value,keys)=>Object.fromEntries(keys.filter(key=>value?.[key]!==undefined).map(key=>[key,value[key]]));
let ready;
const hash=code=>crypto.createHash("sha256").update(String(code).replace(/[^A-Z0-9]/gi,"").toUpperCase()).digest("hex");
const makeCode=()=>{const v=crypto.randomInt(0,100000000).toString().padStart(8,"0");return `${v.slice(0,4)}-${v.slice(4)}`};
async function requireVideoRead(req,storeId){
 await requireStaffGrant(prisma,req.user,storeId,'video.read');
 // Preserve the native technical activation as well as the personal store grant.
 const state=await companyModuleState(req.user.companyId);
 if(!state?.licenseAllowed||!state.activeModules.includes('VIDEO_EVENTS'))throw staffError(403,'MODULE_DISABLED','Το Video Events δεν είναι ενεργό.');
}
async function context(req,res,next){
 try{
  if(req.user?.staffAccess===true&&req.staffOwnerAction!=='video.manage'){
   if(req.method!=='GET'||req.staffGrant?.capability!=='video.read'||req.user.storeId!==req.params.storeId||!/^\/api\/video-admin\/stores\/[^/]+$/.test(String(req.originalUrl||'').split('?')[0]))throw staffError();
   await requireVideoRead(req,req.params.storeId);
   const store=await prisma.store.findFirst({where:{id:req.params.storeId,companyId:req.user.companyId,active:true},select:{id:true,name:true,companyId:true}});
   if(!store)throw staffError(404,'STAFF_OBJECT_NOT_FOUND','Δεν βρέθηκε ενεργό κατάστημα.');
   req.videoStore=store;return next();
  }
  ready||=ensureVideoEventsSchema();await ready;
  if(!["OWNER","ADMIN"].includes(req.user?.role))return res.status(403).json({error:"Απαιτείται ιδιοκτήτης ή διαχειριστής."});
  const state=await companyModuleState(req.user.companyId);if(!state?.licenseAllowed||!state.activeModules.includes("VIDEO_EVENTS"))return res.status(403).json({error:"Το Video Events δεν είναι ενεργό."});
  const store=await prisma.store.findFirst({where:{id:req.params.storeId,companyId:req.user.companyId,active:true}});if(!store)return res.status(404).json({error:"Δεν βρέθηκε ενεργό κατάστημα."});
  req.videoStore=store;next();
 }catch(e){next(e)}
}
router.use("/stores/:storeId",context);

router.get("/stores/:storeId/packages/hikvision-precheck",async(req,res,next)=>{try{await sendHikvisionPrecheck(res)}catch(e){next(e)}});
router.get("/stores/:storeId/packages/hikvision-setup",async(req,res,next)=>{try{await sendHikvisionInstaller(res,req.videoStore)}catch(e){next(e)}});

router.get("/stores/:storeId/packages/jumbo-setup",async(req,res,next)=>{
 try{
  const key=jumboCameraKey(req.videoStore.id);
  if(!key)return res.sendStatus(404);
  await sendJumboLabInstaller(res,key);
 }catch(e){next(e)}
});

router.get("/stores/:storeId",async(req,res,next)=>{try{
 if(req.user?.staffAccess===true){
  const companyId=req.user.companyId,storeId=req.videoStore.id;
  const [connections,cameras,connectors]=await Promise.all([
   prisma.$queryRaw`SELECT "provider","protocol","active","timeOffsetSeconds","retentionDays",("privacyNoticeAcknowledgedAt" IS NOT NULL) AS "privacyNoticeAcknowledged","connectionStatus","timeSyncStatus" FROM "StoreVideoConnection" WHERE "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1`,
   prisma.$queryRaw`SELECT "cameraKey","displayName","zone","active","sortOrder" FROM "StoreVideoCamera" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "active"=true ORDER BY "sortOrder"`,
   prisma.$queryRaw`SELECT "deviceName","version","status","lastSeenAt" FROM "ConnectorDevice" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "connectorType"='VIDEO_DAHUA_READONLY' LIMIT 1`
  ]);
  const row=connectors[0],connector=row?{...videoReadFields(row,['deviceName','version','status','lastSeenAt']),online:Boolean(row.lastSeenAt&&Date.now()-new Date(row.lastSeenAt).getTime()<90000&&row.status==='ONLINE')}:null;
  await requireVideoRead(req,storeId);
  return res.json({companyId,storeId,store:{id:storeId,name:req.videoStore.name},connection:connections[0]?videoReadFields(connections[0],['provider','protocol','active','timeOffsetSeconds','retentionDays','privacyNoticeAcknowledged','connectionStatus','timeSyncStatus']):{active:false,connectionStatus:'NOT_TESTED',timeSyncStatus:'NOT_CHECKED'},cameras:cameras.map(camera=>videoReadFields(camera,['cameraKey','displayName','zone','active','sortOrder'])),connector});
 }
 const rows=await prisma.$queryRaw`SELECT "provider","protocol","endpoint","username","active","timeOffsetSeconds","retentionDays",("privacyNoticeAcknowledgedAt" IS NOT NULL) AS "privacyNoticeAcknowledged","connectionStatus","timeSyncStatus",("passwordEnc" IS NOT NULL) AS "passwordConfigured" FROM "StoreVideoConnection" WHERE "companyId"=${req.user.companyId} AND "storeId"=${req.videoStore.id} LIMIT 1`;
 const cameras=await prisma.$queryRaw`SELECT "cameraKey","displayName","zone","streamReference","active","sortOrder" FROM "StoreVideoCamera" WHERE "companyId"=${req.user.companyId} AND "storeId"=${req.videoStore.id} AND "active"=true ORDER BY "sortOrder"`;
 const jumboKey=jumboCameraKey(req.videoStore.id);
 const jumbo=req.videoStore.id===JUMBO_LAB_STORE_ID ? {
  configured:Boolean(jumboKey),
  online:jumboKey?Boolean((await videoConnectorStatus(req.user.companyId,req.videoStore.id,prisma,JUMBO_CONNECTOR_TYPE))?.online):false
 } : undefined;
 res.json({jumbo,store:{id:req.videoStore.id,name:req.videoStore.name},connection:rows[0]||{provider:"DAHUA",protocol:"ONVIF",endpoint:"",username:"",active:false,timeOffsetSeconds:0,retentionDays:30,privacyNoticeAcknowledged:false,connectionStatus:"NOT_TESTED",timeSyncStatus:"NOT_CHECKED",passwordConfigured:false},cameras,connector:await videoConnectorStatus(req.user.companyId,req.videoStore.id)});
}catch(e){next(e)}});

router.post("/stores/:storeId/jumbo-snapshot",async(req,res,next)=>{try{
 const {id:storeId,companyId}=req.videoStore;
 if(storeId!==JUMBO_LAB_STORE_ID)return res.sendStatus(404);
 const cameraKey=jumboCameraKey(storeId);
 if(!cameraKey)return res.status(409).json({error:"Η δοκιμαστική κάμερα Jumbo δεν έχει ρυθμιστεί."});
 const connector=await videoConnectorStatus(companyId,storeId,prisma,JUMBO_CONNECTOR_TYPE);
 if(!connector?.online)return res.status(409).json({error:"Ο Connector Jumbo είναι OFFLINE."});
 const command=await enqueueVideoCommand({companyId,storeId,commandType:"SNAPSHOT",cameraKey,ttlSeconds:60,jumboTest:true});
 res.status(202).json({commandId:command.id});
}catch(e){next(e)}});

router.get("/stores/:storeId/jumbo-snapshot/:commandId",async(req,res,next)=>{try{
 const {id:storeId,companyId}=req.videoStore;
 if(storeId!==JUMBO_LAB_STORE_ID)return res.sendStatus(404);
 const cameraKey=jumboCameraKey(storeId);
 if(!cameraKey)return res.sendStatus(404);
 const [command]=await prisma.$queryRaw`SELECT c."status",a."id" AS "artifactId"
  FROM "VideoConnectorCommand" c LEFT JOIN "VideoMediaArtifact" a
  ON a."commandId"=c."id" AND a."companyId"=${companyId} AND a."storeId"=${storeId}
  AND a."kind"='SNAPSHOT' AND a."mimeType"='image/jpeg' AND a."status"='READY' AND a."expiresAt">NOW()
  WHERE c."id"=${req.params.commandId} AND c."companyId"=${companyId} AND c."storeId"=${storeId}
  AND c."cameraKey"=${cameraKey} AND c."commandType"='SNAPSHOT' AND c."payload"->>'jumboLabStoreId'=${storeId}
  AND (c."expiresAt">NOW() OR a."id" IS NOT NULL)`;
 if(!command)return res.sendStatus(404);
 res.set("Cache-Control","no-store");
 if(!command.artifactId)return res.json({status:command.status});
 const artifact=await readyVideoArtifact({companyId,storeId,artifactId:command.artifactId});
 if(!artifact)return res.sendStatus(404);
 res.json({status:"READY",jpeg:artifact.bytes.toString("base64")});
}catch(e){next(e)}});

router.post("/stores/:storeId/pairing-code",async(req,res,next)=>{try{
 const minutes=z.coerce.number().int().min(5).max(120).default(15).parse(req.body?.minutes??15);
 await prisma.$executeRaw`UPDATE "CloudPairingCode" SET "expiresAt"=NOW() WHERE "storeId"=${req.videoStore.id} AND "usedAt" IS NULL`;
 const code=makeCode(),id=crypto.randomUUID();
 await prisma.$executeRaw`INSERT INTO "CloudPairingCode" ("id","companyId","storeId","codeHash","expiresAt","createdBy") VALUES (${id},${req.user.companyId},${req.videoStore.id},${hash(code)},NOW()+(${minutes}::integer*INTERVAL '1 minute'),${req.user.id})`;
 const row=(await prisma.$queryRaw`SELECT "expiresAt" FROM "CloudPairingCode" WHERE "id"=${id}`)[0];
 res.status(201).json({code,expiresAt:row.expiresAt,store:{id:req.videoStore.id,name:req.videoStore.name}});
}catch(e){next(e)}});

router.put("/stores/:storeId/cameras",async(req,res,next)=>{try{
 const body=z.object({cameras:z.array(z.object({cameraKey:z.string().trim().min(1).max(80),displayName:z.string().trim().min(1).max(120),zone:z.enum(["POS_1","POS_2","WAREHOUSE","ENTRANCE","DELIVERY","OTHER"]),streamReference:z.string().trim().max(500).optional().or(z.literal("")),active:z.boolean().default(true),sortOrder:z.coerce.number().int().min(0).max(999)})).max(64)}).parse(req.body||{});
 const connection=(await prisma.$queryRaw`SELECT "id" FROM "StoreVideoConnection" WHERE "companyId"=${req.user.companyId} AND "storeId"=${req.videoStore.id} LIMIT 1`)[0];if(!connection)return res.status(409).json({error:"Αποθήκευσε πρώτα τη σύνδεση καταγραφικού."});
 await prisma.$transaction(async tx=>{await tx.$executeRaw`UPDATE "StoreVideoCamera" SET "active"=false,"updatedAt"=NOW() WHERE "companyId"=${req.user.companyId} AND "storeId"=${req.videoStore.id}`;for(const c of body.cameras)await tx.$executeRaw`INSERT INTO "StoreVideoCamera" ("id","companyId","storeId","connectionId","cameraKey","displayName","zone","streamReference","active","sortOrder") VALUES (${crypto.randomUUID()},${req.user.companyId},${req.videoStore.id},${connection.id},${c.cameraKey},${c.displayName},${c.zone},${c.streamReference||null},${c.active},${c.sortOrder}) ON CONFLICT ("storeId","cameraKey") DO UPDATE SET "displayName"=EXCLUDED."displayName","zone"=EXCLUDED."zone","streamReference"=EXCLUDED."streamReference","active"=EXCLUDED."active","sortOrder"=EXCLUDED."sortOrder","updatedAt"=NOW()`;});
 res.json({ok:true,cameras:body.cameras});
}catch(e){next(e)}});

router.use((e,req,res,next)=>{if(res.headersSent)return next(e);if(req.user?.staffAccess===true&&[401,403,404].includes(e?.status))return res.status(e.status).json({error:e.message,code:e.code});if(e?.name==="ZodError")return res.status(400).json({error:"Μη έγκυρα στοιχεία Video Audit.",details:e.issues});console.error("Backoffice video admin:",e);res.status(500).json({error:"Αποτυχία διαχείρισης Video Audit."})});
export default router;
