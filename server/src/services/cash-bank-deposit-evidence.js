import {exactCents} from './cash-reconciliation-contract.js';

export async function readCashBankDepositEvidence(db,scope,sessions,selectedIds){
 const deposits=selectedIds.flatMap(sessionId=>(sessions.get(sessionId)?.transactions??[])
  .filter(row=>row.type==='BANK_DEPOSIT'&&!row.reversed)
  .map(row=>({...row,sessionId})));
 if(!deposits.length)return [];
 const [schema]=await db.$queryRaw`SELECT to_regclass('"BankLedgerEntry"') IS NOT NULL
  AND to_regclass('"StoreOperatorAudit"') IS NOT NULL AS available`;
 const entries=schema?.available?await db.$queryRaw`
  SELECT e."sourceTransactionId",e."status",e."amount"::text AS amount,
   to_jsonb(e)->>'proofAmount' AS "proofAmount",e."attachmentData" IS NOT NULL AS "hasProof",
   EXISTS(SELECT 1 FROM "StoreOperatorAudit" a
    WHERE a."companyId"=e."companyId" AND a."storeId"=e."storeId"
     AND a."eventType"='BANK_DEPOSIT_PROOF_UPLOADED'
     AND a."details"->>'bankLedgerEntryId'=e."id"
     AND a."details"->>'transactionId'=e."sourceTransactionId"
     AND a."details"->>'proofSource'='PDF_TEXT'
     AND (CASE WHEN jsonb_typeof(a."details"->'proofAmount')='number' THEN (a."details"->>'proofAmount')::numeric END)=NULLIF(to_jsonb(e)->>'proofAmount','')::numeric) AS "readFromProof"
  FROM "BankLedgerEntry" e
  WHERE e."companyId"=${scope.companyId} AND e."storeId"=${scope.storeId}
    AND e."type"='CASH_DEPOSIT' AND e."sourceTransactionId"=ANY(${deposits.map(row=>row.id)}::text[])
 `:[];
 const byTransaction=new Map(entries.map(entry=>[entry.sourceTransactionId,entry]));
 return deposits.map(row=>{
  const entry=byTransaction.get(row.id);
  const proof=entry?.hasProof&&entry.readFromProof&&entry.status!=='CANCELLED'&&exactCents(entry.amount)===row.amountCents
   ?exactCents(entry.proofAmount):null;
  const usable=Number.isSafeInteger(proof)&&proof>0&&Number.isSafeInteger(row.amountCents-proof);
  return {sessionId:row.sessionId,transactionId:row.id,kind:'BANK_DEPOSIT',line:null,filename:'Τραπεζικό αποδεικτικό',amountCents:usable?proof:null,
   recordedAmountCents:row.amountCents,status:usable&&proof===row.amountCents&&entry.status==='CONFIRMED'?'MATCHED':'UNRESOLVED',
   reason:usable&&proof===row.amountCents&&entry.status==='CONFIRMED'?'BANK_PROOF_MATCHED':usable&&proof!==row.amountCents?'BANK_PROOF_DIFFERS':'BANK_PROOF_UNVERIFIED'};
 });
}
