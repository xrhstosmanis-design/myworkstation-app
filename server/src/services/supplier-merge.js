// 21/12/2026 (λίστα ιδιοκτήτη §4β): συγχώνευση διπλού προμηθευτή (source) σε αυτόν που μένει (target), ίδια εταιρεία.
// Όλες οι εγγραφές με "supplierId"=source περνούν στο target σε ΜΙΑ συναλλαγή· ο source γίνεται ανενεργός (όχι διαγραφή).
// Απαγορεύεται: διαφορετικό ΑΦΜ και στους δύο· ίδιος αριθμός παραστατικού και στους δύο (θα γινόταν διπλό)·
// ίδιος κωδικός προμηθευτή σε διαφορετικό είδος. Καταγραφή στο "StoreOperatorAudit" ανά επηρεαζόμενο κατάστημα.
import crypto from "crypto";

// Πίνακες με "supplierId" (21/12/2026). Οι δύο τελευταίοι έχουν μοναδικότητα ανά προμηθευτή και χειρίζονται χωριστά.
export const SUPPLIER_TABLES = ["PurchaseOrder", "PurchaseDocument", "PurchaseOrderPosting", "DocumentInbox", "DispatchNote", "Expense",
  "StoreTransaction", "SupplierPaymentSettlement", "SupplierDeposit", "SupplierBalanceAdjustment", "SupplierAddress", "SupplierBusinessUnit"];
const STORE_TABLES = new Set(["PurchaseOrder", "PurchaseDocument", "DocumentInbox", "DispatchNote", "Expense", "StoreTransaction", "SupplierPaymentSettlement", "SupplierDeposit"]);
const digits = v => String(v || "").replace(/\D/g, "");
const normNumber = v => String(v || "").trim().toLocaleUpperCase("el-GR").replace(/\s+/g, "");

async function exists(db, table) {
  const [r] = await db.$queryRawUnsafe(`SELECT to_regclass('"${table}"') IS NOT NULL AS "ok"`);
  return Boolean(r?.ok);
}

export async function planSupplierMerge(db, {companyId, targetId, sourceId}) {
  if (!targetId || !sourceId || targetId === sourceId) return {ok: false, reason: "SAME_SUPPLIER"};
  const suppliers = await db.$queryRaw`SELECT "id","name","taxId","active" FROM "Supplier" WHERE "companyId"=${companyId} AND "id" IN (${targetId},${sourceId})`;
  const target = suppliers.find(s => s.id === targetId), source = suppliers.find(s => s.id === sourceId);
  if (!target || !source) return {ok: false, reason: "SUPPLIER_NOT_FOUND"};
  if (!target.active) return {ok: false, reason: "TARGET_INACTIVE"};
  const tVat = digits(target.taxId), sVat = digits(source.taxId);
  if (tVat && sVat && tVat !== sVat) return {ok: false, reason: "DIFFERENT_TAX_ID", target, source};
  const counts = {}, stores = new Set();
  for (const table of [...SUPPLIER_TABLES, "SupplierProductMapping", "SupplierProductLink"]) {
    if (!await exists(db, table)) continue;
    const [c] = await db.$queryRawUnsafe(`SELECT COUNT(*)::int AS "n" FROM "${table}" WHERE "companyId"=$1 AND "supplierId"=$2`, companyId, sourceId);
    counts[table] = c.n;
    if (STORE_TABLES.has(table) && c.n) {
      for (const r of await db.$queryRawUnsafe(`SELECT DISTINCT "storeId" FROM "${table}" WHERE "companyId"=$1 AND "supplierId"=$2 AND "storeId" IS NOT NULL`, companyId, sourceId)) stores.add(r.storeId);
    }
  }
  const docs = await db.$queryRaw`SELECT "id","supplierId","documentType","documentNumber" FROM "PurchaseDocument"
    WHERE "companyId"=${companyId} AND "supplierId" IN (${targetId},${sourceId}) AND "documentNumber" IS NOT NULL`;
  const seen = new Map(), duplicateDocuments = [];
  for (const d of docs) {
    const key = `${d.documentType}|${normNumber(d.documentNumber)}`;
    const other = seen.get(key);
    if (other && other.supplierId !== d.supplierId) duplicateDocuments.push({documentType: d.documentType, documentNumber: d.documentNumber});
    else seen.set(key, d);
  }
  const mappings = await db.$queryRaw`SELECT s."supplierItemCode", s."productId" AS "sourceProductId", t."productId" AS "targetProductId"
    FROM "SupplierProductMapping" s JOIN "SupplierProductMapping" t ON t."companyId"=s."companyId" AND t."supplierId"=${targetId} AND t."supplierItemCode"=s."supplierItemCode"
    WHERE s."companyId"=${companyId} AND s."supplierId"=${sourceId}`;
  const mappingConflicts = mappings.filter(m => m.sourceProductId !== m.targetProductId);
  const sameMappings = mappings.length - mappingConflicts.length;
  const balance = async id => {
    const [b] = await db.$queryRaw`SELECT
      COALESCE(SUM(CASE WHEN "documentType"='CREDIT_NOTE' THEN -ABS("totalGross") ELSE "totalGross" END),0)::float AS "documents"
      FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "supplierId"=${id} AND "status"='APPROVED'`;
    return Math.round(Number(b?.documents || 0) * 100) / 100;
  };
  const blocked = duplicateDocuments.length ? "DUPLICATE_DOCUMENTS" : mappingConflicts.length ? "MAPPING_CONFLICTS" : null;
  return {ok: !blocked, ...(blocked ? {reason: blocked} : {}), target, source, counts, stores: [...stores].sort(),
    approvedDocumentsGross: {target: await balance(targetId), source: await balance(sourceId)},
    duplicateDocuments: duplicateDocuments.slice(0, 50), mappingConflicts: mappingConflicts.slice(0, 50), sameMappings};
}

