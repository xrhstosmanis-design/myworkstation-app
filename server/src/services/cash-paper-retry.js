import {paperKey,intentId,completionId} from './cash-paper-contract.js';

// Legacy wallet IDs are random. Timing narrows candidates but never authorizes a retry.
// The platform's confirmed zero-cost settlement must explicitly bind this exact source.
export async function reviewedRetry(tx,scope,actor,messageId,checksum,rows,model){
  const key=paperKey(scope,checksum),reference='POS404:'+key;
  const start=rows.find(r=>r.id===intentId(key)),end=rows.find(r=>r.id===completionId(key));
  if(!['OWNER','SUPER_ADMIN'].includes(actor?.role)||!messageId.startsWith('pos-cash-paper:')||
    rows.length!==2||start?.afterJson?.messageId!==messageId||end?.afterJson?.messageId!==messageId||
    end.afterJson.status!=='REQUIRES_REVIEW'||end.afterJson.reason!=='READING_UNCERTAIN')return null;
  const entries=await tx.$queryRaw`
    SELECT e.status,e.tariff->>'model' AS model,e."chargedMicros",e."resolutionReference",
      e.usage->>'reviewReference' AS confirmation,
      EXISTS (SELECT 1 FROM "AiOwnerWalletAudit" a WHERE a."companyId"=e."companyId"
        AND a.event='USAGE_REVIEW' AND a.detail->>'id'=e.id
        AND a.detail->'evidence' @> '{"stage":"RESPONSE","responseOk":false,"httpStatus":404}'::jsonb) AS rejected,
      EXISTS (SELECT 1 FROM "AiOwnerWalletAudit" a WHERE a."companyId"=e."companyId"
        AND a.event='REVIEW_RESOLVED' AND a."actorId"=e."actorId" AND a."actorId"<>''
        AND a.detail->>'id'=e.id AND a.detail->>'amountMicros'='0'
        AND a.detail->>'resolutionReference'=e."resolutionReference") AS resolved
    FROM "AiOwnerWalletEntry" e
    WHERE e."companyId"=${scope.companyId} AND e."storeId"=${scope.storeId}
      AND e.kind='USAGE' AND e.feature='CASH_PAPER_READING'
      AND e."createdAt" BETWEEN ${start.createdAt} AND ${end.createdAt}
    LIMIT 2`;
  const [entry]=entries;
  if(entries.length!==1||!entry.rejected||!entry.model||String(entry.chargedMicros)!=='0')return null;
  if(entry.status==='REVIEW'&&!entry.resolutionReference)
    return actor.role==='SUPER_ADMIN'?{status:'REVIEW_PENDING',reference}:{status:'REVIEW_PENDING'};
  if(entry.status!=='SETTLED'||!entry.resolved||entry.confirmation!==reference||
    entry.resolutionReference!==reference)return null;
  return {status:model&&model!==entry.model?'READY':'MODEL_REQUIRED'};
}
