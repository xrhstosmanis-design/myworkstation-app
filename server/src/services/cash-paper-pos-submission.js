import {createHash,randomUUID} from 'node:crypto';
import {z} from 'zod';
import {assertLifecycleMutation} from './store-lifecycle-generation.js';
import {paperError,validatePaperSource} from './cash-paper-contract.js';

export function posCashPapersEnabled(storeId,env=process.env){
  if(env.POS_CASH_PAPERS_ENABLED!=='true'||!storeId)return false;
  return String(env.POS_CASH_PAPERS_STORE_IDS??'').split(',').some(id=>id.trim()===storeId||id.trim()==='*');
}

export const maxPosCashPaperPhotos=5;
const maxBytes=3*1024*1024;
const requestSchema=z.object({
  cashDay:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  generation:z.string().regex(/^(0|[1-9][0-9]{0,18})$/),
  appendAfter:z.number().int().min(1).max(maxPosCashPaperPhotos-1).optional(),
  photos:z.array(z.object({
    filename:z.string().trim().min(1).max(180),
    mimeType:z.enum(['image/jpeg','image/png','image/webp']),
    data:z.string().min(4).max(4*maxBytes/3)
  }).strict()).min(1).max(maxPosCashPaperPhotos)
}).strict();

export function parsePosCashPapers(scope,input,expectedCashDay){
  const result=requestSchema.safeParse(input);
  if(!result.success)throw paperError('CASH_PAPER_INVALID_REQUEST',400);
  const {cashDay,generation,photos}=result.data;
  if(cashDay!==expectedCashDay)throw paperError('CASH_PAPER_DAY_CHANGED');
  let total=0;
  const checksums=new Set();
  const attachments=photos.map(({filename,mimeType,data})=>{
    const bytes=Buffer.from(data,'base64');
    total+=bytes.length;
    if(total>maxBytes||bytes.toString('base64')!==data)throw paperError('CASH_PAPER_UNSUPPORTED',400);
    const checksum=createHash('sha256').update(bytes).digest('hex');
    if(checksums.has(checksum))throw paperError('CASH_PAPER_DUPLICATE_PHOTO',400);
    checksums.add(checksum);
    return validatePaperSource({
      ...scope,id:`pos-cash-paper:${randomUUID()}`,attachmentName:filename,attachmentMimeType:mimeType,
      attachmentData:data,attachmentSize:bytes.length,attachmentChecksum:checksum
    },scope,checksum);
  });
  return {cashDay,generation,attachments,appendAfter:result.data.appendAfter};
}

export async function readPosCashPaperSubmission(db,scope,cashDay){
  const rows=await db.$queryRaw`
    SELECT s."id",s."createdAt",COALESCE(a."createdAt" AT TIME ZONE 'UTC',s."createdAt") AS "uploadedAt",p."id" AS "messageId",p."filename",p."mimeType",p."checksum",octet_length(p."data") AS "sizeBytes"
    FROM "CashPaperPosSubmission" s JOIN "CashPaperPosPhoto" p ON p."submissionId"=s."id"
    LEFT JOIN "WorkforceAuditLog" a ON a."id"=p."id" AND a."companyId"=s."companyId" AND a."storeId"=s."storeId" AND a."action"='CASH_PAPER_APPENDED'
    WHERE s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId}
      AND s."generation"=${scope.generation} AND s."cashDay"=${cashDay}::date
    ORDER BY p."position"`;
  if(!rows.length)return null;
  return {id:rows[0].id,createdAt:rows[0].createdAt,cashDay,
    photos:rows.map(({messageId,filename,mimeType,checksum,sizeBytes,uploadedAt})=>({messageId,filename,mimeType,checksum,sizeBytes,uploadedAt}))};
}

