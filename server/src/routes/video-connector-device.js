import {assertCustomerDemoOutboundAllowed} from "../customer-demo-runtime.js";
import {Router} from "express";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {companyModuleState} from "../middleware/module-access.js";
import {ensureVideoEventsSchema} from "../video-events-bootstrap.js";

import {jumboCameraKey,JUMBO_CONNECTOR_TYPE,JUMBO_PROTOCOL,JUMBO_SNAPSHOT_MAX_BYTES,JUMBO_LAB_POS1_PATTERN} from "../services/jumbo-lab-video-command.js";

const router=Router();
const CONNECTOR_TYPE="VIDEO_DAHUA_READONLY";
const MAX_CHUNK_BYTES=5*1024*1024;
const MAX_ARTIFACT_BYTES=75*1024*1024;
const deviceSecret=()=>`${process.env.JWT_SECRET}:STORE_DEVICE`;
const safeError=error=>String(error?.message||error||"VIDEO_CONNECTOR_ERROR").replace(/https?:\/\/[^\s@]+@/gi,"[redacted]@").slice(0,500);

async function deviceAuth(req,res,next){
  try{
    const token=req.headers.authorization?.replace(/^Bearer\s+/i,"");
    if(!token)return res.status(401).json({error:"Λείπει το device token."});
    const payload=jwt.verify(token,deviceSecret());
    if(payload.tokenType!=="STORE_DEVICE")return res.status(401).json({error:"Μη έγκυρο device token."});
    const rows=await prisma.$queryRaw`SELECT * FROM "CloudDevice" WHERE "id"=${payload.deviceId} LIMIT 1`,device=rows[0];
    if(!device||device.status!=="ACTIVE"||device.tokenVersion!==payload.tokenVersion)return res.status(401).json({error:"Η συσκευή δεν είναι ενεργή."});
    assertCustomerDemoOutboundAllowed(device);
    const modules=await companyModuleState(device.companyId);
    if(!modules?.licenseAllowed||!modules.activeModules.includes("VIDEO_EVENTS"))return res.status(403).json({error:"Το Video Events δεν είναι ενεργό για την εταιρεία."});
    req.device=device;next();
  }catch(error){if(error?.code==="CUSTOMER_DEMO_OUTBOUND_BLOCKED")return res.status(error.status).json({error:error.message,code:error.code});return res.status(401).json({error:"Το device token έληξε ή ανακλήθηκε."})}
}

router.use(deviceAuth);
let schemaReady;
router.use(async(req,res,next)=>{try{schemaReady||=(ensureVideoEventsSchema().catch(error=>{schemaReady=undefined;throw error}));await schemaReady;next()}catch(error){next(error)}});

router.post("/register",async(req,res,next)=>{
  try{
    const body=z.object({version:z.string().trim().min(1).max(40),protocol:z.enum(["DAHUA_CGI","ONVIF",JUMBO_PROTOCOL]),deviceName:z.string().trim().min(2).max(120),cameraKeys:z.array(z.string().trim().min(1).max(80)).max(64).default([]),capabilities:z.object({health:z.boolean(),time:z.boolean(),snapshot:z.boolean(),clip:z.boolean()})}).parse(req.body||{});
    const jumbo=body.protocol===JUMBO_PROTOCOL;
    const approvedKey=jumboCameraKey(req.device.storeId);
    if(jumbo&&(!approvedKey||body.cameraKeys.length!==1||body.cameraKeys[0]!==approvedKey))
      return res.status(403).json({error:"Ο Connector Jumbo επιτρέπεται μόνο στο Εργαστήριο Δοκιμών."});
    const connectorType=jumbo?JUMBO_CONNECTOR_TYPE:CONNECTOR_TYPE;
    const rows=await prisma.$queryRaw`
      INSERT INTO "ConnectorDevice" ("id","companyId","storeId","connectorType","deviceName","version","status","lastSeenAt","cloudDeviceId","observerMode","healthJson")
      VALUES (${crypto.randomUUID()},${req.device.companyId},${req.device.storeId},${connectorType},${body.deviceName},${body.version},'DEGRADED',NOW(),${req.device.id},'READ_ONLY',${JSON.stringify({protocol:body.protocol,cameraKeys:body.cameraKeys,capabilities:body.capabilities,nvrOnline:false,outboundOnly:true})}::jsonb)
      ON CONFLICT ("storeId","connectorType") DO UPDATE SET "deviceName"=EXCLUDED."deviceName","version"=EXCLUDED."version","status"='DEGRADED',"lastSeenAt"=NOW(),"cloudDeviceId"=EXCLUDED."cloudDeviceId","observerMode"='READ_ONLY',"healthJson"=EXCLUDED."healthJson","updatedAt"=NOW()
      RETURNING "id","status","lastSeenAt"`;
    if(!jumbo)await prisma.$executeRaw`UPDATE "StoreVideoConnection" SET "connectionStatus"='CONNECTOR_ONLINE',"lastTestedAt"=NOW(),"updatedAt"=NOW() WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId}`;
    res.status(201).json({ok:true,connector:rows[0],readOnly:true,outboundOnly:true});
  }catch(error){next(error)}
});

