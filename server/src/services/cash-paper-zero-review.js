import {paperKey} from './cash-paper-contract.js';

// An HTTP error does not establish zero cost. The platform operator must check
// provider usage independently before confirming this one specific reservation.
export async function paperZeroReview(db,companyId,entryId){
  const rows=await db.$queryRaw`
    SELECT e."id",e."storeId",s."name" AS "storeName",e."createdAt",e."reservedMicros"::text AS "reservedMicros",
      e.tariff->>'model' AS model,sub."generation"::text AS generation,sub."cashDay"::date::text AS "cashDay",
      p.checksum,i."entityId" AS "sourceKey"
    FROM "AiOwnerWalletEntry" e
    JOIN "Store" s ON s.id=e."storeId" AND s."companyId"=e."companyId" AND s.active
    JOIN "CashPaperPosPhoto" p ON p.id=e.tariff #>> '{activity,documentId}' AND p.id LIKE 'pos-cash-paper:%'
    JOIN "CashPaperPosSubmission" sub ON sub.id=p."submissionId" AND sub."companyId"=e."companyId" AND sub."storeId"=e."storeId"
    JOIN "WorkforceAuditLog" i ON i."companyId"=e."companyId" AND i."storeId"=e."storeId"
      AND i."entityType"='CASH_PAPER_READING' AND i.action='CASH_PAPER_REQUESTED'
      AND i.id='cash-paper-intent:'||i."entityId" AND i."afterJson"->>'messageId'=p.id
    JOIN "WorkforceAuditLog" c ON c.id='cash-paper-result:'||i."entityId" AND c."entityId"=i."entityId"
      AND c."entityType"=i."entityType" AND c."companyId"=e."companyId" AND c."storeId"=e."storeId"
      AND c.action='CASH_PAPER_COMPLETED' AND c."afterJson"->>'messageId'=p.id
    WHERE e.id=${entryId} AND e."companyId"=${companyId} AND e.kind='USAGE' AND e.feature='CASH_PAPER_READING'
      AND e.status='REVIEW' AND e."resolutionReference" IS NULL AND e."chargedMicros"=0 AND e."reservedMicros">0
      AND e."createdAt" BETWEEN i."createdAt" AND c."createdAt"
      AND i."afterJson"->>'checksum'=p.checksum AND c."afterJson"->>'checksum'=p.checksum
      AND i."afterJson"->>'generation'=sub.generation::text AND c."afterJson"->>'generation'=sub.generation::text
      AND i."afterJson" @> '{"version":1,"status":"PENDING"}'::jsonb
      AND c."afterJson" @> '{"version":1,"status":"REQUIRES_REVIEW","reason":"READING_UNCERTAIN"}'::jsonb
      AND EXISTS (SELECT 1 FROM "AiOwnerWalletAudit" a WHERE a."companyId"=e."companyId"
        AND a.event='USAGE_REVIEW' AND a.detail->>'id'=e.id
        AND a.detail->'evidence' @> '{"stage":"RESPONSE","responseOk":false,"httpStatus":404}'::jsonb)
      AND NOT EXISTS (SELECT 1 FROM "AiOwnerWalletEntry" other WHERE other."companyId"=e."companyId"
        AND other."storeId"=e."storeId" AND other.kind='USAGE' AND other.feature=e.feature AND other.id<>e.id
        AND other."createdAt" BETWEEN i."createdAt" AND c."createdAt")
    LIMIT 2`;
  if(rows.length!==1)return null;
  const {checksum,generation,sourceKey,...preview}=rows[0];
  if(preview.id!==entryId||!preview.model||sourceKey!==paperKey({companyId,storeId:preview.storeId,generation},checksum))return null;
  return {...preview,resolutionReference:'POS404:'+sourceKey};
}
