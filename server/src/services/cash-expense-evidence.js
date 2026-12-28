// Read-only evidence. Settlement totals never alter a shift's cash or review balance.
export const purchaseDocumentMime='application/vnd.myworkstation.purchase-document';
const expenseTypes=new Set(['SUPPLIER_PAYMENT','OTHER_EXPENSE']);
const cents=value=>{
  if(value==null||typeof value==='boolean'||String(value).trim()==='')return null;
  const n=Number(value),rounded=Math.round(n*100);
  return Number.isFinite(n)&&Number.isSafeInteger(rounded)&&Math.abs(n*100-rounded)<0.000001?rounded:null;
};
const money=value=>value==null?null:value/100;
export function recordedPosPayrollKind(row){
  if(row.type!=='OTHER_EXPENSE'||row.reversedAt||row.purchaseDocumentId||!(cents(row.amount)>0))return null;
  const description=String(row.description||'').replace(/^ΧΩΡΙΣ ΠΑΡΑΣΤΑΤΙΚΟ — Δηλώνω υπεύθυνα ότι [^\n]+?την ευθύνη της καταχώρισης\. /u,'');
  const match=description.match(/^ΜΙΣΘΟΔΟΣΙΑ — Εργαζόμενος: [^\n]+? — Περίοδος: [^\n]+? — Είδος: (Υπερωρία|Εξόφληση ρεπό|Προκαταβολή|Διαφορά μισθοδοσίας)(?= — |$)/u);
  return match?.[1]||null;
}
export function expenseDocumentCheck(row,document,sourceStatus='AVAILABLE',lookupRequired=false){
  const amount=cents(row.amount),linked=Boolean(row.purchaseDocumentId)||lookupRequired;
  const base={...row,amount:money(amount),documentTotal:null,documentPaymentTotal:null,cashPaymentTotal:null,externalPaymentTotal:null,paymentCount:null,difference:null,remainingDocumentAmount:null,paymentSource:row.subtractFromShift===true?'CASH_SHIFT':row.subtractFromShift===false?'EXTERNAL':'UNKNOWN',hasEvidence:Boolean(row.hasAttachment),status:'NO_DOCUMENT'};
  if(row.reversedAt)return {...base,status:'REVERSED'};
  if(!linked)return {...base,status:row.hasAttachment?'ATTACHMENT_ONLY':'NO_DOCUMENT'};
  if(sourceStatus!=='AVAILABLE')return {...base,status:'SOURCE_UNAVAILABLE'};
  if(!document)return {...base,status:'DOCUMENT_UNRESOLVED'};
  const gross=cents(document.documentTotal),paid=cents(document.documentPaymentTotal),cash=cents(document.cashPaymentTotal),external=cents(document.externalPaymentTotal),count=Number(document.paymentCount);
  const reference={documentNumber:document.documentNumber,documentType:document.documentType};
  const supplierDraft=document.documentStatus==='DRAFT'&&row.type==='SUPPLIER_PAYMENT';
  if(document.documentStatus==='DRAFT'&&!supplierDraft)return {...base,...reference,status:'DOCUMENT_AWAITING_APPROVAL'};
  if((document.documentStatus!=='APPROVED'&&!supplierDraft)||gross==null||gross<=0||amount==null||amount<=0||paid==null||cash==null||external==null||paid<amount||cash<0||external<0||cash+external!==paid||!Number.isSafeInteger(count)||count<1||Number(document.invalidPaymentCount)!==0||base.paymentSource==='UNKNOWN'||(row.subtractFromShift===true&&!row.sessionId))return {...base,...reference,status:'DOCUMENT_RECHECK'};
  const difference=paid-gross;
  return {...base,hasEvidence:true,...reference,documentTotal:money(gross),documentPaymentTotal:money(paid),cashPaymentTotal:money(cash),externalPaymentTotal:money(external),paymentCount:count,difference:money(difference),remainingDocumentAmount:money(Math.max(0,-difference)),status:difference===0?'MATCHED':difference<0?'PARTIALLY_PAID':'AMOUNT_MISMATCH'};
}
export async function readSupplierPaymentAllocations(db,scope,paymentIds){
  const allocations=new Map();
  if(paymentIds.length&&scope.companyId){
    const rows=await db.$queryRaw`
      SELECT t."id",d."documentNumber",d."documentType",a."amount"
      FROM "StoreTransaction" t
      JOIN "SupplierPaymentSettlement" s ON s."transactionId"=t."id"
        AND s."companyId"=t."companyId" AND s."storeId"=t."storeId" AND s."supplierId"=t."supplierId"
        AND s."status"<>'CANCELLED'
      JOIN "SupplierPaymentAllocation" a ON a."settlementId"=s."id" AND a."companyId"=s."companyId"
      JOIN "PurchaseDocument" d ON d."id"=a."purchaseDocumentId"
        AND d."companyId"=s."companyId" AND d."storeId"=s."storeId" AND d."supplierId"=s."supplierId"
      WHERE t."companyId"=${scope.companyId} AND (${scope.storeId??null}::text IS NULL OR t."storeId"=${scope.storeId??null})
        AND t."id"=ANY(${paymentIds}::text[]) AND t."reversedAt" IS NULL
      ORDER BY t."id",d."documentNumber",a."id"`;
    for(const {id,documentNumber,documentType,amount} of rows){
      const linked=allocations.get(id)||[];
      linked.push({documentNumber:documentNumber||'Χωρίς αριθμό',documentType,amountCents:cents(amount)});
      allocations.set(id,linked);
    }
  }
  return allocations;
}
async function readRecordedPayrollLinks(db,{companyId,storeId},ids){
  if(!companyId||!storeId||!ids.length||ids.length>500)return new Set();
  const [schema]=await db.$queryRaw`
    SELECT to_regclass('"WorkforceEmployeePayment"') IS NOT NULL
      AND to_regclass('"WorkforceEmployee"') IS NOT NULL AS "available"`;
  if(!schema?.available)return new Set();
  const rows=await db.$queryRaw`
    SELECT t."id"
    FROM "StoreTransaction" t
    JOIN "WorkforceEmployeePayment" p ON p."sourceType"='STORE_TRANSACTION' AND p."sourceId"=t."id"
    WHERE t."companyId"=${companyId} AND t."storeId"=${storeId} AND t."id"=ANY(${ids}::text[])
      AND t."type"='OTHER_EXPENSE' AND t."reversedAt" IS NULL
    GROUP BY t."id"
    HAVING COUNT(*)=1 AND BOOL_AND(COALESCE(
      p."companyId"=t."companyId" AND p."storeId"=t."storeId" AND p."approvalStatus"='APPROVED'
      AND t."amount">0 AND p."amount"=t."amount" AND p."paymentMethod"=t."paymentMethod"
      AND EXISTS(SELECT 1 FROM "WorkforceEmployee" e WHERE e."id"=p."employeeId" AND e."companyId"=t."companyId"),
      FALSE))`;
  return new Set(rows.map(row=>row.id));
}

