import {readCashEventSales,readCashEventSalesBatch,cashEventSessionBatchLimit} from './cash-event-sales-source.js';
import {readCashExpenseEvidence,cashExpenseFindings,purchaseDocumentMime,recordedPosPayrollKind} from './cash-expense-evidence.js';
import {readCashReviewState} from './cash-review-balance.js';
import {readCashControlRule} from './cash-control-rules.js';
import {exactCents,hash,reconcileError} from './cash-reconciliation-contract.js';
import {readCashChatEvidence} from './cash-chat-evidence.js';
import {discoverPosCashPapers} from './cash-paper-pos-submission.js';
import {createCashPaperRepository} from './cash-paper-repository.js';
import {projectAutomaticPaperEvidence,boundAutomaticPaperDiscovery,automaticPaperByteLimit} from './cash-paper-automatic.js';
import {readStoredCashPaperPreview} from './cash-paper-stored-preview.js';
import {readCashReviewEvidence} from './cash-review-evidence.js';
import {readFullCashEventEvidence} from './cash-full-audit.js';

import {readCashNetlinkShiftEvidence} from './cash-netlink-shift-evidence.js';

const safeDocumentNumber=value=>String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,200);
export const cashReconciliationSourceLimit=200;
export async function readReconciliationSession(db,scope,id,rule,eventCollector){
  const rows=await db.$queryRaw`SELECT s."id",s."companyId",s."storeId",s."terminalPos",s."status",s."openedBy",s."openedByName",s."shiftLabel",s."openedAt",s."closedAt",s."variance",s."cardVariance",s."openingOperational",s."actualOperational",s."updatedAt",to_jsonb(s) AS "automaticSnapshot",to_jsonb(n) AS "nextSession",to_jsonb(p) AS "previousSession",current_setting('transaction_isolation') AS "sourceIsolation" FROM "CashShiftSession" s LEFT JOIN LATERAL (
    SELECT next."id",next."companyId",next."storeId",next."terminalPos",next."status",next."openedAt",next."closedAt",next."openedByName"
    FROM "CashShiftSession" next WHERE next."companyId"=s."companyId" AND next."storeId"=s."storeId" AND next."terminalPos"=s."terminalPos"
      AND (next."openedAt">s."openedAt" OR (next."openedAt"=s."openedAt" AND next."id">s."id")) ORDER BY next."openedAt",next."id" LIMIT 1
  ) n ON TRUE LEFT JOIN LATERAL (
    SELECT previous."id",previous."companyId",previous."storeId",previous."terminalPos",previous."status",previous."openedAt",previous."closedAt",previous."openedByName"
    FROM "CashShiftSession" previous WHERE previous."companyId"=s."companyId" AND previous."storeId"=s."storeId" AND previous."terminalPos"=s."terminalPos"
      AND (previous."openedAt"<s."openedAt" OR (previous."openedAt"=s."openedAt" AND previous."id"<s."id")) ORDER BY previous."openedAt" DESC,previous."id" DESC LIMIT 1
  ) p ON TRUE WHERE s."id"=${id} AND s."companyId"=${scope.companyId} AND s."storeId"=${scope.storeId} LIMIT 1`;
  const {automaticSnapshot,sourceIsolation,...session}=rows[0]||{};
  if(!session||session.companyId!==scope.companyId||session.storeId!==scope.storeId||session.id!==id||!session.terminalPos)throw reconcileError('CASH_RECONCILIATION_NOT_FOUND',404);
  const transactions=await db.$queryRaw`SELECT to_jsonb(t)-'attachmentData' AS record,t."amount"::text AS "snapshotAmount",md5(COALESCE(to_jsonb(t)->>'attachmentData','')) AS "attachmentDigest",(t."attachmentData" IS NOT NULL) AS "hasAttachment" FROM "StoreTransaction" t WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."sessionId"=${id} ORDER BY t."id" LIMIT 501`;
  if(transactions.length>500||transactions.some(t=>t.record?.companyId!==scope.companyId||t.record?.storeId!==scope.storeId||t.record?.sessionId!==id))throw reconcileError('CASH_RECONCILIATION_LIMIT');
  let review;
  if(['repeatable read','serializable'].includes(sourceIsolation)){
    let reviewRows;
    try{reviewRows=await db.$queryRaw`SELECT "id","decision","amount","note","actorId","actorName","snapshotJson","createdAt" FROM "CashControlReview" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "sessionId"=${id} ORDER BY "createdAt","id" LIMIT 501`;}
    catch{
      // Retain the exceptional legacy limit/error boundary. PostgreSQL SQL
      // errors may already have aborted the transaction; this is not a retry.
      const count=await db.$queryRaw`SELECT COUNT(*)::int AS count FROM "CashControlReview" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "sessionId"=${id}`;
      if(!Number.isInteger(count[0]?.count)||count[0].count>500)throw reconcileError('CASH_RECONCILIATION_LIMIT');
      reviewRows=null;
    }
    if(reviewRows!==null&&(!Array.isArray(reviewRows)||reviewRows.length>500))throw reconcileError('CASH_RECONCILIATION_LIMIT');
    review=await readCashReviewState(db,{...session,sessionId:id},{enabled:rule.mode!=='POS_EFTPOS_ONLY',loadedTransactions:transactions,reviewRows});
  }else{
    // apply() and unknown callers can use ReadCommitted. Keep their original
    // COUNT + fresh SQL snapshot/read sequence, with no earlier-row reuse.
    const count=await db.$queryRaw`SELECT COUNT(*)::int AS count FROM "CashControlReview" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "sessionId"=${id}`;
    if(!Number.isInteger(count[0]?.count)||count[0].count>500)throw reconcileError('CASH_RECONCILIATION_LIMIT');
    review=await readCashReviewState(db,{...session,sessionId:id},{enabled:rule.mode!=='POS_EFTPOS_ONLY'});
  }
  const initialCents=exactCents(session.variance),cardCents=exactCents(session.cardVariance),basisCents=review.balance.status==='VALID'?exactCents(review.balance.unexplainedVariance):null;
  const originalTransactions=transactions.map(({record,attachmentDigest})=>({record,attachmentDigest}));
  const sourceHash=hash({version:1,session,transactions:originalTransactions,review,rule});
  const expenseInputs=transactions.map(({record,hasAttachment})=>({...record,hasAttachment,purchaseDocumentId:record.attachmentMimeType===purchaseDocumentMime?record.attachmentFilename:null}));
  const payrollPayments=[],otherExpenses=[];
  for(const row of expenseInputs){
    const kind=recordedPosPayrollKind(row);
    if(kind)payrollPayments.push({kind,amountCents:exactCents(row.amount)});
    else otherExpenses.push(row);
  }
  const expenseChecks=await readCashExpenseEvidence(db,scope,otherExpenses);
  const payrollExpenses=expenseChecks.filter(row=>row.status==='PAYROLL_RECORDED').map(row=>({amountCents:exactCents(row.amount)}));
  const supplierAdvances=expenseChecks.filter(row=>row.status==='SUPPLIER_ADVANCE_RECORDED').map(row=>({amountCents:exactCents(row.amount),documents:[],advance:true}));
  const expenseAllocations=expenseChecks.filter(row=>row.type==='SUPPLIER_PAYMENT'&&row.status==='MATCHED'&&(row.allocations||row.documentNumber))
    .map(row=>({amountCents:exactCents(row.amount),documents:row.allocations??[{
      documentNumber:safeDocumentNumber(row.documentNumber),documentType:row.documentType??'INVOICE',amountCents:exactCents(row.amount)
    }]})).concat(supplierAdvances);
  const expenseFindings=cashExpenseFindings(expenseChecks).map(({documentNumber,...f})=>({code:f.code,amountCents:exactCents(f.amount),occurredAt:f.at?new Date(f.at).toISOString():null,transactionId:f.transactionId,evidenceHash:hash(f),...(documentNumber?{documentNumber:safeDocumentNumber(documentNumber)}:{}),...(f.awaitingDocumentApproval?{awaitingDocumentApproval:true}:{}),...(f.documentTotal==null?{}:{documentTotalCents:exactCents(f.documentTotal),documentPaidCents:exactCents(f.documentPaymentTotal),documentRemainingCents:exactCents(f.remainingDocumentAmount)})}));
  const deferEvents=eventCollector&&['repeatable read','serializable'].includes(sourceIsolation);
  const eventSales=deferEvents?null:await readCashEventSales(db,scope,session);
  const next=session.nextSession;
  const nextClosed=Boolean(next&&next.companyId===scope.companyId&&next.storeId===scope.storeId&&next.terminalPos===session.terminalPos&&next.status==='CLOSED'&&next.closedAt&&new Date(next.closedAt)>=new Date(next.openedAt)&&new Date(session.closedAt)<=new Date(next.openedAt));
  const result={session,sourceHash,...(automaticSnapshot?{automaticSnapshot,automaticTransactions:transactions.map(t=>t.record)}:{}),expenseFindings,...(payrollPayments.length?{payrollPayments}:{}),...(payrollExpenses.length?{payrollExpenses}:{}),...(expenseAllocations.length?{expenseAllocations}:{}),eventSales,initialCents,cardCents,basisCents,reviewStatus:review.balance.status,explainedCents:exactCents(review.balance.explainedAmount),nextClosed,
    transactions:transactions.map(t=>({id:t.record.id,type:t.record.type,amountCents:exactCents(t.record.amount),reversed:Boolean(t.record.reversedAt),cashEffect:t.record.subtractFromShift===true,...(typeof t.record.description==='string'&&typeof t.record.paymentMethod==='string'?{description:t.record.description,paymentMethod:t.record.paymentMethod}:{}),occurredAt:t.record.occurredAt}))};
  if(deferEvents)eventCollector.push(result);
  return result;
}
export async function readStoredCashPaperEvidence(db,scope,{sessions,selectedIds,period,store},{checkChatSchema=false,window=null}={}){
  // A failed query on a legacy schema aborts the scheduler's PostgreSQL
  // snapshot even when the discovery layer catches the exception.
  const [schema]=checkChatSchema?await db.$queryRaw`
    SELECT COUNT(*) FILTER (WHERE attname<>'cashDay')::int = 10 AS "available",
      COUNT(*) FILTER (WHERE attname='cashDay' AND atttypid='date'::regtype)::int = 1 AS "declaredDayAvailable"
    FROM pg_attribute
    WHERE attrelid=to_regclass(format('%I.%I',current_schema(),'StoreChatMessage'))
      AND attnum>0 AND NOT attisdropped
      AND attname IN ('id','companyId','storeId','category','createdAt','attachmentName',
        'attachmentMimeType','attachmentSize','attachmentChecksum','attachmentData','cashDay')
  `:[{available:true,declaredDayAvailable:true}];
  const filter=window&&!schema?.declaredDayAvailable?{from:window.from,to:window.to}:window;
  const cashDay=window?.cashDay??(period.from===period.to?period.from:null);
  const discovered=await discoverPosCashPapers(db,scope,cashDay,{before:window?.to})??(schema?.available?await readCashChatEvidence(db,scope,filter)
    :{status:'UNAVAILABLE',reason:'CHAT_SOURCE_UNAVAILABLE',sources:[]});
  const repository=createCashPaperRepository(db);
  const {discovery,papers}=await readStoredCashPaperPreview({repository,scope,discovery:discovered,admitted:boundAutomaticPaperDiscovery(discovered),byteLimit:automaticPaperByteLimit});
  return projectAutomaticPaperEvidence({scope,sessions,papers,discovery,selectedIds,period,storeName:store.name,notebookCashDay:window?.cashDay});
}

