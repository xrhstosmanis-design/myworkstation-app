import {createHash} from 'node:crypto';
import {buildInvoiceStockExclusionEmail} from './invoice-stock-exclusion-email.js';
import {INVOICE_STOCK_EXCLUSION_PAYLOAD,INVOICE_STOCK_EXCLUSION_REPORT} from './automatic-report-kinds.js';

const hold=()=>{throw Object.assign(new Error('Invoice stock exclusion source is on hold.'),{code:'REPORT_DISPATCH_HOLD',status:409})};
const hash=value=>createHash('sha256').update(value).digest('hex');

export async function listDueInvoiceStockExclusionEvents(db,{companyId,storeId,now,limit=5,afterEventId=''}){
  if(!Number.isInteger(limit)||limit<1||limit>20)throw new TypeError('Bounded invoice event limit required');
  const [schema]=await db.$queryRaw`SELECT to_regclass('"InvoiceStockExclusionEmail"') IS NOT NULL AS "ready"`;
  if(!schema?.ready)return [];
  return db.$queryRaw`SELECT jsonb_build_array(e."orderId", e."reopenVersion")::text AS "eventId"
    FROM "InvoiceStockExclusionEmail" e
    JOIN "AutomaticReportAutomationGrant" g ON g."companyId"=e."companyId" AND g."storeId"=e."storeId"
      AND g."reportType"=${INVOICE_STOCK_EXCLUSION_REPORT} AND g."active"=true AND g."revokedAt" IS NULL
    WHERE e."companyId"=${companyId} AND e."storeId"=${storeId} AND e."attempts"=0 AND e."sentAt" IS NULL
      AND (e."payload"->>'postedAt') >= to_char(g."notBefore" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      AND (e."payload"->>'postedAt') < ${new Date(now).toISOString()}
      AND jsonb_build_array(e."orderId", e."reopenVersion")::text>${afterEventId}
    ORDER BY "eventId" LIMIT ${limit}`;
}

export async function readInvoiceStockExclusionEvent(tx,{companyId,storeId,eventId,now}){
  let identity;
  try{identity=JSON.parse(eventId)}catch{hold()}
  if(!Array.isArray(identity)||identity.length!==2||typeof identity[0]!=='string'||!identity[0]||
    identity[0].length>120||!Number.isInteger(identity[1])||identity[1]<0||identity[1]>2147483647)hold();
  const [orderId,reopenVersion]=identity;
  const rows=await tx.$queryRaw`SELECT "payload" FROM "InvoiceStockExclusionEmail"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "orderId"=${orderId}
      AND "reopenVersion"=${reopenVersion} AND jsonb_build_array("orderId","reopenVersion")::text=${eventId}
      AND "attempts"=0 AND "sentAt" IS NULL FOR SHARE NOWAIT`;
  const payload=rows[0]?.payload;
  if(rows.length!==1||payload?.orderId!==orderId||!Number.isSafeInteger(payload.stockLineCount)||payload.stockLineCount<0||
    !Array.isArray(payload.excludedLines)||!payload.excludedLines.length||
    payload.excludedLines.some(line=>!line||!Number.isFinite(line.quantity)))hold();
  const from=payload.postedAt, posted=Date.parse(from);
  if(!Number.isFinite(posted)||new Date(posted).toISOString()!==from||posted+1>Date.parse(now))hold();
  return {eventId,from,to:new Date(posted+1).toISOString(),payload};
}

export function buildAutomaticInvoiceStockExclusionPayload(event,{companyId,storeId,storeName,settingsVersion,period}){
  if(event.from!==period.from||event.to!==period.to)hold();
  const {subject,text}=buildInvoiceStockExclusionEmail({...event.payload,storeName,backofficeUrl:undefined});
  const metadata={
    format:INVOICE_STOCK_EXCLUSION_PAYLOAD,scope:{companyId,storeId},frequency:'EVENT',period,
    sourceFingerprint:hash(JSON.stringify([event.eventId,event.payload])),
    financialFinality:'PROVISIONAL',
    financialLimitations:['Ενημέρωση για γραμμές τιμολογίου που εξαιρέθηκαν από την παραλαβή αποθέματος.']
  };
  const body=JSON.stringify({...metadata,eventId:event.eventId,settingsVersion,financialReconciliationComplete:false,
    employeeLiabilityAdjusted:false,subject:subject.slice(0,300),text});
  const byteLength=Buffer.byteLength(body);
  if(byteLength>2097152)hold();
  return {...metadata,contentType:'application/json; charset=utf-8',body,byteLength,payloadFingerprint:hash(body)};
}