export async function readCashExpenseEvidence(db,scope,transactions){
  const expenses=transactions.filter(row=>expenseTypes.has(row.type));
  const current=expenses.filter(row=>!row.reversedAt);
  const ids=[...new Set(current.map(row=>row.purchaseDocumentId).filter(Boolean))];
  const unlinkedIds=[...new Set(current.filter(row=>row.type==='SUPPLIER_PAYMENT'&&!row.purchaseDocumentId&&cents(row.amount)>0).map(row=>row.id))];
  let documents=[],status='AVAILABLE';
  if(ids.length||unlinkedIds.length){
    if(!scope.companyId||!scope.storeId||ids.length+unlinkedIds.length>500)status='UNAVAILABLE';
    else try{
      if(unlinkedIds.length){
        const [schema]=await db.$queryRaw`SELECT to_regclass('"PurchaseDocument"') IS NOT NULL AS available`;
        if(!schema?.available)return expenses.map(row=>expenseDocumentCheck(row,null,'UNAVAILABLE',unlinkedIds.includes(row.id)));
      }
      documents=await db.$queryRaw`
        -- The store's payments are read once and matched to every document; reading the ledger per document stalled the database.
        WITH payments AS MATERIALIZED (
          SELECT t."id",t."type",t."amount",t."subtractFromShift",t."sessionId",t."attachmentMimeType",t."attachmentFilename"
          FROM "StoreTransaction" t
          WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId}
            AND t."type" IN ('SUPPLIER_PAYMENT','OTHER_EXPENSE') AND t."reversedAt" IS NULL
        ),documents AS MATERIALIZED (
          SELECT p."id",p."documentNumber",to_jsonb(p)->>'documentType' AS "documentType",p."status" AS "documentStatus",p."totalGross" AS "documentTotal",to_jsonb(p)->>'paymentTransactionId' AS "paymentTransactionId"
          FROM "PurchaseDocument" p
          WHERE p."companyId"=${scope.companyId} AND p."storeId"=${scope.storeId} AND (p."id"=ANY(${ids}::text[]) OR (to_jsonb(p)->>'paymentTransactionId')=ANY(${unlinkedIds}::text[])) LIMIT 501
        )
        SELECT d.*,a."paymentCount",a."invalidPaymentCount",a."documentPaymentTotal",a."cashPaymentTotal",a."externalPaymentTotal"
        FROM documents d
        CROSS JOIN LATERAL (
          SELECT COUNT(*)::int AS "paymentCount",
            COUNT(*) FILTER (WHERE NOT COALESCE(t."amount">0 AND t."amount"::text NOT IN ('NaN','Infinity','-Infinity') AND t."amount"=ROUND(t."amount",2) AND t."subtractFromShift" IS NOT NULL AND (t."subtractFromShift"=false OR t."sessionId" IS NOT NULL),false))::int AS "invalidPaymentCount",
            COALESCE(SUM(t."amount"),0) AS "documentPaymentTotal",
            COALESCE(SUM(t."amount") FILTER (WHERE t."subtractFromShift"=true),0) AS "cashPaymentTotal",
            COALESCE(SUM(t."amount") FILTER (WHERE t."subtractFromShift"=false),0) AS "externalPaymentTotal"
          FROM payments t
          WHERE (t."attachmentMimeType"=${purchaseDocumentMime} AND t."attachmentFilename"=d."id")
            OR (t."type"='SUPPLIER_PAYMENT' AND t."id"=d."paymentTransactionId"
              AND (t."attachmentMimeType" IS DISTINCT FROM ${purchaseDocumentMime} OR t."attachmentFilename"=d."id"))
        ) a`;
    }catch{status='UNAVAILABLE'}
  }
  if(documents.length>500){
    documents=[];
    status='UNAVAILABLE';
  }
  const payrollIds=[...new Set(current.filter(row=>row.type==='OTHER_EXPENSE'&&!row.purchaseDocumentId&&cents(row.amount)>0).map(row=>row.id))];
  const payroll=await readRecordedPayrollLinks(db,scope,payrollIds);
  const byId=new Map(documents.map(doc=>[doc.id,doc]));
  const [allocationSchema]=unlinkedIds.length?await db.$queryRaw`SELECT to_regclass('"SupplierPaymentSettlement"') IS NOT NULL AND to_regclass('"SupplierPaymentAllocation"') IS NOT NULL AS "allocationsAvailable", to_regclass('"StoreOperatorAudit"') IS NOT NULL AS "advanceEvidenceAvailable"`:[];
  const allocations=allocationSchema?.allocationsAvailable?await readSupplierPaymentAllocations(db,scope,unlinkedIds):new Map();
  const advanceIds=unlinkedIds.filter(id=>!allocations.has(id));
  const advances=allocationSchema?.allocationsAvailable&&allocationSchema.advanceEvidenceAvailable&&advanceIds.length?new Set((await db.$queryRaw`
    SELECT t."id" FROM "StoreTransaction" t JOIN "SupplierPaymentSettlement" s
      ON s."transactionId"=t."id" AND s."companyId"=t."companyId" AND s."storeId"=t."storeId"
      AND s."supplierId"=t."supplierId" AND s."paymentMethod"=t."paymentMethod" AND s."status"='CONFIRMED'
    WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId} AND t."id"=ANY(${advanceIds}::text[])
      AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL AND t."amount">0
      AND NOT EXISTS (SELECT 1 FROM "SupplierPaymentAllocation" a WHERE a."settlementId"=s."id")
      AND EXISTS (SELECT 1 FROM "StoreOperatorAudit" audit
        WHERE audit."companyId"=t."companyId" AND audit."storeId"=t."storeId"
          AND audit."details"->>'transactionId'=t."id" AND audit."details"->>'advanceAcknowledged'='true'
          AND audit."eventType" IN ('SUPPLIER_ADVANCE_DECLARED','SUPPLIER_SETTLEMENT_CONFIRMED','SUPPLIER_SETTLEMENT_NO_DOCUMENT_DECLARED'))
  `).map(row=>row.id)):new Set();
  const byPayment=new Map();
  for(const doc of documents){
    if(doc.paymentTransactionId)byPayment.set(doc.paymentTransactionId,byPayment.has(doc.paymentTransactionId)?null:doc);
  }
  return expenses.map(row=>{
    if(advances.has(row.id))return {...expenseDocumentCheck(row,null),status:'SUPPLIER_ADVANCE_RECORDED'};
    if(payroll.has(row.id))return {...expenseDocumentCheck(row,null),status:'PAYROLL_RECORDED'};
    const linked=allocations.get(row.id);
    if(linked){
      const result=expenseDocumentCheck(row,byId.get(row.purchaseDocumentId),status);
      const matched=linked.every(item=>item.amountCents>0)&&linked.reduce((sum,item)=>sum+item.amountCents,0)===cents(row.amount);
      return {...result,allocations:linked,status:matched?'MATCHED':'DOCUMENT_RECHECK'};
    }
    if(row.purchaseDocumentId||row.reversedAt||row.type!=='SUPPLIER_PAYMENT')return expenseDocumentCheck(row,byId.get(row.purchaseDocumentId),status);
    if(status!=='AVAILABLE'||byPayment.has(row.id)){
      const document=byPayment.get(row.id);
      return expenseDocumentCheck({...row,purchaseDocumentId:document?.id??null},document,status==='AVAILABLE'&&!document?'UNAVAILABLE':status,true);
    }
    return expenseDocumentCheck(row,null,status);
  });
}
export function cashExpenseFindings(checks){
  return checks.filter(row=>!['MATCHED','REVERSED','PAYROLL_RECORDED','SUPPLIER_ADVANCE_RECORDED'].includes(row.status)).map(row=>({
    code:row.status==='NO_DOCUMENT'?'EXPENSE_WITHOUT_DOCUMENT':row.status==='AMOUNT_MISMATCH'?'EXPENSE_DOCUMENT_MISMATCH':row.status==='PARTIALLY_PAID'?'EXPENSE_DOCUMENT_PARTIAL':'EXPENSE_DOCUMENT_UNVERIFIED',
    documentNumber:row.documentNumber,...(row.status==='DOCUMENT_AWAITING_APPROVAL'?{awaitingDocumentApproval:true}:{}),severity:row.status==='PARTIALLY_PAID'?'LOW':'MEDIUM',transactionId:row.id,amount:row.amount,documentStatus:row.status,documentTotal:row.documentTotal,documentPaymentTotal:row.documentPaymentTotal,cashPaymentTotal:row.cashPaymentTotal,externalPaymentTotal:row.externalPaymentTotal,paymentCount:row.paymentCount,difference:row.difference,remainingDocumentAmount:row.remainingDocumentAmount,paymentSource:row.paymentSource,actorName:row.actorName,at:row.occurredAt
  }));
}
