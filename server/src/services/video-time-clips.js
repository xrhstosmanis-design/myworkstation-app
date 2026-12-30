import crypto from "node:crypto";
import {prisma} from "../prisma.js";

// Απόσπασμα κάμερας για ώρα που ζητά ο ιδιοκτήτης, χωρίς να υπάρχει συμβάν στο Audit.
// Γράφεται ως VideoOperationalEvent, ώστε λήψη, διατήρηση και καταγραφή προβολής να μένουν οι ίδιες.
export const VIDEO_TIME_SOURCE="VideoTimeRequest";
export const VIDEO_TIME_EVENT="VIDEO_TIME_REQUEST";
export const VIDEO_TIME_MAX_SECONDS=180;
const refuse=(message,status=400)=>{throw Object.assign(new Error(message),{status})};

export async function createVideoTimeRequest({companyId=null,superAdmin=false,boundStoreId=null,storeId,cameraKey,from,to,actorId=null},db=prisma,now=new Date()){
  if(boundStoreId&&boundStoreId!==storeId)refuse("Δεν βρέθηκε το κατάστημα.",404);
  const startAt=new Date(from),endAt=new Date(to),seconds=(endAt-startAt)/1000;
  if(!(seconds>=5&&seconds<=VIDEO_TIME_MAX_SECONDS))refuse(`Το απόσπασμα πρέπει να είναι από 5 έως ${VIDEO_TIME_MAX_SECONDS} δευτερόλεπτα.`);
  if(endAt>now)refuse("Το διάστημα δεν έχει ολοκληρωθεί ακόμη.");
  const rows=await db.$queryRaw`SELECT c."companyId",c."cameraKey",c."displayName" AS "cameraName",v."timeOffsetSeconds",v."retentionDays"
    FROM "StoreVideoCamera" c
    JOIN "StoreVideoConnection" v ON v."companyId"=c."companyId" AND v."storeId"=c."storeId" AND v."active"=TRUE
    WHERE c."storeId"=${storeId} AND c."cameraKey"=${cameraKey} AND c."active"=TRUE AND (${superAdmin}=TRUE OR c."companyId"=${companyId}) LIMIT 1`,camera=rows[0];
  if(!camera)refuse("Η κάμερα δεν είναι διαθέσιμη για αυτό το κατάστημα.",404);
  const offset=Number(camera.timeOffsetSeconds||0)*1000,expiresAt=new Date(startAt.getTime()+Number(camera.retentionDays||30)*86400000);
  if(expiresAt<=now)refuse("Η εγγραφή είναι εκτός του χρόνου διατήρησης του καταγραφικού.",404);
  // Ίδιο αίτημα = ίδια εγγραφή: δεν κατεβαίνει δεύτερη φορά το ίδιο απόσπασμα.
  const sourceId=crypto.createHash("sha256").update([storeId,cameraKey,startAt.toISOString(),endAt.toISOString()].join("|")).digest("hex").slice(0,40);
  await db.$executeRaw`INSERT INTO "VideoOperationalEvent" ("id","companyId","storeId","terminalPos","eventType","eventAt","nvrEventAt","timeOffsetSeconds","clipStartAt","clipEndAt","sourceType","sourceId","details","expiresAt")
    VALUES (${crypto.randomUUID()},${camera.companyId},${storeId},'CAMERA',${VIDEO_TIME_EVENT},${startAt},${new Date(startAt.getTime()+offset)},${Number(camera.timeOffsetSeconds||0)},${new Date(startAt.getTime()+offset)},${new Date(endAt.getTime()+offset)},${VIDEO_TIME_SOURCE},${sourceId},${JSON.stringify({cameraKey,requestedBy:actorId})}::jsonb,${expiresAt}) ON CONFLICT DO NOTHING`;
  return {sourceType:VIDEO_TIME_SOURCE,sourceId,cameraKey,cameraName:camera.cameraName,startAt,endAt};
}
