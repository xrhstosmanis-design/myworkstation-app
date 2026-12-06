import {randomUUID} from "node:crypto";
import {getStoreLabelSettings} from "./store-label-settings.js";

const eventType = "INVOICE_SHELF_LABEL_SUGGESTIONS";
const cents = value => Math.round((Number(value) + Number.EPSILON) * 100);

export async function readInvoiceCreatedProductIds(tx, order) {
  // Reposting an existing purchase must not mark its cards as newly created again.
  if (Number(order.reopenVersion || 0)) return new Set();
  const rows = await tx.$queryRaw`
    SELECT CASE WHEN "eventType"='INVOICE_LINE_PRODUCT_CREATED'
      THEN "details"->>'productId' ELSE "details"->'result'->>'productId' END AS "productId"
    FROM "StoreOperatorAudit"
    WHERE "companyId"=${order.companyId} AND "storeId"=${order.storeId}
      AND (("eventType"='INVOICE_LINE_PRODUCT_CREATED' AND "details"->>'orderId'=${order.id})
        OR ("eventType"='INVOICE_PRODUCT_PREPARED' AND "details"->>'mode'='NEW'
          AND "details"->'result'->>'orderId'=${order.id}
          AND jsonb_typeof("details"->'result'->'productId')='string'
          AND LENGTH(TRIM("details"->'result'->>'productId'))>0))`;
  return new Set(rows.map(row => row.productId).filter(Boolean));
}

export function invoiceShelfLabelReason({newAtStore, previousPrice, appliedPrice}) {
  if (newAtStore) return "NEW_PRODUCT";
  return Number(appliedPrice) > 0 && cents(previousPrice) !== cents(appliedPrice)
    ? "RETAIL_CHANGED" : null;
}

export async function saveInvoiceShelfLabels(tx, {order, actor, suggestions}) {
  await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${randomUUID()},${order.companyId},${order.storeId},${actor.operatorId || null},${actor.id},${eventType},
      ${JSON.stringify({orderId:order.id,reopenVersion:Number(order.reopenVersion || 0),suggestions})}::jsonb)`;
}

export async function readInvoiceShelfLabels(db, order, readSettings = getStoreLabelSettings) {
  const {companyId, storeId, id} = order;
  if (!["FINAL","INVOICED"].includes(order.status) || order.awaitingInvoice) {
    return {storeId, status:"NOT_POSTED", suggestions:[], items:[]};
  }
  const [snapshot] = await db.$queryRaw`
    SELECT "details"->'suggestions' AS suggestions FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${eventType}
      AND "details"->>'orderId'=${id} AND "details"->>'reopenVersion'=${String(order.reopenVersion || 0)}
    ORDER BY "createdAt" DESC,"id" DESC LIMIT 1`;
  const hasCapture = Array.isArray(snapshot?.suggestions);
  const rows = await db.$queryRaw`
    SELECT p."id" AS "productId",p."name" AS "productName",p."sku",p."unit",p."capacity",
      COALESCE(sp."salePrice",p."salePrice") AS "basePrice",pb."barcode",pb."salePrice" AS "barcodePrice",
      pb."unitMultiplier",pb."name" AS "barcodeName"
    FROM "Product" p
    JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} AND sp."active"=true
    LEFT JOIN "ProductBarcode" pb ON pb."productId"=p."id"
      AND NOT EXISTS (
        SELECT 1 FROM "ProductBarcode" other JOIN "Product" op ON op."id"=other."productId"
        JOIN "StoreProduct" osp ON osp."productId"=op."id" AND osp."storeId"=${storeId} AND osp."active"=true
        WHERE other."barcode"=pb."barcode" AND other."id"<>pb."id" AND op."companyId"=${companyId} AND op."active"=true
      )
    WHERE p."companyId"=${companyId} AND p."active"=true AND EXISTS (SELECT 1 FROM "PurchaseOrderLine" line WHERE line."orderId"=${id} AND line."productId"=p."id")
    ORDER BY p."name",pb."barcode"`;
  const captured = new Map((hasCapture ? snapshot.suggestions : []).map(row => [row.productId,row]));
  const items = rows.map(row => {
    const capture = captured.get(row.productId);
    // A barcode-specific price did not change when the store price changed.
    const reason = capture?.reason === "RETAIL_CHANGED" && row.barcodePrice != null ? null : capture?.reason ?? null;
    const price = Number(row.barcodePrice ?? row.basePrice ?? 0);
    const capacity = Number(row.capacity) * Number(row.unitMultiplier || 1);
    const unitPrice = capacity > 0 && ["KG","LITER"].includes(row.unit)
      ? {price:price / capacity, unit:row.unit === "KG" ? "kg" : "L"} : null;
    return {productId:row.productId, productName:row.barcodeName || row.productName,
      barcode:row.barcode, price, previousPrice:capture?.previousPrice ?? null,
      appliedPrice:capture?.appliedPrice ?? null, reason, unitPrice};
  });
  const settings = await readSettings(companyId,storeId);
  return {storeId, status:hasCapture ? "READY" : "NO_CAPTURE", items,
    suggestions:items.filter(row => row.reason === "NEW_PRODUCT" || row.reason === "RETAIL_CHANGED"), settings};
}
