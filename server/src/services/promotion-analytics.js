import {greeceRangeDate} from '../../../shared/greece-time.mjs';

const dayMs = 86_400_000;
const maxRows = 1000;
const metrics = ['salesCount', 'soldQuantity', 'salesAmount', 'discountAmount', 'returnedQuantity', 'returnedAmount'];
const note = 'Περιλαμβάνονται καταγεγραμμένες κινήσεις προσφοράς και επιστροφές ή ακυρώσεις με σαφή σύνδεση στην αρχική προσφορά. Ο προμηθευτής προκύπτει από τη σημερινή μοναδική ενεργή αντιστοίχιση του είδους. Δεν πιστοποιείται η προέλευση του αποθέματος. Το πλήθος πωλήσεων στο σύνολο αθροίζεται ανά προσφορά και είδος.';

export function promotionAnalyticsFilters({from,to,format}) {
  const invalid = () => Object.assign(new Error('Επίλεξε έγκυρο διάστημα έως 366 ημέρες και τύπο εξαγωγής Excel ή PDF.'), {status:400});
  if (![from,to].every(value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))) throw invalid();
  if (format !== undefined && format !== 'xlsx' && format !== 'pdf') throw invalid();
  const days = (Date.parse(to) - Date.parse(from)) / dayMs + 1;
  if (!(days >= 1 && days <= 366)) throw invalid();
  const start = greeceRangeDate(from);
  greeceRangeDate(to);
  const end = greeceRangeDate(new Date(Date.parse(to) + dayMs).toISOString().slice(0,10));
  return {from,to,format,start,end};
}

export async function readPromotionAnalytics(db, {id:storeId,companyId,name:storeName}, {from,to,start,end,eventId=null}) {
  const rows = await db.$queryRaw`
    WITH lines AS (
      SELECT s."id" AS "saleId", l."productId", l."description", l."quantity", l."lineTotal", l."discount",
        COALESCE(l."promotionId", original."promotionId") AS "promotionId"
      FROM "Sale" s
      JOIN "SaleLine" l ON l."saleId"=s."id"
      LEFT JOIN LATERAL (
        SELECT MIN(ol."promotionId") AS "promotionId"
        FROM "Sale" os JOIN "SaleLine" ol ON ol."saleId"=os."id"
        WHERE l."promotionId" IS NULL AND l."quantity"<0 AND s."source"='POS_REVERSAL'
          AND os."id"=s."originalSaleId" AND os."companyId"=s."companyId" AND os."storeId"=s."storeId"
          AND os."status"='COMPLETED' AND ol."productId"=l."productId" AND ol."quantity">0
        HAVING COUNT(*)=COUNT(ol."promotionId") AND COUNT(DISTINCT ol."promotionId")=1
      ) original ON true
      WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
        AND s."source" IN ('POS','POS_REVERSAL') AND COALESCE(s."transactionMode",'NORMAL')<>'CREDIT'
        AND s."occurredAt">=${start.toISOString().slice(0,-1)}::timestamp
        AND s."occurredAt"<${end.toISOString().slice(0,-1)}::timestamp
    ), grouped AS (
      SELECT l."promotionId", l."productId", pr."promotionType", MAX(to_jsonb(pr)->>'name') AS "promotionName",
        MAX(l."description") AS "productDescription",
        COUNT(DISTINCT l."saleId") FILTER (WHERE l."quantity">0)::int AS "salesCount",
        COALESCE(SUM(l."quantity") FILTER (WHERE l."quantity">0),0) AS "soldQuantity",
        COALESCE(SUM(l."lineTotal") FILTER (WHERE l."quantity">0),0) AS "salesAmount",
        COALESCE(SUM(l."discount") FILTER (WHERE l."quantity">0),0) AS "discountAmount",
        COALESCE(SUM(-l."quantity") FILTER (WHERE l."quantity"<0),0) AS "returnedQuantity",
        COALESCE(SUM(-l."lineTotal") FILTER (WHERE l."quantity"<0),0) AS "returnedAmount"
      FROM lines l
      JOIN "PriceCatalogPromotion" pr ON pr."id"=l."promotionId" AND pr."companyId"=${companyId}
      WHERE (${eventId}::text IS NULL OR l."promotionId"=${eventId}) AND EXISTS (
        SELECT 1 FROM "PriceCatalogPromotionStore" ps
        WHERE ps."promotionId"=pr."id" AND ps."companyId"=${companyId} AND ps."storeId"=${storeId}
      )
      GROUP BY l."promotionId",l."productId",pr."promotionType"
      ORDER BY "salesAmount" DESC, l."promotionId", l."productId"
      LIMIT ${maxRows+1}
    )
    SELECT g.*, COALESCE(p."name",g."productDescription") AS "productName",
      CASE WHEN supplier.count=1 THEN supplier.id END AS "supplierId",
      CASE WHEN supplier.count=1 THEN supplier.name END AS "supplierName",
      CASE WHEN supplier.count=1 THEN 'MAPPED' WHEN supplier.count>1 THEN 'AMBIGUOUS' ELSE 'UNMAPPED' END AS "supplierStatus"
    FROM grouped g
    LEFT JOIN "Product" p ON p."id"=g."productId" AND p."companyId"=${companyId}
    LEFT JOIN LATERAL (
      SELECT COUNT(DISTINCT s."id") AS count, MIN(s."id") AS id, MIN(s."name") AS name
      FROM "SupplierProductLink" link JOIN "Supplier" s ON s."id"=link."supplierId"
        AND s."companyId"=link."companyId" AND s."active"
      WHERE link."companyId"=${companyId} AND link."productId"=p."id" AND link."active"
    ) supplier ON true
    ORDER BY g."salesAmount" DESC, g."promotionId", g."productId"
  `;
  if (rows.length > maxRows) {
    throw Object.assign(new Error('Η αναφορά υπερβαίνει τις 1.000 γραμμές. Περιόρισε το διάστημα.'), {status:422});
  }
  const totals = Object.fromEntries(metrics.map(key => [key,0]));
  const items = rows.map(row => {
    const {promotionId,productId,productName,promotionType,promotionName,supplierId,supplierName,supplierStatus} = row;
    const values = {};
    for (const key of metrics) {
      const value = Number(row[key]);
      if (!Number.isFinite(value)) throw new Error('Μη έγκυρη αριθμητική τιμή στην ανάλυση προσφορών.');
      values[key] = value;
      totals[key] += value;
    }
    return {id:JSON.stringify([promotionId,productId]),promotionId,productId,productName,promotionType,promotionName,supplierId,supplierName,supplierStatus,...values};
  });
  for (const key of metrics) totals[key] = Number(totals[key].toFixed(4));
  return {companyId,storeId,storeName,from,to,items,totals,note,truncated:false};
}
