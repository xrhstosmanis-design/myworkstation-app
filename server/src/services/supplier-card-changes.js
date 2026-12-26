import crypto from "crypto";
import {supplierCardChange} from "../../../shared/supplier-card-change.mjs";
import {sizeMismatch,unrelatedCard,searchWords,betterCard} from "../../../shared/invoice-card-mismatch.mjs";

export const CARD_CHANGE_ACCEPTED="SUPPLIER_CARD_CHANGE_ACCEPTED";
const codeOf=value=>String(value||"").trim();
const compact=value=>codeOf(value).toLocaleUpperCase("el-GR").replace(/\s+/g,"");
// Acceptance is remembered by supplier code; lines without one use their printed description.
const keyOf=line=>codeOf(line.supplierCode)||codeOf(line.description);

// 26/12/2026: the printed line and its card disagree by themselves (other size, or nothing in common while another
// active card fits), even the first time the code is used. Read-only, shown through the same warning.
async function cardMismatches(db,{companyId,lines}){
  const out=[],unrelated=[];
  for(const line of lines){
    const row={lineId:line.id,productId:line.productId,name:line.description,currentCard:line.productName,supplierCode:keyOf(line)};
    const size=sizeMismatch(line.description,line.productName);
    if(size)out.push({...row,kind:"SIZE_MISMATCH",invoiceMl:size.invoice,cardMl:size.card});
    else if(unrelatedCard(line.description,line.productName))unrelated.push({line,row});
  }
  const patterns=[...new Set(unrelated.flatMap(({line})=>searchWords(line.description).map(word=>`%${word.slice(0,4)}%`)))].slice(0,60);
  if(!patterns.length)return out;
  const cards=await db.$queryRaw`SELECT p."id",p."name" FROM "Product" p WHERE p."companyId"=${companyId} AND p."active"=true
    AND TRANSLATE(UPPER(p."name"),'ΑΒΕΖΗΙΚΜΝΟΡΤΥΧΆΈΉΊΌΎΏ','ABEZHIKMNOPTYXAEHIOYΩ') LIKE ANY(${patterns}::text[]) LIMIT 3000`;
  for(const {line,row} of unrelated){
    const better=betterCard(line.description,{id:line.productId,name:line.productName},cards);
    if(better)out.push({...row,kind:"CARD_MISMATCH",suggestedProductId:better.id,suggestedCard:better.name});
  }
  return out;
}

// Lines whose supplier code went to another card in earlier approved invoices of
// the same company and supplier. Quiet once a person accepted that card for the
// code, or set the mapping on purpose.
export async function readSupplierCardChanges(db,{companyId,supplierId,orderId,lines}){
  if(!supplierId)return [];
  const relevant=(lines||[]).filter(line=>line.productId&&codeOf(line.supplierCode));
  const codes=[...new Set(relevant.map(line=>codeOf(line.supplierCode)))];
  const history=!codes.length?[]:await db.$queryRaw`SELECT TRIM(l."supplierCode") AS "code",l."productId",p."name" AS "productName",COUNT(DISTINCT o."id")::int AS "invoices"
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
  const moved=new Set(changes.map(change=>change.lineId));
  changes.push(...await cardMismatches(db,{companyId,lines:(lines||[]).filter(line=>line.productId&&line.productName&&line.description&&!moved.has(line.id))}));
  if(!changes.length)return [];
  const settled=await db.$queryRaw`SELECT DISTINCT a."details"->>'supplierItemCode' AS "code",a."details"->>'productId' AS "productId"
    FROM "StoreOperatorAudit" a WHERE a."companyId"=${companyId} AND a."eventType" IN (${CARD_CHANGE_ACCEPTED},'SUPPLIER_ITEM_MAPPING_SET')
      AND a."details"->>'supplierId'=${supplierId} AND a."details"->>'productId'=ANY(${[...new Set(changes.map(change=>change.productId))]}::text[])`;
  const quiet=new Set(settled.map(row=>`${compact(row.code)}|${row.productId}`));
  return changes.filter(change=>!quiet.has(`${compact(change.supplierCode)}|${change.productId}`));
}

export async function acceptSupplierCardChanges(tx,{companyId,storeId,supplierId,orderId,lines,lineIds,user}){
  const wanted=new Set(lineIds);
  const changes=(await readSupplierCardChanges(tx,{companyId,supplierId,orderId,lines})).filter(change=>wanted.has(change.lineId));
  for(const change of changes)await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${companyId},${storeId},${user?.operatorId||null},${user?.id||null},${CARD_CHANGE_ACCEPTED},
      ${JSON.stringify({orderId,lineId:change.lineId,supplierId,supplierItemCode:change.supplierCode,productId:change.productId,previousProductId:change.previousProductId||null,kind:change.kind,stockChanged:false})}::jsonb)`;
  return changes.length;
}