router.post("/heartbeat",async(req,res,next)=>{
  try{
    const body=z.object({version:z.string().trim().min(1).max(40),processRunning:z.boolean(),nvrOnline:z.boolean(),rtspReady:z.boolean().default(false),eventClipReady:z.boolean().default(false),bufferedClipReady:z.boolean().default(false),protocol:z.enum(["DAHUA_CGI","ONVIF",JUMBO_PROTOCOL]),latencyMs:z.coerce.number().int().min(0).max(120000).optional().nullable(),nvrTime:z.string().datetime({offset:true}).optional().nullable(),systemTime:z.string().datetime({offset:true}).optional().nullable(),deviceInfo:z.record(z.unknown()).optional(),errorCode:z.string().trim().max(160).optional().nullable()}).parse(req.body||{});
    const jumbo=body.protocol===JUMBO_PROTOCOL;
    const approvedKey=jumboCameraKey(req.device.storeId);
    if(jumbo&&!approvedKey)return res.status(403).json({error:"Η Jumbo είναι απενεργοποιημένη σε αυτό το κατάστημα."});
    const connectorType=jumbo?JUMBO_CONNECTOR_TYPE:CONNECTOR_TYPE;
    const ready=jumbo?body.rtspReady:body.nvrOnline;
    const connectorRows=await prisma.$queryRaw`UPDATE "ConnectorDevice" SET "version"=${body.version},"status"=${body.processRunning&&ready?'ONLINE':body.processRunning?'DEGRADED':'OFFLINE'},"lastSeenAt"=NOW(),"healthJson"=${JSON.stringify({processRunning:body.processRunning,nvrOnline:body.nvrOnline,rtspReady:jumbo&&ready,protocol:body.protocol,latencyMs:body.latencyMs??null,deviceInfo:body.deviceInfo||{},errorCode:body.errorCode||null,outboundOnly:true,readOnly:true})}::jsonb,"updatedAt"=NOW() WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId} AND "cloudDeviceId"=${req.device.id} AND "connectorType"=${connectorType} RETURNING "id"`;
    if(!connectorRows[0])return res.status(409).json({error:"Ο Video Connector δεν έχει καταχωριστεί ακόμη."});
    let timeResult=null;
    if(!jumbo&&body.nvrOnline&&body.nvrTime&&body.systemTime){
      const nvrTime=new Date(body.nvrTime),systemTime=new Date(body.systemTime),measuredOffsetSeconds=Math.round((nvrTime-systemTime)/1000),absolute=Math.abs(measuredOffsetSeconds),timeSyncStatus=absolute<=5?"IN_SYNC":absolute<=60?"DRIFT":"OUT_OF_SYNC";
      timeResult={nvrTime,systemTime,measuredOffsetSeconds,timeSyncStatus};
      await prisma.$executeRaw`UPDATE "StoreVideoConnection" SET "connectionStatus"='ONLINE',"lastTestedAt"=NOW(),"timeOffsetSeconds"=${measuredOffsetSeconds},"timeSyncStatus"=${timeSyncStatus},"timeCheckSource"='NVR_API',"lastSystemTime"=${systemTime},"lastNvrTime"=${nvrTime},"measuredOffsetSeconds"=${measuredOffsetSeconds},"timeDeviationSeconds"=0,"lastTimeCheckedAt"=NOW(),"updatedAt"=NOW() WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId}`;
    }else if(!jumbo)await prisma.$executeRaw`UPDATE "StoreVideoConnection" SET "connectionStatus"=${body.nvrOnline?'ONLINE':'OFFLINE'},"lastTestedAt"=NOW(),"updatedAt"=NOW() WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId}`;
    const eventClipReady=jumbo&&ready&&body.eventClipReady&&process.env.MWS_JUMBO_LAB_EVENT_CLIP==="1";
    if(eventClipReady){
      // Capture only newly committed POS 1 events. The POS transaction does no video I/O.
      await prisma.$executeRaw`INSERT INTO "VideoConnectorCommand"
        ("id","companyId","storeId","commandType","cameraKey","videoEventId","payload","expiresAt")
        SELECT ${crypto.randomUUID()},e."companyId",e."storeId",'CLIP',${approvedKey},e."id",
          jsonb_build_object('jumboLabStoreId',e."storeId",'eventAt',e."eventAt",'bufferedClip',${body.bufferedClipReady}),e."eventAt"+INTERVAL '60 seconds'
        FROM "VideoOperationalEvent" e
        WHERE e."companyId"=${req.device.companyId} AND e."storeId"=${req.device.storeId}
          AND (e."sourceType" IN ('StoreTransaction','PosSaleActionAudit') OR
            (e."sourceType"='CameraZoneEvent' AND ${body.bufferedClipReady} AND
             ${process.env.MWS_LAB_CAMERA_ZONE_EVENTS === "1"} AND e."details"->>'cameraKey'=${approvedKey}))
          AND BTRIM(e."terminalPos") ~* ${JUMBO_LAB_POS1_PATTERN}
          AND e."eventAt" BETWEEN NOW()-INTERVAL '5 seconds' AND NOW()
          AND NOT EXISTS (SELECT 1 FROM "VideoConnectorCommand" c
            WHERE c."videoEventId"=e."id" AND c."commandType"='CLIP' AND c."payload" ? 'jumboLabStoreId')
        ORDER BY e."eventAt" LIMIT 1 ON CONFLICT DO NOTHING`;
    }
    const commands=jumbo&&!ready?[]:await prisma.$queryRaw`UPDATE "VideoConnectorCommand" SET "status"='CLAIMED',"claimedAt"=NOW(),"connectorDeviceId"=${connectorRows[0].id} WHERE "id" IN (SELECT "id" FROM "VideoConnectorCommand" WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId} AND "status"='PENDING' AND "expiresAt">NOW() AND
      (CASE WHEN ${jumbo} THEN ("commandType"='SNAPSHOT' OR (${eventClipReady} AND "commandType"='CLIP' AND "videoEventId" IS NOT NULL AND (NOT COALESCE(("payload"->>'bufferedClip')::boolean,false) OR ${body.bufferedClipReady}) AND NOW()-"createdAt"<INTERVAL '5 seconds')) AND "cameraKey"=${approvedKey} AND "payload"->>'jumboLabStoreId'=${req.device.storeId}
       ELSE NOT COALESCE("payload" ? 'jumboLabStoreId',false) END) ORDER BY "createdAt" LIMIT (CASE WHEN ${jumbo} THEN 1 ELSE 3 END) FOR UPDATE SKIP LOCKED) RETURNING "id","commandType","cameraKey","videoEventId","payload","expiresAt"`;
    res.json({ok:true,serverTime:new Date().toISOString(),timeResult,commands});
  }catch(error){next(error)}
});

