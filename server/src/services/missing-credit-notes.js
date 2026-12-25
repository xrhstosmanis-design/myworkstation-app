// 26/12/2026 (ΜΑΝΤΖΙΛΑΣ, Διαδόχου): πιστωτικά που έκοψε ο προμηθευτής στο myDATA αλλά στο πρόγραμμα λείπουν ή έχουν
// ακυρωθεί. Μόνο ανάγνωση· δεν δημιουργεί και δεν αλλάζει παραστατικά. Όσα είναι πρόχειρα, εγκεκριμένα ή
// αρχειοθετημένα θεωρούνται γνωστά. Μετρά μόνο από την ημέρα που το κατάστημα άρχισε να καταχωρεί αγορές.
import {invoiceNumberParts} from '../lib/invoice-common-draft.js';

const DAY = 86_400_000, SYNC_GRACE_DAYS = 2, SAME_DAYS = 3;
const vatOf = v => String(v || '').replace(/\D/g, '');
const near = (a, b) => Math.abs(Math.abs(Number(a)) - Math.abs(Number(b))) <= 0.050001;
const time = v => new Date(v).getTime();

export function creditNoteGaps(inbound, documents) {
  const docs = documents.map(d => ({...d, number: invoiceNumberParts(d.documentNumber).number, vat: vatOf(d.supplierTaxId)}));
  // Σταθερές επιστροφές έχουν ίδιο ποσό κάθε 2-3 ημέρες: έγγραφο με αριθμό άλλου πιστωτικού του myDATA ανήκει σε εκείνο.
  const known = new Set(inbound.map(m => `${vatOf(m.issuerVat)}|${invoiceNumberParts(m.documentNumber).number}`));
  const out = [];
  for (const m of inbound) {
    const number = invoiceNumberParts(m.documentNumber).number, vat = vatOf(m.issuerVat);
    const found = docs.filter(d => {
      const sameVat = Boolean(vat) && d.vat === vat, sameAmount = near(d.totalGross, m.totalGross);
      return number && d.number === number && (sameVat || sameAmount)
        || sameVat && sameAmount && !known.has(`${d.vat}|${d.number}`) && Math.abs(time(d.documentDate) - time(m.issueDate)) <= SAME_DAYS * DAY;
    });
    if (found.some(d => d.status !== 'CANCELLED')) continue;
    out.push({code: found.length ? 'CANCELLED' : 'MISSING', invoiceNumber: [m.series, m.documentNumber].filter(x => x && x !== '0').join(' ') || null,
      supplierName: m.supplierName || null, issuerVat: vat || null, issueDate: m.issueDate, gross: Math.round(Math.abs(Number(m.totalGross) || 0) * 100) / 100, mark: m.mark || null});
  }
  return out;
}

export async function readMissingCreditNotes(db, {companyId, storeId, days = 90, now = new Date()}) {
  const since = new Date(now.getTime() - days * DAY), until = new Date(now.getTime() - SYNC_GRACE_DAYS * DAY);
  const inbound = await db.$queryRaw`
    SELECT m."mark",m."series",m."documentNumber",m."issuerVat",m."issueDate",m."totalGross",
      (SELECT MIN(su."name") FROM "Supplier" su WHERE su."companyId"=m."companyId" AND su."taxId"=m."issuerVat") AS "supplierName"
    FROM "MyDataInboundDocument" m
    LEFT JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."invoiceType" LIKE '5.%' AND m."totalGross"<>0
      AND m."issueDate">=${since} AND m."issueDate"<${until} AND i."status" IS DISTINCT FROM 'ARCHIVED'
      AND m."issueDate">=(SELECT MIN(first."createdAt")::date FROM "PurchaseDocument" first WHERE first."companyId"=${companyId}
        AND first."storeId"=${storeId} AND first."status"='APPROVED' AND first."sourceType"='PURCHASE_ORDER')
    ORDER BY m."issueDate",m."documentNumber" LIMIT 500`;
  if (!inbound.length) return [];
  const documents = await db.$queryRaw`
    SELECT d."documentNumber",d."documentDate",d."totalGross",d."status",su."taxId" AS "supplierTaxId"
    FROM "PurchaseDocument" d LEFT JOIN "Supplier" su ON su."id"=d."supplierId" AND su."companyId"=d."companyId"
    WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."documentType"='CREDIT_NOTE'
      AND d."documentDate">=${new Date(since.getTime() - 30 * DAY)} LIMIT 3000`;
  return creditNoteGaps(inbound, documents);
}
