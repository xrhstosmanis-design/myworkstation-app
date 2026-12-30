import {invoiceNumberParts,sameInvoiceNumber,ensureInvoiceCommonDraftSchema,lockInvoiceStore} from "./invoice-common-draft.js";
import crypto from "node:crypto";
import {assertReusableInvoicePayment,invoiceToken} from "./invoice-payment-reuse.js";
const fail=message=>Object.assign(new Error(message),{status:409,code:"MYDATA_POS_IDENTITY_CONFLICT"});
const normalized=invoiceToken;
const day=value=>value?new Date(value).toISOString().slice(0,10):"";
// A draft created from the stored AADE XML (no provider original) has no
// assistant job until the first POS receipt adds one. Only that exact,
// self-linked draft may lack a job; every other identity check still applies.
export const isStoredXmlPurchase=row=>Boolean(row?.documentId)&&row.rawPayload?.mydataViewerProvider==="AADE_STORED_XML"&&row.rawPayload?.mydataDraftDocumentId===row.documentId&&!row.attachmentId;

// This is a narrow exception to duplicate rejection, never a general duplicate bypass.
export async function findMyDataPurchase(db,{companyId,storeId,supplierId,supplierTaxId,documentNumber,documentDate,totalGross,documentType="INVOICE"}){
  if(documentType!=="INVOICE"||!/^\d{4}-\d{2}-\d{2}$/.test(String(documentDate||""))||!Number.isFinite(Number(totalGross))||!(Number(totalGross)>0))return null;
  const numberPart=invoiceNumberParts(documentNumber).number;
  const candidates=await db.$queryRaw`SELECT m."id" AS "inboundId",m."inboxId",m."mark",m."series",m."documentNumber",m."issueDate",m."totalGross" AS "inboundTotal",m."rawPayload",i."attachmentId",
    d."id" AS "documentId",d."storeId" AS "documentStoreId",d."supplierId",d."documentType",d."documentNumber" AS "purchaseNumber",d."documentDate",d."totalGross",d."status",d."paymentTransactionId",d."settlementMode",d."purchaseOrderId",
    o."id" AS "orderId",o."status" AS "orderStatus",j."id" AS "jobId",j."resultJson"
    FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    LEFT JOIN LATERAL (SELECT aj.* FROM "AiReaderJob" aj WHERE (aj."attachmentId"=i."attachmentId" OR (i."attachmentId" IS NULL AND m."rawPayload"->>'mydataViewerProvider'='AADE_STORED_XML' AND aj."purchaseDocumentId"=m."rawPayload"->>'mydataDraftDocumentId')) AND aj."companyId"=m."companyId" AND aj."storeId"=m."storeId" AND aj."purchaseDocumentId" IS NOT NULL ORDER BY aj."createdAt",aj."id" LIMIT 1) j ON true
    LEFT JOIN "PurchaseDocument" d ON d."id"=COALESCE(m."rawPayload"->>'mydataDraftDocumentId',j."purchaseDocumentId") AND d."companyId"=m."companyId"
    LEFT JOIN "PurchaseOrder" o ON o."id"=d."purchaseOrderId" AND o."sourceDocumentId"=d."id" AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."issuerVat"=${supplierTaxId}
      AND (regexp_replace(UPPER(m."documentNumber"),'[^A-ZΑ-Ω0-9]','','g')=${normalized(documentNumber)} OR regexp_replace(UPPER(CONCAT_WS(' ',NULLIF(m."series",''),m."documentNumber")),'[^A-ZΑ-Ω0-9]','','g')=${normalized(documentNumber)} OR COALESCE(NULLIF(LTRIM(m."documentNumber",'0'),''),'0')=${numberPart})
      ORDER BY m."fetchedAt" DESC`;
  const rows=candidates.filter(row=>sameInvoiceNumber(documentNumber,row.series,row.documentNumber));
  if(!rows.length){
    if(candidates.length)throw fail("Η σειρά του τιμολογίου δεν συμφωνεί με το myDATA. Απαιτείται έλεγχος πρωτοτύπου.");
    return null;
  }
  if(rows.length!==1)throw fail("Περισσότερες από μία εγγραφές myDATA ταιριάζουν. Απαιτείται έλεγχος στο BackOffice.");
  const row=rows[0];
  if(!row.documentId){if(row.rawPayload?.mydataDraftDocumentId||row.rawPayload?.mydataDraftOrderId)throw fail("Η συνδεδεμένη αγορά myDATA έχει διαγραφεί. Δεν δημιουργείται δεύτερη.");return null}
  // A myDATA XML draft can arrive without a linked supplier; the issuer VAT
  // above already equals this supplier's VAT, so only a different supplier fails.
  if(row.documentStoreId!==storeId||(row.supplierId!=null&&row.supplierId!==supplierId)||row.documentType!=="INVOICE"||!sameInvoiceNumber(row.purchaseNumber,row.series,row.documentNumber)||day(row.issueDate)!==documentDate||day(row.documentDate)!==documentDate||!Number.isFinite(Number(row.inboundTotal))||!Number.isFinite(Number(row.totalGross))||Math.abs(Number(row.inboundTotal)-Number(totalGross))>.050001||Math.abs(Number(row.totalGross)-Number(totalGross))>.050001||!row.orderId||(!row.jobId&&!isStoredXmlPurchase(row))||!["DRAFT","APPROVED"].includes(row.status)||!["NEW","FINAL","INVOICED"].includes(row.orderStatus))throw fail("Τα στοιχεία της υπάρχουσας αγοράς myDATA δεν συμφωνούν. Ελέγξτε την αγορά πριν από την πληρωμή.");
  const allocations=await db.$queryRaw`SELECT a."id" FROM "SupplierPaymentAllocation" a JOIN "SupplierPaymentSettlement" s ON s."id"=a."settlementId" AND s."companyId"=a."companyId" JOIN "StoreTransaction" t ON t."id"=s."transactionId" AND t."companyId"=s."companyId" WHERE a."companyId"=${companyId} AND a."purchaseDocumentId"=${row.documentId} AND s."status"<>'CANCELLED' AND t."reversedAt" IS NULL LIMIT 1`;
  if(allocations.length)throw fail("Υπάρχει ήδη κατανεμημένη πληρωμή για αυτή την αγορά. Χρησιμοποιήστε την υπάρχουσα πληρωμή ανοιχτών τιμολογίων.");
  return row;
}