const labCameraZoneLabels = {
  CAMERA_FRIDGE_PRESENCE: "Παρουσία στα ψυγεία",
  CAMERA_SHELF_PICK: "Πιθανή αφαίρεση προϊόντος από ράφι",
  CAMERA_COUNTER_DRAWER_OPEN: "Άνοιγμα συρταριού πάγκου",
};

router.post("/lab-zone-events", async (req, res, next) => {
  try {
    const {id: deviceId, companyId, storeId} = req.device;
    const cameraKey = jumboCameraKey(storeId);
    if (!cameraKey || process.env.MWS_LAB_CAMERA_ZONE_EVENTS !== "1") {
      return res.status(404).json({error: "Η καταγραφή ζωνών κάμερας είναι διαθέσιμη μόνο στο LAB."});
    }

    const body = z.object({
      detectionId: z.string().uuid(),
      eventType: z.enum(["CAMERA_FRIDGE_PRESENCE", "CAMERA_SHELF_PICK", "CAMERA_COUNTER_DRAWER_OPEN"]),
      detectedAt: z.string().datetime({offset: true}),
    }).strict().parse(req.body || {});
    const eventAt = new Date(body.detectedAt);
    const ageMs = Date.now() - eventAt.getTime();
    if (ageMs < -2000 || ageMs > 5000) {
      return res.status(400).json({error: "Η ώρα του συμβάντος δεν είναι εντός του παραθύρου λήψης."});
    }

    const id = crypto.createHash("sha256").update(JSON.stringify([companyId, storeId, deviceId, body.detectionId])).digest("hex");
    const details = JSON.stringify({cameraKey, label: labCameraZoneLabels[body.eventType]});
    const inserted = await prisma.$queryRaw`
      INSERT INTO "VideoOperationalEvent"
        ("id","companyId","storeId","terminalPos","eventType","eventAt","nvrEventAt",
         "clipStartAt","clipEndAt","sourceType","sourceId","details","expiresAt")
      SELECT ${id},${companyId},${storeId},'LAB-POS-01',${body.eventType},${eventAt},${eventAt},
             ${new Date(eventAt.getTime() - 10000)},${new Date(eventAt.getTime() + 20000)},
             'CameraZoneEvent',${id},${details}::jsonb,
             ${eventAt}::timestamptz + COALESCE((
               SELECT "retentionDays" FROM "StoreVideoConnection"
               WHERE "companyId"=${companyId} AND "storeId"=${storeId}
             ),30) * INTERVAL '1 day'
      WHERE EXISTS (
        SELECT 1 FROM "ConnectorDevice"
        WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "cloudDeviceId"=${deviceId}
          AND "connectorType"=${JUMBO_CONNECTOR_TYPE}
      )
      ON CONFLICT ("id") DO NOTHING RETURNING "id"`;
    if (inserted.length) return res.status(201).json({id});

    const [existing] = await prisma.$queryRaw`
      SELECT "id","eventType","eventAt" FROM "VideoOperationalEvent" WHERE "id"=${id}`;
    if (existing?.eventType === body.eventType && new Date(existing.eventAt).getTime() === eventAt.getTime()) {
      return res.json({id});
    }
    return res.status(409).json({error: "Το συμβάν δεν ταιριάζει με την καταχώριση του Connector."});
  } catch (error) {
    next(error);
  }
});

