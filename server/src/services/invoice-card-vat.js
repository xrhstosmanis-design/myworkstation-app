import crypto from "crypto";
import {invoiceCardVatWarnings,vatPairKey} from "../../../shared/invoice-card-vat-warnings.mjs";

export const CARD_VAT_ACCEPTED="INVOICE_CARD_VAT_ACCEPTED";

// Lines with the VAT the POS really charges: the store's own VAT department first, then the card.
export const readCardVatLines=(db,{companyId,storeId,orderId})=>db.$queryRaw`SELECT l."id",l."productId",l."description",l."quantity",l."netAmount",l."gift",l."vatRate",
    p."name" AS "productName",p."sku",COALESCE(sp."salePrice",p."salePrice") AS "currentSalePrice",
    CASE WHEN sp."vatDepartmentIdOverride" IS NULL THEN p."vatRate" ELSE vd."vatRate" END AS "marginVatRate"
  FROM "PurchaseOrderLine" l JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId}
  LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId}
  LEFT JOIN "ManagementVatDepartment" vd ON vd."id"=sp."vatDepartmentIdOverride" AND vd."companyId"=${companyId}
  WHERE l."orderId"=${orderId} LIMIT 1000`;

// Quiet once a person said the card is right for the same item and the same two rates in this store.
export async function readInvoiceCardVat(db,{companyId,storeId,order,lines}){
  const found=invoiceCardVatWarnings({order,lines});
  if(!found.length)return [];
  const settled=await db.$queryRaw`SELECT DISTINCT a."details"->>'productId' AS "productId",a."details"->>'invoiceVat' AS "invoiceVat",a."details"->>'cardVat' AS "cardVat"
    FROM "StoreOperatorAudit" a WHERE a."companyId"=${companyId} AND a."storeId"=${storeId} AND a."eventType"=${CARD_VAT_ACCEPTED}
      AND a."details"->>'productId'=ANY(${[...new Set(found.map(row=>row.productId))]}::text[])`;
  const quiet=new Set(settled.map(vatPairKey));
  return found.filter(row=>!quiet.has(vatPairKey(row)));
}

export async function acceptInvoiceCardVat(tx,{companyId,storeId,order,lines,lineIds,user}){
  const wanted=new Set(lineIds);
  const rows=(await readInvoiceCardVat(tx,{companyId,storeId,order,lines})).filter(row=>wanted.has(row.lineId));
  for(const row of rows)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${companyId},${storeId},${user?.operatorId||null},${user?.id||null},${CARD_VAT_ACCEPTED},
      ${JSON.stringify({orderId:order.id,lineId:row.lineId,productId:row.productId,invoiceVat:row.invoiceVat,cardVat:row.cardVat,stockChanged:false})}::jsonb)`;
  return rows.length;
}