export async function hasMyDataPurchaseLines(db, match) {
  const [row] = await db.$queryRaw`SELECT EXISTS (SELECT 1 FROM "PurchaseOrderLine" WHERE "orderId"=${match.orderId}) AS "hasLines"`;
  return row?.hasLines === true;
}

// Payment is made by the existing POS payment route. This helper only links its receipt.
export async function attachMyDataPosReceipt(prisma,identity,pages,payment,user){
  await ensureInvoiceCommonDraftSchema(prisma);
  return prisma.$transaction(async tx=>{
    await lockInvoiceStore(tx,identity.companyId,identity.storeId);
    const match=await findMyDataPurchase(tx,identity);if(!match)throw fail("Η αγορά myDATA άλλαξε πριν από τη σύνδεση. Η υπάρχουσα πληρωμή διατηρείται για έλεγχο.");
    const orders=await tx.$queryRaw`SELECT "status" FROM "PurchaseOrder" WHERE "id"=${match.orderId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} FOR UPDATE`;
    const documents=await tx.$queryRaw`SELECT "status","paymentTransactionId","settlementMode","totalGross" FROM "PurchaseDocument" WHERE "id"=${match.documentId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} FOR UPDATE`;
    if (!pages.length && (!payment || !await hasMyDataPurchaseLines(tx, match))) {
      throw fail("Ανέβασε φωτογραφία ή PDF του τιμολογίου για να συνεχίσεις.");
    }
    if(!orders[0]||!documents[0]||!["DRAFT","APPROVED"].includes(documents[0].status)||!["NEW","FINAL","INVOICED"].includes(orders[0].status)||Math.abs(Number(documents[0].totalGross)-Number(identity.totalGross))>.050001)throw fail("Η αγορά άλλαξε. Απαιτείται ανανέωση χωρίς νέα πληρωμή.");
    if(payment){
      const rows=await tx.$queryRaw`SELECT t.*,s."taxId" AS "supplierTaxId" FROM "StoreTransaction" t JOIN "Supplier" s ON s."id"=t."supplierId" AND s."companyId"=t."companyId" WHERE t."id"=${payment.id} AND t."companyId"=${identity.companyId} AND t."storeId"=${identity.storeId} FOR UPDATE OF t`;
      assertReusableInvoicePayment(rows[0],{...identity,documentNumber:match.purchaseNumber});
    }
    if(documents[0].paymentTransactionId&&documents[0].paymentTransactionId!==payment?.id)throw fail("Η αγορά έχει διαφορετική πληρωμή. Δεν αντικαθίσταται.");
    if(documents[0].settlementMode==="PAID"&&!payment)throw fail("Η αγορά είναι ήδη πληρωμένη. Δεν μετατρέπεται σε πίστωση.");
    let jobId=match.jobId,receipt;
    if(jobId){
      const jobs=await tx.$queryRaw`SELECT "resultJson" FROM "AiReaderJob" WHERE "id"=${jobId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} AND "purchaseDocumentId"=${match.documentId} FOR UPDATE`;
      if(!jobs[0])throw fail("Δεν βρέθηκε η συνδεδεμένη εργασία ελέγχου.");
      receipt=jobs[0].resultJson?.mydataPosReceipt||{};
    }else{
      // Stored-XML draft without a job: the receipt lives on the locked myDATA row.
      const inbound=await tx.$queryRaw`SELECT "rawPayload" FROM "MyDataInboundDocument" WHERE "id"=${match.inboundId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} FOR UPDATE`;
      if(!inbound[0]||!isStoredXmlPurchase({...match,rawPayload:inbound[0].rawPayload}))throw fail("Δεν βρέθηκε η συνδεδεμένη εργασία ελέγχου.");
      receipt=inbound[0].rawPayload?.mydataPosReceipt||{};
    }
    const ids=[...(receipt.attachmentIds||[])];
    if(receipt.receivedAt){
      if((receipt.paymentTransactionId||null)!==(payment?.id||null))throw fail("Το τιμολόγιο έχει ήδη παραληφθεί. Δεν συνδέεται δεύτερη πληρωμή.");
      for(const page of pages){
        const found=await tx.$queryRaw`SELECT "id" FROM "DocumentAttachment" WHERE "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} AND "checksum"=${page.checksum} LIMIT 1`;
        if(!found[0]||!ids.includes(found[0].id))throw fail("Το τιμολόγιο έχει ήδη παραληφθεί από POS. Δεν προστίθεται δεύτερη υποβολή.");
      }
      return {jobId,purchaseDocumentId:match.documentId,purchaseOrderId:match.orderId,myDataInboundId:match.inboundId,myDataInboxId:match.inboxId,myDataMatched:true,receiptLinked:true,reused:true,stockUpdated:false,awaitingApproval:match.status==="DRAFT"};
    }
    for(const page of pages){
      const found=await tx.$queryRaw`SELECT "id" FROM "DocumentAttachment" WHERE "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} AND "checksum"=${page.checksum} LIMIT 1`;
      const attachmentId=found[0]?.id||crypto.randomUUID();
      if(!found[0])await tx.$executeRaw`INSERT INTO "DocumentAttachment" ("id","companyId","storeId","documentType","filename","mimeType","storageKey","checksum","contentData") VALUES (${attachmentId},${identity.companyId},${identity.storeId},'AI_READER_SOURCE',${page.filename},${page.mimeType},${"DATABASE:"+page.checksum},${page.checksum},${page.dataUrl})`;
      if(!ids.includes(attachmentId))ids.push(attachmentId);
    }
    if(ids.length>5)throw fail("Έχουν ήδη συνδεθεί πέντε σελίδες. Ελέγξτε τις υπάρχουσες φωτογραφίες.");
    const metadata={attachmentIds:ids,paymentTransactionId:payment?.id||null,receivedAt:receipt.receivedAt||new Date().toISOString(),operatorId:user.id,requiresHumanReceiptReview:true};
    if(!jobId&&ids.length){
      // The POS photo becomes the review job of the same XML draft, so the
      // BackOffice shows it and a repeat submission finds this one job.
      jobId=crypto.randomUUID();
      await tx.$executeRaw`INSERT INTO "AiReaderJob" ("id","companyId","storeId","attachmentId","stage","status","localConfidence","resultJson","requestedByUserId","purchaseDocumentId") VALUES (${jobId},${identity.companyId},${identity.storeId},${ids[0]},'MYDATA_DRAFT_READY','AWAITING_APPROVAL',0,${JSON.stringify({source:"MYDATA_STORED_XML_POS_RECEIPT",myDataMark:match.mark,requiresHumanReview:true,mydataDraftOrderId:match.orderId})}::jsonb,${user?.tokenType==="STORE_OPERATOR"?null:user.id},${match.documentId})`;
    }
    if(jobId)await tx.$executeRaw`UPDATE "AiReaderJob" SET "resultJson"=COALESCE("resultJson",'{}'::jsonb)||${JSON.stringify({mydataPosReceipt:metadata})}::jsonb,"updatedAt"=NOW() WHERE "id"=${jobId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
    if(match.supplierId==null&&identity.supplierId){
      // Link the supplier proven by the myDATA issuer VAT to the unlinked draft.
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "supplierId"=${identity.supplierId},"updatedAt"=NOW() WHERE "id"=${match.documentId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} AND "supplierId" IS NULL`;
      await tx.$executeRaw`UPDATE "PurchaseOrder" SET "supplierId"=${identity.supplierId},"updatedAt"=NOW() WHERE "id"=${match.orderId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId} AND "supplierId" IS NULL`;
    }
    await tx.$executeRaw`UPDATE "PurchaseDocument" SET "settlementMode"=${payment?"PAID":"CREDIT"},"paymentTransactionId"=COALESCE("paymentTransactionId",${payment?.id||null}),"updatedAt"=NOW() WHERE "id"=${match.documentId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
    await tx.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||${JSON.stringify({mydataPosReceipt:metadata})}::jsonb WHERE "id"=${match.inboundId} AND "companyId"=${identity.companyId} AND "storeId"=${identity.storeId}`;
    return {jobId,purchaseDocumentId:match.documentId,purchaseOrderId:match.orderId,myDataInboundId:match.inboundId,myDataInboxId:match.inboxId,myDataMatched:true,receiptLinked:true,stockUpdated:false,awaitingApproval:match.status==="DRAFT"};
  });
}