router.post("/commands/:commandId/complete",async(req,res,next)=>{
  try{
    const body=z.object({result:z.record(z.unknown()).default({})}).parse(req.body||{});
    const changed=await prisma.$executeRaw`UPDATE "VideoConnectorCommand" SET "status"='COMPLETED',"result"=${JSON.stringify(body.result)}::jsonb,"completedAt"=NOW() WHERE "id"=${req.params.commandId} AND "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId} AND "status"='CLAIMED' AND NOT COALESCE("payload" ? 'jumboLabStoreId',false)`;
    if(!changed)return res.status(404).json({error:"Δεν βρέθηκε ενεργή εντολή."});
    res.json({ok:true});
  }catch(error){next(error)}
});

router.post("/commands/:commandId/chunks",async(req,res,next)=>{
  try{
    const body=z.object({kind:z.enum(["SNAPSHOT","CLIP"]),cameraKey:z.string().trim().max(80).optional().nullable(),mimeType:z.enum(["image/jpeg","image/png","video/mp4"]),filename:z.string().trim().min(1).max(180),chunkIndex:z.coerce.number().int().min(0).max(999),chunkBase64:z.string().min(1),final:z.boolean().default(false),sha256:z.string().regex(/^[a-f0-9]{64}$/i).optional().nullable(),totalBytes:z.coerce.number().int().min(1).max(MAX_ARTIFACT_BYTES).optional().nullable()}).parse(req.body||{}),bytes=Buffer.from(body.chunkBase64,"base64");
    if(!bytes.length||bytes.length>MAX_CHUNK_BYTES)return res.status(413).json({error:"Μη έγκυρο μέγεθος video chunk."});
    const commands=await prisma.$queryRaw`SELECT c."id",c."videoEventId",c."commandType",c."cameraKey",c."payload",d."cloudDeviceId" FROM "VideoConnectorCommand" c LEFT JOIN "ConnectorDevice" d ON d."id"=c."connectorDeviceId" WHERE c."id"=${req.params.commandId} AND c."companyId"=${req.device.companyId} AND c."storeId"=${req.device.storeId} AND c."status"='CLAIMED' LIMIT 1`,command=commands[0];
    if(!command)return res.status(404).json({error:"Δεν βρέθηκε ενεργή εντολή."});
    const jumbo=command.payload?.jumboLabStoreId!==undefined;
    if(jumbo){
      const sameDeviceAndCamera=command.payload.jumboLabStoreId===req.device.storeId&&
        command.cloudDeviceId===req.device.id&&command.cameraKey===jumboCameraKey(req.device.storeId)&&
        Boolean(command.cameraKey)&&body.cameraKey===command.cameraKey;
      const validSnapshot=command.commandType==="SNAPSHOT"&&body.kind==="SNAPSHOT"&&body.mimeType==="image/jpeg"&&
        body.chunkIndex===0&&body.final&&bytes.length<=JUMBO_SNAPSHOT_MAX_BYTES&&
        bytes[0]===0xff&&bytes[1]===0xd8&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9;
      const validEventClip=command.commandType==="CLIP"&&Boolean(command.videoEventId)&&
        process.env.MWS_JUMBO_LAB_EVENT_CLIP==="1"&&body.kind==="CLIP"&&body.mimeType==="video/mp4"&&
        (body.chunkIndex!==0||bytes.subarray(4,8).toString("ascii")==="ftyp")&&
        (!body.final||Boolean(body.totalBytes&&body.sha256));
      if(!sameDeviceAndCamera||!(validSnapshot||validEventClip))
        return res.status(400).json({error:"Μη έγκυρο αρχείο Jumbo για την εντολή."});
    }
    const expected=command.commandType==="SNAPSHOT"?"SNAPSHOT":"CLIP";if(body.kind!==expected)return res.status(400).json({error:"Ο τύπος αρχείου δεν ταιριάζει με την εντολή."});
    const artifacts=await prisma.$queryRaw`INSERT INTO "VideoMediaArtifact" ("id","companyId","storeId","commandId","videoEventId","cameraKey","kind","mimeType","filename","expiresAt") VALUES (${crypto.randomUUID()},${req.device.companyId},${req.device.storeId},${command.id},${command.videoEventId||null},${body.cameraKey||null},${body.kind},${body.mimeType},${body.filename},NOW()+(CASE WHEN ${body.kind} = 'CLIP' THEN COALESCE((SELECT "retentionDays" FROM "StoreVideoConnection" WHERE "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId} LIMIT 1),30)*INTERVAL '1 day' WHEN ${jumbo} THEN INTERVAL '5 minutes' ELSE INTERVAL '24 hours' END)) ON CONFLICT ("commandId") DO UPDATE SET "mimeType"=EXCLUDED."mimeType","filename"=EXCLUDED."filename" RETURNING "id"`,artifactId=artifacts[0].id;
    await prisma.$executeRaw`INSERT INTO "VideoMediaArtifactChunk" ("artifactId","chunkIndex","bytes") VALUES (${artifactId},${body.chunkIndex},${bytes}) ON CONFLICT ("artifactId","chunkIndex") DO UPDATE SET "bytes"=EXCLUDED."bytes"`;
    if(body.final){
      const chunks=await prisma.$queryRaw`SELECT "chunkIndex","bytes" FROM "VideoMediaArtifactChunk" WHERE "artifactId"=${artifactId} ORDER BY "chunkIndex"`,combined=Buffer.concat(chunks.map(row=>Buffer.from(row.bytes)));
      if(combined.length>MAX_ARTIFACT_BYTES||body.totalBytes&&combined.length!==body.totalBytes)return res.status(400).json({error:"Το τελικό μέγεθος του αρχείου δεν συμφωνεί."});
      const sha256=crypto.createHash("sha256").update(combined).digest("hex");if(body.sha256&&sha256!==body.sha256.toLowerCase())return res.status(400).json({error:"Το checksum του αρχείου δεν συμφωνεί."});
      const updates=[prisma.$executeRaw`UPDATE "VideoMediaArtifact" SET "status"='READY',"byteLength"=${combined.length},"sha256"=${sha256},"completedAt"=NOW() WHERE "id"=${artifactId}`,prisma.$executeRaw`UPDATE "VideoConnectorCommand" SET "status"='COMPLETED',"result"=${JSON.stringify({artifactId,kind:body.kind,byteLength:combined.length,sha256})}::jsonb,"completedAt"=NOW() WHERE "id"=${command.id}`];if(command.videoEventId)updates.push(prisma.$executeRaw`UPDATE "VideoOperationalEvent" SET "clipStatus"='AVAILABLE' WHERE "id"=${command.videoEventId} AND "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId}`);await prisma.$transaction(updates);
    }
    res.json({ok:true,artifactId,completed:body.final});
  }catch(error){next(error)}
});

