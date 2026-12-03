import {randomUUID} from "node:crypto";
import {getStoreLabelSettings} from "./store-label-settings.js";

const eventType = "INVOICE_SHELF_LABEL_SUGGESTIONS";
const cents = value => Math.round((Number(value) + Number.EPSILON) * 100);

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

export async function readInvoiceShelfLabels(db, order) {
  const {companyId, storeId, id} = order;
  if (!["FINAL","INVOICED"].includes(order.status) || order.awaitingInvoice) {
    return {storeId, status:"NOT_POSTED", suggestions:[]};
  }
  const [snapshot] = await db.$queryRaw`
    SELECT "details"->'suggestions' AS suggestions FROM "StoreOperatorAudit"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "eventType"=${eventType}
      AND "details"->>'orderId'=${id} AND "details"->>'reopenVersion'=${String(order.reopenVersion || 0)}
    ORDER BY "createdAt" DESC,"id" DESC LIMIT 1`;
  if (!Array.isArray(snapshot?.suggestions)) {
    return {storeId, status:"NO_CAPTURE", suggestions:[]};
  }
  if (!snapshot.suggestions.length) return {storeId, status:"READY", suggestions:[]};

  const productIds = snapshot.suggestions.map(row => row.productId);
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
    WHERE p."companyId"=${companyId} AND p."active"=true AND p."id"=ANY(${productIds}::text[])
    ORDER BY p."name",pb."barcode"`;
  const captured = new Map(snapshot.suggestions.map(row => [row.productId,row]));
  const suggestions = rows.flatMap(row => {
    const {reason, previousPrice, appliedPrice} = captured.get(row.productId);
    // A barcode-specific price did not change when the store price changed.
    if (reason === "RETAIL_CHANGED" && row.barcodePrice != null) return [];
    const price = Number(row.barcodePrice ?? row.basePrice ?? 0);
    const capacity = Number(row.capacity) * Number(row.unitMultiplier || 1);
    const unitPrice = capacity > 0 && ["KG","LITER"].includes(row.unit)
      ? {price:price / capacity, unit:row.unit === "KG" ? "kg" : "L"} : null;
    return [{productId:row.productId, productName:row.barcodeName || row.productName,
      barcode:row.barcode, price, previousPrice, appliedPrice, reason, unitPrice}];
  });
  const settings = await getStoreLabelSettings(companyId,storeId);
  return {storeId, status:"READY", suggestions, settings};
}
