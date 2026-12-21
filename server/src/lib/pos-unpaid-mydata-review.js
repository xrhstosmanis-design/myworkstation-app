import {invoiceNumberParts,previewInvoiceReconciliation,sameInvoiceNumber} from './invoice-common-draft.js';
import {findMyDataPurchase} from './mydata-pos-receipt.js';
import {findInvoicePayment} from './invoice-payment-reuse.js';
import {findUnlinkedMyDataOriginal} from './pos-unlinked-mydata.js';

// A proposal is not invoice identity or permission to pay. The POS must ask the
// operator to compare the original and then repeat the normal exact precheck.
export async function unpaidMyDataHeaderReview(db,identity){
 if(identity.documentType!=='INVOICE'||!identity.supplierTaxId)return null;
 const date=new Date(identity.documentDate);
 if(!identity.documentDate||!Number.isFinite(date.getTime()))return null;
 const submittedDay=date.toISOString().slice(0,10);
 const parts=invoiceNumberParts(identity.documentNumber);
 const rows=await db.$queryRaw`SELECT "inboxId","series","documentNumber","issueDate","totalGross","mark"
  FROM "MyDataInboundDocument" WHERE "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}
   AND "issuerVat"=${identity.supplierTaxId} AND "invoiceType" NOT LIKE '5.%'
   AND "issueDate" IS NOT NULL AND "totalGross">0
   AND (("issueDate" AT TIME ZONE 'UTC')::date=${submittedDay}::date
    OR (${parts.number}<>'' AND COALESCE(NULLIF(LTRIM("documentNumber",'0'),''),'0')=${parts.number}
     AND (${parts.series}='' OR REGEXP_REPLACE(TRANSLATE(UPPER(COALESCE("series",'')),'ABEHIKMNOPTXYZ','ΑΒΕΗΙΚΜΝΟΡΤΧΥΖ'),'[^A-ZΑ-Ω0-9]','','g')=${parts.series})))
   AND ABS("totalGross"-${Number(identity.totalGross)})<=0.050001 LIMIT 2`;
 if(rows.length!==1)return null;
 const row=rows[0];
 const canonicalDocumentDate=new Date(row.issueDate).toISOString().slice(0,10);
 const sameNumber=sameInvoiceNumber(identity.documentNumber,row.series,row.documentNumber);
 if((canonicalDocumentDate===submittedDay)===sameNumber)return null;
 const canonicalDocumentNumber=[row.series,row.documentNumber].filter(Boolean).join(' ');
 const canonical={...identity,documentNumber:canonicalDocumentNumber,documentDate:canonicalDocumentDate};
 const match=await findMyDataPurchase(db,canonical);
 if(!match){
  const payments=await Promise.all([identity.documentNumber,canonicalDocumentNumber].map(documentNumber=>findInvoicePayment(db,{...identity,documentNumber})));
  if(payments.some(Boolean))throw Object.assign(new Error('Υπάρχει ήδη ενεργή πληρωμή. Δεν έγινε νέα πληρωμή.'),{status:409,code:'INVOICE_ALREADY_PAID'});
  const original=await findUnlinkedMyDataOriginal(db,canonical);
  if(!original)return null;
  return {myDataHeaderReviewRequired:true,myDataUnlinked:true,canonicalDocumentNumber:original.canonicalDocumentNumber,canonicalDocumentDate,
   myDataTotalGross:Number(row.totalGross),myDataMark:row.mark,message:'Επιβεβαίωσε τον αριθμό από το πρωτότυπο. Οι φωτογραφίες θα δημιουργήσουν ένα κοινό πρόχειρο POS/myDATA.'};
 }
 if(!match||match.status!=='DRAFT'||match.orderStatus!=='NEW')return null;
 const payments=await Promise.all([identity.documentNumber,match.purchaseNumber].map(documentNumber=>findInvoicePayment(db,{...identity,documentNumber})));
 if(match.paymentTransactionId||match.settlementMode==='PAID'||payments.some(Boolean))throw Object.assign(new Error('Υπάρχει ήδη ενεργή πληρωμή για το παραστατικό. Δεν έγινε νέα πληρωμή. Χρησιμοποίησε την υπάρχουσα αγορά ή τις πληρωμές ανοιχτών τιμολογίων.'),{status:409,code:'INVOICE_ALREADY_PAID'});
 if(match.resultJson?.mydataPosReceipt?.receivedAt||match.rawPayload?.mydataPosReceipt?.receivedAt)return null;
 const preview=await previewInvoiceReconciliation(db,{companyId:identity.companyId,storeId:identity.storeId,inboxId:row.inboxId});
 if(preview.orders.length!==1||!preview.orders[0].isMyData||!preview.orders[0].exact)return null;
 return {myDataHeaderReviewRequired:true,canonicalDocumentNumber:match.purchaseNumber,canonicalDocumentDate,
  myDataTotalGross:Number(row.totalGross),myDataMark:row.mark,message:'Το myDATA είναι απλήρωτο. Επιβεβαίωσε τον σωστό αριθμό από το πρωτότυπο στο POS πριν από την πρώτη πληρωμή. Θα χρησιμοποιηθεί το ίδιο πρόχειρο.'};
}

