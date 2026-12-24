// 23/12/2026 — Παραλήπτες των αυτοματισμών Claude (Φύλακας κέρδους, Έτοιμα τιμολόγια, Φθηνότερος προμηθευτής,
// Παραγγελία εβδομάδας, Ασφάλεια ταμείου): Ιδιοκτήτης(ες) της εταιρείας και υπεύθυνοι (MANAGER) του καταστήματος,
// ΚΑΙ οι ΕΠΙΒΕΒΑΙΩΜΕΝΟΙ παραλήπτες αναφορών του ίδιου καταστήματος ("AutomaticReportRecipient", verified, όχι revoked).
// Μέτρηση 23/12: Διαδόχου/Αχαρνών/ΔΡΑΚΟΥ/ΠΑΝΟΡΜΟΥ δεν έχουν χρήστη-ιδιοκτήτη με email· χωρίς τη δεύτερη πηγή δεν θα
// έφτανε τίποτα. Ποτέ παραλήπτης άλλου καταστήματος/εταιρείας.
export async function automationRecipients(db, {companyId, storeId}) {
  const rows = await db.$queryRaw`
    SELECT DISTINCT lower(trim(x.email)) AS email FROM (
      SELECT u."email" FROM "User" u
      WHERE u."companyId"=${companyId} AND NOT u."mustChangePassword" AND trim(u."email")<>'' AND (
        u."role"::text='OWNER' OR EXISTS (SELECT 1 FROM "BackofficeStaffAccount" a JOIN "BackofficeStaffGrant" g ON g."userId"=a."userId" AND g."companyId"=a."companyId"
          WHERE a."userId"=u."id" AND a."companyId"=u."companyId" AND a."active" AND g."storeId"=${storeId} AND g."active" AND g."profile"='MANAGER'))
      UNION ALL
      SELECT r."email" FROM "AutomaticReportRecipient" r
      WHERE r."companyId"=${companyId} AND r."storeId"=${storeId} AND r."verifiedAt" IS NOT NULL AND r."revokedAt" IS NULL AND trim(r."email")<>''
    ) x ORDER BY 1 LIMIT 50`;
  return rows.map(r => r.email);
}
