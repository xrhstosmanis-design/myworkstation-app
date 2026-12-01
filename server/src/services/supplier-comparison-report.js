import {buildSupplierPriceComparison} from "../lib/supplier-price-comparison.js";

function comparisonPackOverrides(storeId) {
  let entries;
  try {
    entries = JSON.parse(process.env.SUPPLIER_COMPARISON_PACK_OVERRIDES || "[]");
  } catch {
    return "[]";
  }
  if (!Array.isArray(entries)) return "[]";
  return JSON.stringify(entries.filter(entry =>
    entry?.storeId === storeId &&
    ["documentNumber", "supplierName", "sku"].every(key =>
      typeof entry[key] === "string" && entry[key].trim() !== ""
    ) &&
    Number.isSafeInteger(entry.unitsPerCase) && entry.unitsPerCase > 1
  ));
}

export async function readSupplierComparison(db,{companyId,storeId,month,comparableOnly=false,productIds=null}) {
    if (month !== undefined && (typeof month !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))) {
      throw Object.assign(new Error("Μη έγκυρος μήνας"), {status:400});
    }
    const fromDay = month ? month + "-01" : null;
    const requireMultipleSuppliers = comparableOnly || Boolean(month);
    const packOverrides = comparisonPackOverrides(storeId);
    const lines = await db.$queryRaw`
      WITH eligible_products AS (
        SELECT candidate."productId"
        FROM "PurchaseDocumentLine" candidate
        JOIN "PurchaseDocument" invoice ON invoice."id"=candidate."purchaseDocumentId"
        JOIN "Supplier" supplier ON supplier."id"=invoice."supplierId" AND supplier."companyId"=${companyId}
        WHERE ${requireMultipleSuppliers}::boolean AND invoice."companyId"=${companyId} AND invoice."storeId"=${storeId}
          AND invoice."status"='APPROVED' AND invoice."documentType"='INVOICE'
          AND candidate."quantity">0 AND candidate."netAmount">0
          AND (${fromDay}::date IS NULL OR (invoice."documentDate">=${fromDay}::date
            AND invoice."documentDate"<${fromDay}::date + INTERVAL '1 month'))
        GROUP BY candidate."productId"
        HAVING COUNT(DISTINCT supplier."id")>=2
      )
      SELECT l."id" AS "lineId",l."quantity",l."unit",l."unitsPerPackage",l."netAmount",
        p."id" AS "productId",p."name" AS "productName",p."sku",p."unit" AS "productUnit",
        s."id" AS "supplierId",s."name" AS "supplierName",
        d."id" AS "documentId",d."documentNumber",d."documentDate",
        d."createdAt" AS "documentCreatedAt",d."sourceType",
        correction."id" AS "correctionId",correction."unitCost" AS "correctedUnitCost",
        original."baseQuantity" AS "orderBaseQuantity",original."netAmount" AS "orderNetAmount",
        original."invalidUnits" AS "orderInvalidUnits",
        (original."baseQuantity"/NULLIF(original."invoiceQuantity",0)) AS "orderPackFactor",original."invoiceUnitCost" AS "orderInvoiceUnitCost"
      FROM "PurchaseDocumentLine" l
      JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
      JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId}
      JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=${companyId}
      LEFT JOIN LATERAL (
        SELECT sm."id",sm."unitCost" FROM "StockMovement" sm
        WHERE d."sourceType"='PURCHASE_ORDER' AND sm."sourceType"='PURCHASE_ORDER'
          AND sm."sourceId"=d."id" AND sm."storeId"=${storeId}
          AND sm."productId"=p."id" AND sm."movementType"='PURCHASE_PACK_CORRECTION'
        ORDER BY sm."createdAt" DESC,sm."id" DESC LIMIT 1
      ) correction ON true
      LEFT JOIN LATERAL (
        SELECT SUM(pl."quantity"*pl."stockUnitsPerInvoiceUnit") *
          CASE WHEN COUNT(*)=1 AND BOOL_AND(pl."stockUnitsPerInvoiceUnit"=1
            AND UPPER(TRIM(pl."invoiceUnit")) IN ('PIECE','ΤΜΧ'))
          THEN COALESCE((
            SELECT CASE WHEN COUNT(*)=1 THEN MAX(pack."unitsPerCase") END
            FROM jsonb_to_recordset(${packOverrides}::jsonb) AS pack(
              "documentNumber" text, "supplierName" text, "sku" text, "unitsPerCase" bigint)
            WHERE pack."documentNumber"=d."documentNumber" AND pack."supplierName"=s."name" AND pack."sku"=p."sku"
          ),1) ELSE 1 END AS "baseQuantity",
          CASE WHEN COUNT(*)=1 THEN SUM(pl."netAmount"+COALESCE(pl."exciseTotal",0))/NULLIF(SUM(pl."quantity"),0) END AS "invoiceUnitCost",
          CASE WHEN COUNT(*)=1 THEN SUM(pl."quantity") END AS "invoiceQuantity",
          SUM(pl."netAmount"+COALESCE(pl."exciseTotal",0)) AS "netAmount",
          COUNT(*) FILTER (WHERE pl."stockUnitsPerInvoiceUnit" IS NULL
            OR pl."stockUnitsPerInvoiceUnit"<=0 OR pl."quantity"<=0 OR pl."netAmount"<0
            OR UPPER(TRIM(COALESCE(pl."invoiceUnit",''))) NOT IN ('PIECE','ΤΜΧ','PACKAGE'))::int AS "invalidUnits"
        FROM "PurchaseOrder" po JOIN "PurchaseOrderLine" pl ON pl."orderId"=po."id"
        WHERE po."id"=d."id" AND po."companyId"=${companyId} AND po."storeId"=${storeId}
          AND po."status" IN ('FINAL','INVOICED') AND pl."productId"=p."id"
      ) original ON d."sourceType"='PURCHASE_ORDER'
      WHERE d."companyId"=${companyId} AND d."storeId"=${storeId}
        AND (${productIds!==null}::boolean=FALSE OR l."productId"=ANY(${productIds}::text[]))
        AND (NOT ${requireMultipleSuppliers}::boolean OR l."productId" IN (SELECT "productId" FROM eligible_products))
        AND d."status"='APPROVED' AND d."documentType"='INVOICE'
        AND (${fromDay}::date IS NULL OR (d."documentDate">=${fromDay}::date
          AND d."documentDate"<${fromDay}::date + INTERVAL '1 month'))
      ORDER BY p."name",s."name",d."documentDate" DESC,d."createdAt" DESC,d."id",l."id"
    `;
    const suppliers = buildSupplierPriceComparison(lines);
    if (!month) return suppliers;

    const products = new Map();
    for (const supplier of suppliers) {
      const group = products.get(supplier.productId) ?? [];
      group.push(supplier);
      products.set(supplier.productId, group);
    }
    return [...products.values()].filter(group => group.length >= 2).map(group => {
      const {productId,productName,unitLabel} = group[0];
      const comparable = group.filter(supplier => supplier.lastCost > 0);
      const lowestCost = comparable.length >= 2 ? Math.min(...comparable.map(supplier => supplier.lastCost)) : null;
      return {productId,productName,unitLabel,suppliers:group.map(supplier => ({
        ...supplier,
        differenceFromLowestCost: lowestCost !== null && supplier.lastCost > 0 ? supplier.lastCost-lowestCost : null
      }))};
    });
}
