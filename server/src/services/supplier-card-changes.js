import crypto from "crypto";
import {supplierCardChange} from "../../../shared/supplier-card-change.mjs";

export const CARD_CHANGE_ACCEPTED="SUPPLIER_CARD_CHANGE_ACCEPTED";
const codeOf=value=>String(value||"").trim();

// Lines whose supplier code went to another card in earlier approved invoices of
// the same company and supplier. Quiet once a person accepted that card for the
// code, or set the mapping on purpose.
export async function readSupplierCardChanges(db,{companyId,supplierId,orderId,lines}){
  const relevant=(lines||[]).filter(line=>line.productId&&codeOf(line.supplierCode));
  if(!supplierId||!relevant.length)return [];
  const codes=[...new Set(relevant.map(line=>codeOf(line.supplierCode)))];
  const history=await db.$queryRaw`SELECT TRIM(l."supplierCode") AS "code",l."productId",p."name" AS "productName",COUNT(DISTINCT o."id")::int AS "invoices"
    FROM "PurchaseOrder" o JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
    JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=o."companyId" AND p."active"=true
    WHERE o."companyId"=${companyId} AND o."supplierId"=${supplierId} AND o."id"<>${orderId}
      AND o."status" IN ('FINAL','INVOICED') AND o."createdAt">NOW()-INTERVAL '365 days'
      AND TRIM(l."supplierCode")=ANY(${codes}::text[])
    GROUP BY 1,2,3 ORDER BY 4 DESC,2`;
  const changes=[];
  for(const line of relevant){
    const change=history.filter(row=>row.code===codeOf(line.supplierCode)).map(row=>supplierCardChange(line,row)).find(Boolean);
    if(change)changes.push({...change,supplierCode:codeOf(line.supplierCode)});
  }
  if(!changes.length)return [];
  const settled=await db.$queryRaw`SELECT DISTINCT a."details"->>'supplierItemCode' AS "code",a."details"->>'productId' AS "productId"
    FROM "StoreOperatorAudit" a WHERE a."companyId"=${companyId} AND a."eventType" IN (${CARD_CHANGE_ACCEPTED},'SUPPLIER_ITEM_MAPPING_SET')
      AND a."details"->>'supplierId'=${supplierId} AND a."details"->>'productId'=ANY(${[...new Set(changes.map(change=>change.productId))]}::text[])`;
  const compact=value=>codeOf(value).toLocaleUpperCase("el-GR").replace(/\s+/g,"");
  const quiet=new Set(settled.map(row=>`${compact(row.code)}|${row.productId}`));
  return changes.filter(change=>!quiet.has(`${compact(change.supplierCode)}|${change.productId}`));
}

export async function acceptSupplierCardChanges(tx,{companyId,storeId,supplierId,orderId,lines,lineIds,user}){
  const wanted=new Set(lineIds);
  const changes=(await readSupplierCardChanges(tx,{companyId,supplierId,orderId,lines})).filter(change=>wanted.has(change.lineId));
  for(const change of changes)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${companyId},${storeId},${user?.operatorId||null},${user?.id||null},${CARD_CHANGE_ACCEPTED},
      ${JSON.stringify({orderId,lineId:change.lineId,supplierId,supplierItemCode:change.supplierCode,productId:change.productId,previousProductId:change.previousProductId,stockChanged:false})}::jsonb)`;
  return changes.length;
}