export function savePosCashPaperSubmission(db,scope,actorId,{cashDay,attachments,appendAfter}){
  return db.$transaction(async tx=>{
    const stores=await tx.$queryRaw`
      SELECT s."id" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId"
      WHERE s."id"=${scope.storeId} AND c."id"=${scope.companyId} AND s."active" AND c."active"
      FOR SHARE OF s,c`;
    if(!stores.length)throw paperError('CASH_PAPER_NOT_FOUND',404);
    await assertLifecycleMutation(tx,scope,scope.generation);
    if(appendAfter!==undefined){
      // Serialize additions to this day's envelope, never replace an existing photo.
      const [row]=await tx.$queryRaw`SELECT "id" FROM "CashPaperPosSubmission"
        WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId}
        AND "generation"=${scope.generation} AND "cashDay"=${cashDay}::date FOR UPDATE`;
      if(!row)throw paperError('CASH_PAPER_REFRESH');
      const current=await readPosCashPaperSubmission(tx,scope,cashDay);
      const prior=current?.photos??[];
      if(prior.length!==appendAfter){
        if(prior.length===appendAfter+attachments.length&&attachments.every((p,i)=>prior[appendAfter+i]?.checksum===p.checksum))return current;
        throw paperError('CASH_PAPER_REFRESH');
      }
      if(prior.length+attachments.length>maxPosCashPaperPhotos)throw paperError('CASH_PAPER_LIMIT',400);
      if(attachments.some(p=>prior.some(old=>old.checksum===p.checksum)))throw paperError('CASH_PAPER_DUPLICATE_PHOTO',400);
      for(const [offset,photo] of attachments.entries()){
        const position=prior.length+offset+1;
        await tx.$executeRaw`INSERT INTO "CashPaperPosPhoto" ("id","submissionId","position","filename","mimeType","checksum","data")
          VALUES (${photo.messageId},${row.id},${position},${photo.filename},${photo.mimeType},${photo.checksum},${photo.bytes})`;
        await tx.$executeRaw`INSERT INTO "WorkforceAuditLog" ("id","companyId","storeId","actorUserId","action","entityType","entityId","afterJson","createdAt")
          VALUES (${photo.messageId},${scope.companyId},${scope.storeId},${actorId},'CASH_PAPER_APPENDED','CASH_PAPER_SUBMISSION',${row.id},
          ${JSON.stringify({cashDay,position,generation:scope.generation,checksum:photo.checksum})}::jsonb,clock_timestamp() AT TIME ZONE 'UTC')`;
      }
      return readPosCashPaperSubmission(tx,scope,cashDay);
    }
    const id=randomUUID();
    const inserted=await tx.$queryRaw`
      INSERT INTO "CashPaperPosSubmission" ("id","companyId","storeId","generation","cashDay","submittedBy")
      VALUES (${id},${scope.companyId},${scope.storeId},${scope.generation},${cashDay}::date,${actorId})
      ON CONFLICT ("companyId","storeId","generation","cashDay") DO NOTHING RETURNING "id"`;
    if(inserted.length){
      for(const [index,photo] of attachments.entries()){
        await tx.$executeRaw`
          INSERT INTO "CashPaperPosPhoto" ("id","submissionId","position","filename","mimeType","checksum","data")
          VALUES (${photo.messageId},${id},${index+1},${photo.filename},${photo.mimeType},${photo.checksum},${photo.bytes})`;
      }
    }
    const submission=await readPosCashPaperSubmission(tx,scope,cashDay);
    if(submission?.photos.length!==attachments.length||
       submission.photos.some((photo,index)=>photo.checksum!==attachments[index].checksum)){
      throw paperError('CASH_PAPER_ALREADY_SUBMITTED');
    }
    return submission;
  });
}

export async function discoverPosCashPapers(db,scope,cashDay,{env=process.env,before=null}={}){
  if(!posCashPapersEnabled(scope.storeId,env)||!cashDay)return null;
  const submission=await readPosCashPaperSubmission(db,scope,cashDay);
  if(!submission||before&&new Date(submission.createdAt)>=before)return null;
  return {status:'AWAITING_READING',discoveryScope:'POS_DAILY_SUBMISSION',documentAssociation:'UNVERIFIED',readOnly:true,
    sources:submission.photos.filter(photo=>!before||new Date(photo.uploadedAt??submission.createdAt)<before).map(photo=>({
      sourceId:photo.messageId,checksum:photo.checksum,sizeBytes:photo.sizeBytes,mimeType:photo.mimeType,
      references:[{messageId:photo.messageId,filename:photo.filename,mimeType:photo.mimeType,
        uploadedAt:photo.uploadedAt??submission.createdAt,declaredCashDay:cashDay}]
    }))};
}