// 21/12/2026 (Ριζαρείου, LOVE COMPANY Β 9605): the generic competing-draft
// review matched the draft that myDATA itself created for this invoice
// (stored-XML drafts carry sourceType POS_OCR_DRAFT), so the POS stopped with
// "πιθανό ίδιο τιμολόγιο" and no way forward. When the only competitor is that
// myDATA-linked, unpaid draft for the same supplier VAT and amount, return the
// existing header-review proposal instead. The POS still asks the operator to
// compare the original and then repeats the normal exact precheck with the
// canonical myDATA number/date; nothing is paid or linked here.
export async function linkedMyDataDraftReview(db,identity,competingDraft){
 if(identity.documentType!=='INVOICE'||!identity.supplierTaxId||!competingDraft?.id)return null;
 const gross=Number(identity.totalGross);if(!Number.isFinite(gross)||!(gross>0))return null;
 const rows=await db.$queryRaw`SELECT "series","documentNumber","issueDate","totalGross","mark"
  FROM "MyDataInboundDocument" WHERE "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}
   AND "issuerVat"=${identity.supplierTaxId} AND "invoiceType" NOT LIKE '5.%'
   AND "rawPayload"->>'mydataDraftDocumentId'=${competingDraft.id}
   AND "issueDate" IS NOT NULL AND "totalGross">0 AND ABS("totalGross"-${gross})<=0.050001 LIMIT 2`;
 if(rows.length!==1)return null;
 const row=rows[0];
 const canonicalDocumentDate=new Date(row.issueDate).toISOString().slice(0,10);
 const canonical={...identity,documentNumber:[row.series,row.documentNumber].filter(Boolean).join(' '),documentDate:canonicalDocumentDate};
 const match=await findMyDataPurchase(db,canonical);
 if(!match||match.documentId!==competingDraft.id||match.status!=='DRAFT')return null;
 if(match.resultJson?.mydataPosReceipt?.receivedAt||match.rawPayload?.mydataPosReceipt?.receivedAt)return null;
 const payments=await Promise.all([identity.documentNumber,match.purchaseNumber].map(documentNumber=>findInvoicePayment(db,{...identity,documentNumber})));
 if(match.paymentTransactionId||match.settlementMode==='PAID'||payments.some(Boolean))return null;
 return {myDataHeaderReviewRequired:true,canonicalDocumentNumber:match.purchaseNumber,canonicalDocumentDate,
  myDataTotalGross:Number(row.totalGross),myDataMark:row.mark,
  message:'Το τιμολόγιο υπάρχει ήδη από το myDATA και είναι απλήρωτο. Επιβεβαίωσε από το πρωτότυπο ότι είναι το ίδιο. Θα χρησιμοποιηθεί το ίδιο πρόχειρο.'};
}
