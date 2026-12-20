import {exactCents} from './cash-reconciliation-contract.js';

// Zero-VAT POS sale lines (prepaid cards, top-ups) per closed shift, for
// matching printed TORA/OKTO transactions by card name and amount. Read-only.
export async function readPrepaidSaleLines(db,scope,sessionIds){
  const result=new Map();
  if(!sessionIds.length)return result;
  const rows=await db.$queryRaw`
    WITH selected_sales AS (
      SELECT substring(t."description" FROM '^POS πώληση ([A-Za-z0-9-]+) ·') AS "saleId",MIN(t."sessionId") AS "sessionId"
      FROM "StoreTransaction" t
      WHERE t."companyId"=${scope.companyId} AND t."storeId"=${scope.storeId}
        AND t."sessionId"=ANY(${sessionIds}::text[]) AND t."reversedAt" IS NULL
        AND t."type" IN ('SALE_CASH','SALE_CARD','SALE_IRIS','SALE_CREDIT')
      GROUP BY 1 HAVING COUNT(DISTINCT t."sessionId")=1
    )
    SELECT c."sessionId",left(COALESCE(p."name",sl."description",''),120) AS "name",sl."unitPrice"::text AS "unitPrice",
      SUM(sl."quantity")::text AS "quantity"
    FROM selected_sales c
    JOIN "Sale" sa ON sa."id"=c."saleId" AND sa."companyId"=${scope.companyId} AND sa."storeId"=${scope.storeId} AND sa."status"='COMPLETED'
    JOIN "SaleLine" sl ON sl."saleId"=sa."id"
    LEFT JOIN "Product" p ON p."id"=sl."productId" AND p."companyId"=sa."companyId"
    WHERE c."saleId" IS NOT NULL AND sl."vatRate"=0 AND sl."unitPrice">0 AND sl."quantity">0
    GROUP BY 1,2,3
    LIMIT 2000`;
  for(const row of rows){
    const unitCents=exactCents(row.unitPrice),quantity=Math.floor(Number(row.quantity));
    if(!Number.isSafeInteger(unitCents)||!(quantity>0))continue;
    if(!result.has(row.sessionId))result.set(row.sessionId,[]);
    const list=result.get(row.sessionId);
    if(list.length<300)list.push({name:String(row.name),unitCents,quantity:Math.min(quantity,999)});
  }
  return result;
}
