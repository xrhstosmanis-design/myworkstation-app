// 26/12/2026: παραστατικά myDATA χωρίς πρόχειρο που έχουν ήδη περαστεί αλλιώς (π.χ. φωτογραφία στο ταμείο).
// Ο αριθμός του ταμείου σπάνια είναι ίδιος με του myDATA («727» αντί «Χ1 727»), γι' αυτό συγκρίνονται τα ψηφία
// του αριθμού, το ΑΦΜ, το ποσό και η ημερομηνία. Μόνο ανάγνωση.
// Ίδιο ποσό και κοντινή ημερομηνία δεν αρκεί όταν η αγορά είναι ήδη το πρόχειρο ΑΛΛΟΥ παραστατικού myDATA: δύο ίσα
// τιμολόγια του ίδιου προμηθευτή (π.χ. καπνικά) είναι δύο διαφορετικές αγορές (Πανόρμου, 30/12/2026).
// Το ίδιο και για τον αριθμό: το «143254530 20269» δεν είναι το «144140993 20269» όταν έχει δικό του ΜΑΡΚ. Ίδιος πλήρης
// αριθμός με άλλο ΜΑΡΚ μένει για έλεγχο, γιατί είναι συνήθως διόρθωση του ίδιου τιμολογίου (31/12/2026).
// Ακυρωμένη αγορά δεν μετρά: το παραστατικό πρέπει να μπορεί να ξαναπεραστεί σωστά (ΜΑΝΤΖΙΛΑΣ 1242 και 238, Διαδόχου).
export async function findEnteredPurchases(db, {companyId, storeId, inboxIds}) {
  if (!inboxIds?.length) return new Map();
  const rows = await db.$queryRaw`
    WITH m AS (
      SELECT "inboxId","mark","issuerVat","issueDate","totalGross",
        upper(regexp_replace(CONCAT("series","documentNumber"),'[[:space:]]','','g')) AS "full",
        (COALESCE("invoiceType",'') LIKE '5.%') AS "credit",
        ltrim(regexp_replace(COALESCE("documentNumber",''),'[^0-9]','','g'),'0') AS "digits"
      FROM "MyDataInboundDocument"
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=ANY(${inboxIds})
    ), p AS (
      SELECT o."id",o."status",o."invoiceNumber",o."createdAt",
        regexp_replace(COALESCE(s."taxId",''),'[^0-9]','','g') AS "vat",
        ltrim(regexp_replace(COALESCE(o."invoiceNumber",''),'[^0-9]','','g'),'0') AS "digits",
        COALESCE(d."documentDate",o."createdAt") AS "date",
        CASE WHEN d."id" IS NULL THEN NULL ELSE d."documentType"='CREDIT_NOTE' END AS "credit",
        COALESCE((SELECT SUM(l."grossAmount") FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id"),d."totalGross") AS "gross"
      FROM "PurchaseOrder" o
      LEFT JOIN "Supplier" s ON s."id"=o."supplierId"
      LEFT JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId" AND d."storeId"=o."storeId"
      WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"<>'CANCELLED'
        AND o."createdAt">=(SELECT MIN("issueDate") FROM m)-INTERVAL '10 days'
    )
    SELECT DISTINCT ON (m."inboxId") m."inboxId",p."id" AS "orderId",p."status",p."invoiceNumber",p."gross"
    FROM m JOIN p ON (p."credit" IS NULL OR p."credit"=m."credit") AND (
      (length(m."digits")>=3 AND right(p."digits",length(m."digits"))=m."digits"
        AND (p."vat"=m."issuerVat" OR ABS(p."gross"-m."totalGross")<=0.05)
        AND p."date" BETWEEN m."issueDate"-INTERVAL '45 days' AND m."issueDate"+INTERVAL '120 days'
        AND NOT EXISTS (SELECT 1 FROM "MyDataInboundDocument" x WHERE x."companyId"=${companyId} AND x."storeId"=${storeId}
          AND x."inboxId"<>m."inboxId" AND x."mark"<>m."mark" AND x."rawPayload"->>'mydataDraftOrderId'=p."id"
          AND upper(regexp_replace(CONCAT(x."series",x."documentNumber"),'[[:space:]]','','g'))<>m."full"))
      OR (p."vat"=m."issuerVat" AND m."totalGross">0 AND ABS(p."gross"-m."totalGross")<=0.05
        AND p."date" BETWEEN m."issueDate"-INTERVAL '5 days' AND m."issueDate"+INTERVAL '10 days'
        AND NOT EXISTS (SELECT 1 FROM "MyDataInboundDocument" x WHERE x."companyId"=${companyId} AND x."storeId"=${storeId}
          AND x."inboxId"<>m."inboxId" AND x."rawPayload"->>'mydataDraftOrderId'=p."id")))
    ORDER BY m."inboxId",(p."status" IN ('INVOICED','FINAL')) DESC,p."createdAt" DESC`;
  return new Map(rows.map(r => [r.inboxId, {orderId: r.orderId, status: r.status, invoiceNumber: r.invoiceNumber || null,
    gross: r.gross == null ? null : Math.round(Number(r.gross) * 100) / 100}]));
}