export async function readReconciliationSources(db,scope,period,extraIds=[],{paperWindow=null}={}){
  const stores=await db.store.findUnique({where:{id:scope.storeId},select:{id:true,companyId:true,name:true}});
  if(!stores||stores.companyId!==scope.companyId)throw reconcileError('CASH_RECONCILIATION_NOT_FOUND',404);
  const rule=await readCashControlRule(db,stores);
  const rows=await db.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND ((CASE WHEN ${scope.cashEmailByOpening===true} THEN "openedAt" ELSE "closedAt" END) AT TIME ZONE 'Europe/Athens')::date BETWEEN ${period.from}::date AND ${period.to}::date ORDER BY "closedAt","id" LIMIT 201`;
  if(rows.length>cashReconciliationSourceLimit)throw reconcileError('CASH_RECONCILIATION_LIMIT');
  const selectedIds=rows.map(r=>r.id),ids=[...new Set([...selectedIds,...extraIds])];
  if(ids.length>500||selectedIds.some(id=>typeof id!=='string')||new Set(selectedIds).size!==selectedIds.length)throw reconcileError('CASH_RECONCILIATION_LIMIT');
  const sessions=new Map(),eventCollector=[];let cursor=0;
  await Promise.all(Array.from({length:Math.min(2,ids.length)},async()=>{while(cursor<ids.length){const id=ids[cursor++];sessions.set(id,await readReconciliationSession(db,scope,id,rule,eventCollector));}}));
  const neighbours=[...new Set([...sessions.values()].flatMap(s=>[s.session.previousSession?.id,s.session.nextSession?.id]).filter(Boolean))];
  if(new Set([...ids,...neighbours]).size>500)throw reconcileError('CASH_RECONCILIATION_LIMIT');
  for(const id of neighbours)if(!sessions.has(id))sessions.set(id,await readReconciliationSession(db,scope,id,rule,eventCollector));
  // Collector lifetime is this source invocation only. Unknown/ReadCommitted
  // callers and standalone reads retain their original query sequence.
  for(let index=0;index<eventCollector.length;index+=cashEventSessionBatchLimit){
    const batch=eventCollector.slice(index,index+cashEventSessionBatchLimit);
    const events=await readCashEventSalesBatch(db,scope,batch.map(s=>s.session));
    for(const source of batch){
      if(!events.has(source.session.id))throw new Error('Incomplete cash event batch');
      source.eventSales=events.get(source.session.id);
    }
  }
  if(scope.includeNetlink===true){
    const netlink=await readCashNetlinkShiftEvidence(db,scope,selectedIds);
    for(const id of selectedIds)sessions.get(id).netlinkEvidence=netlink.get(id)??null;
  }
  let paperEvidence;
  if(scope.fullAudit===true){
    paperEvidence=await readStoredCashPaperEvidence(db,scope,{sessions,selectedIds,period,store:stores},{checkChatSchema:paperWindow!==null,window:paperWindow});
    for(const id of selectedIds){const original=sessions.get(id);
      original.fullEvidence={duplicates:await readCashReviewEvidence(db,{...original.session,sessionId:id},{includeChat:false}),events:await readFullCashEventEvidence(db,scope,original.session,original.automaticTransactions||[])};
    }
  }
  return {store:stores,rule,sessions,selectedIds,period,...(scope.cashEmailByOpening===true?{byOpening:true}:{}),coverage:'BOUNDED_CLOSED_SHIFTS',limit:cashReconciliationSourceLimit,...(paperEvidence?{paperEvidence}:{})};
}
