// 30/12/2026: κενό πρόχειρο myDATA χωρίς πρωτότυπο (π.χ. παλιά παραστατικά από «πρόχειρα από τα στοιχεία myDATA»):
// κατεβάζει το πρωτότυπο του παρόχου για ΑΥΤΟ το πρόχειρο, χωρίς AI job και χωρίς νέα αγορά. Έως 3 προσπάθειες, όπως η «Λήψη από myDATA».
const LINK = /<(?:\w+:)?downloadingInvoiceUrl[^>]*>\s*https:\/\//i;
const STAGES = ["transport", "http", "content_type", "identity", "redirect", "viewer"];
export const originalCanBeDownloaded = ({hasOriginalPdf, attempts, xml} = {}) => !hasOriginalPdf && (Number(attempts) || 0) < 3 && LINK.test(String(xml || ""));

export async function downloadDraftOriginal(prisma, {companyId, storeId, orderId, actorId}, acquire) {
  const rows = await prisma.$queryRaw`
    SELECT m."inboxId",m."rawPayload"->>'xml' AS "xml",m."rawPayload"->>'originalAttempts' AS "attempts",(i."attachmentId" IS NOT NULL) AS "hasOriginalPdf"
    FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId} AND o."status"='NEW'
      AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
    LIMIT 2`;
  if (rows.length !== 1 || !originalCanBeDownloaded(rows[0])) return {downloaded: false};
  const {inboxId} = rows[0];
  try {
    const result = await acquire(prisma, companyId, storeId, inboxId, actorId, false);
    return {downloaded: Boolean(result?.downloaded)};
  } catch (cause) {
    const stage = STAGES.includes(cause?.originalStage) ? cause.originalStage : cause?.status === 504 ? "timeout" : "other";
    await prisma.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('originalAttempts',COALESCE(("rawPayload"->>'originalAttempts')::int,0)+1,
        'originalError','Το πρωτότυπο δεν κατέβηκε. Ελέγξτε τη διαθεσιμότητα και τον πάροχο.'::text,'originalFailureStage',${stage}::text)
      WHERE "inboxId"=${inboxId} AND "companyId"=${companyId} AND "storeId"=${storeId}`;
    return {downloaded: false, stage};
  }
}