export async function applySupplierMerge(db, {companyId, targetId, sourceId, reason, actorId, operatorId = null, storeId}) {
  return db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${companyId + ':supplier-merge'}))`;
    await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "companyId"=${companyId} AND "id" IN (${targetId},${sourceId}) FOR UPDATE`;
    const plan = await planSupplierMerge(tx, {companyId, targetId, sourceId});
    if (!plan.ok) return plan;
    const moved = {};
    // Μοναδικότητα ανά προμηθευτή: πρώτα σβήνονται οι πανομοιότυπες εγγραφές του source.
    if (await exists(tx, "SupplierProductMapping")) {
      moved.SupplierProductMappingDuplicatesRemoved = await tx.$executeRaw`DELETE FROM "SupplierProductMapping" s USING "SupplierProductMapping" t
        WHERE s."companyId"=${companyId} AND s."supplierId"=${sourceId} AND t."companyId"=s."companyId" AND t."supplierId"=${targetId}
          AND t."supplierItemCode"=s."supplierItemCode" AND t."productId"=s."productId"`;
      moved.SupplierProductMapping = await tx.$executeRaw`UPDATE "SupplierProductMapping" SET "supplierId"=${targetId},"updatedAt"=CURRENT_TIMESTAMP
        WHERE "companyId"=${companyId} AND "supplierId"=${sourceId}`;
    }
    if (await exists(tx, "SupplierProductLink")) {
      moved.SupplierProductLinkDuplicatesRemoved = await tx.$executeRaw`DELETE FROM "SupplierProductLink" s USING "SupplierProductLink" t
        WHERE s."companyId"=${companyId} AND s."supplierId"=${sourceId} AND t."companyId"=s."companyId" AND t."supplierId"=${targetId} AND t."productId"=s."productId"`;
      moved.SupplierProductLink = await tx.$executeRaw`UPDATE "SupplierProductLink" SET "supplierId"=${targetId} WHERE "companyId"=${companyId} AND "supplierId"=${sourceId}`;
    }
    for (const table of SUPPLIER_TABLES) {
      if (!await exists(tx, table)) continue;
      moved[table] = await tx.$executeRawUnsafe(`UPDATE "${table}" SET "supplierId"=$1 WHERE "companyId"=$2 AND "supplierId"=$3`, targetId, companyId, sourceId);
    }
    const note = `Συγχωνεύτηκε στον προμηθευτή ${plan.target.name} (${targetId}) στις ${new Date().toISOString().slice(0, 10)}: ${reason}`.slice(0, 1000);
    await tx.$executeRaw`UPDATE "Supplier" SET "active"=false,"notes"=TRIM(BOTH E'\n' FROM COALESCE("notes",'')||E'\n'||${note}),"updatedAt"=CURRENT_TIMESTAMP
      WHERE "id"=${sourceId} AND "companyId"=${companyId}`;
    const details = JSON.stringify({targetId, sourceId, targetName: plan.target.name, sourceName: plan.source.name, reason, moved, stockChanged: false});
    for (const s of [...new Set([storeId, ...plan.stores].filter(Boolean))]) {
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${crypto.randomUUID()},${companyId},${s},${operatorId},${actorId},'SUPPLIER_MERGED',${details}::jsonb)`;
    }
    return {ok: true, done: true, target: plan.target, source: plan.source, moved, stores: plan.stores};
  }, {timeout: 120000});
}