router.post("/commands/:commandId/fail",async(req,res,next)=>{
  try{const body=z.object({errorCode:z.string().trim().min(1).max(160)}).parse(req.body||{}),commands=await prisma.$queryRaw`UPDATE "VideoConnectorCommand" SET "status"='FAILED',"errorCode"=${body.errorCode},"completedAt"=NOW() WHERE "id"=${req.params.commandId} AND "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId} AND "status"='CLAIMED' AND
    (NOT COALESCE("payload" ? 'jumboLabStoreId',false) OR EXISTS
    (SELECT 1 FROM "ConnectorDevice" d WHERE d."id"="VideoConnectorCommand"."connectorDeviceId" AND d."cloudDeviceId"=${req.device.id}))
    RETURNING "videoEventId"`;if(!commands[0])return res.status(404).json({error:"Δεν βρέθηκε ενεργή εντολή."});if(commands[0].videoEventId)await prisma.$executeRaw`UPDATE "VideoOperationalEvent" SET "clipStatus"='FAILED' WHERE "id"=${commands[0].videoEventId} AND "companyId"=${req.device.companyId} AND "storeId"=${req.device.storeId}`;res.json({ok:true})}catch(error){next(error)}
});

router.use((error,req,res,next)=>{if(res.headersSent)return next(error);if(error?.name==="ZodError")return res.status(400).json({error:"Μη έγκυρο αίτημα Video Connector.",details:error.issues});console.error("Video Connector device:",safeError(error));res.status(500).json({error:"Αποτυχία ασφαλούς λειτουργίας Video Connector."})});

export default router;
