import {z} from "zod";

const civilDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
});
const branch = z.number().int().min(0).max(2147483647);
const address = z.object({
  street: z.string().trim().min(1).max(150),
  number: z.string().trim().min(1).max(20),
  postalCode: z.string().regex(/^\d{5}$/),
  city: z.string().trim().min(1).max(150)
}).strict();
const previewInput = z.object({
  storeId: z.string().min(1).max(100),
  supplierReturn: z.literal(true),
  series: z.string().trim().min(1).max(50),
  aa: z.string().regex(/^\d{1,50}$/),
  issuerBranch: branch,
  recipientBranch: branch,
  issueDate: civilDate,
  dispatchDate: civilDate,
  dispatchTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/),
  vehicleNumber: z.string().trim().min(1).max(150),
  loadingAddress: address,
  deliveryAddress: address
}).strict().refine(value => value.dispatchDate >= value.issueDate);
const supportedUnits = new Set(["PIECE", "KG", "LITER"]);
const vatNumber = value => String(value ?? "").replace(/\s/g, "");
const requestError = (status, message) => Object.assign(new Error(message), {status});

export async function previewMyDataDispatchDraft(db, {companyId, noteId, body}) {
  const input = previewInput.safeParse(body);
  if (!input.success) {
    throw requestError(400, "Έλεγξε σειρά, ΑΑ, εγκαταστάσεις, ημερομηνίες και διευθύνσεις. Η προεπισκόπηση αφορά επιστροφή σε προμηθευτή.");
  }
  const {storeId, supplierReturn, issuerBranch, recipientBranch, ...fields} = input.data;
  const [note] = await db.$queryRaw`
    SELECT d."id",d."status",d."fiscalStatus",d."direction",d."recipientTaxId",
      c."taxId" AS "issuerTaxId",sp."taxId" AS "supplierTaxId",
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'itemCode',p."sku",'description',l."description",
          'quantity',l."quantity"::text,'unit',l."unit"
        ) ORDER BY l."createdAt",l."id")
        FROM "DispatchNoteLine" l
        LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=d."companyId"
        WHERE l."dispatchNoteId"=d."id"
      ), '[]'::jsonb) AS "lines"
    FROM "DispatchNote" d
    JOIN "Store" s ON s."id"=d."storeId" AND s."companyId"=d."companyId" AND s."active"=true
    JOIN "Company" c ON c."id"=d."companyId" AND c."active"=true
    LEFT JOIN "Supplier" sp ON sp."id"=d."supplierId" AND sp."companyId"=d."companyId" AND sp."active"=true
    WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."id"=${noteId}
    LIMIT 1`;
  if (!note) throw requestError(404, "Δεν βρέθηκε το δελτίο στο κατάστημα.");
  if (note.status !== "DRAFT" || note.fiscalStatus !== "NOT_SUBMITTED" || note.direction !== "OUTBOUND") {
    throw requestError(409, "Η προεπισκόπηση αφορά μόνο εξερχόμενο πρόχειρο χωρίς διαβίβαση.");
  }

  const issuerVat = vatNumber(note.issuerTaxId);
  const recipientVat = vatNumber(note.recipientTaxId);
  if (!/^\d{9}$/.test(issuerVat) || !/^\d{9}$/.test(recipientVat)
    || recipientVat !== vatNumber(note.supplierTaxId) || issuerVat === recipientVat) {
    throw requestError(409, "Χρειάζονται διαφορετικά ελληνικά ΑΦΜ εκδότη και λήπτη. Το ΑΦΜ του λήπτη πρέπει να συμφωνεί με τον ενεργό προμηθευτή του πρόχειρου.");
  }

  if (!note.lines.length || note.lines.length > 500 || note.lines.some(line =>
    !line.itemCode?.trim() || line.itemCode.length > 50
    || !line.description?.trim() || line.description.length > 300
    || !supportedUnits.has(line.unit) || !/^\d+(?:\.\d+)?$/.test(line.quantity)
    || Number(line.quantity) <= 0 || (line.unit === "PIECE" && !Number.isInteger(Number(line.quantity)))
  )) {
    throw requestError(409, "Έλεγξε ότι κάθε γραμμή έχει κωδικό είδους, περιγραφή και θετική ποσότητα σε τεμάχια, κιλά ή λίτρα.");
  }

  return {
    noteId: note.id,
    status: "DRAFT_PREVIEW",
    fiscalStatus: "NOT_SUBMITTED",
    invoiceType: "9.3",
    movePurpose: 5,
    prepared: {
      ...fields,
      issuer: {vatNumber: issuerVat, branch: issuerBranch},
      counterpart: {vatNumber: recipientVat, branch: recipientBranch},
      lines: note.lines
    }
  };
}
