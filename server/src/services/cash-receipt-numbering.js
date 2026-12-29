// Read-only: the numbers the ftext register returned for each sale, grouped by register day (Z).
// A gap is a receipt number the POS never saw. RBS returns no receipt number, so it has no rows here.
const amount=value=>Number(Number(value||0).toFixed(2));

export async function readReceiptNumbering(db,{companyId,storeId,from,to}){
  const [source]=await db.$queryRaw`SELECT to_regclass('"FtextCashRequest"')::text AS "receiptSource"`;
  if(!source?.receiptSource)return {available:false,days:[],missing:0,unverified:null};
  const [dayRows,unverifiedRows]=await Promise.all([
    db.$queryRaw`
      WITH receipts AS (
        SELECT r."serialNumber",r."result"->>'dayId' AS "dayId",(r."result"->>'dayCounter')::bigint AS "number",r."total",r."createdAt"
        FROM "FtextCashRequest" r
        WHERE r."companyId"=${companyId} AND r."storeId"=${storeId} AND r."status" IN ('CONFIRMED','SALE_COMMITTED')
          AND r."createdAt">=(${from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND r."createdAt"<((${to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens')
          AND r."result"->>'dayId' IS NOT NULL AND r."result"->>'dayCounter' ~ '^[0-9]{1,15}$'
      ),ordered AS (
        SELECT receipts.*,LAG("number") OVER sequence AS "previous",LAG("createdAt") OVER sequence AS "previousAt"
        FROM receipts WINDOW sequence AS (PARTITION BY "serialNumber","dayId" ORDER BY "number")
      )
      SELECT "serialNumber","dayId",COUNT(*)::int AS "receipts",MIN("number")::int AS "firstNumber",MAX("number")::int AS "lastNumber",
        SUM("total") AS "total",MIN("createdAt") AS "firstAt",MAX("createdAt") AS "lastAt",
        COALESCE(json_agg(json_build_object('from',"previous"+1,'to',"number"-1,'after',"previousAt",'before',"createdAt") ORDER BY "number") FILTER (WHERE "number">"previous"+1),'[]'::json) AS "gaps"
      FROM ordered GROUP BY "serialNumber","dayId" ORDER BY MIN("createdAt")`,
    db.$queryRaw`
      SELECT (r."saleId" IS NOT NULL) AS "hasSale",COUNT(*)::int AS "count",SUM(r."total") AS "total"
      FROM "FtextCashRequest" r
      WHERE r."companyId"=${companyId} AND r."storeId"=${storeId} AND r."status" IN ('REQUIRES_CHECK','CONFIRMED','SALE_COMMITTED')
        AND r."createdAt">=(${from}::date::timestamp AT TIME ZONE 'Europe/Athens') AND r."createdAt"<((${to}::date+1)::timestamp AT TIME ZONE 'Europe/Athens')
        AND r."result"->>'dayCounter' IS NULL
      GROUP BY 1`
  ]);
  const days=dayRows.map(row=>{
    const gaps=(row.gaps||[]).map(gap=>({...gap,from:Number(gap.from),to:Number(gap.to),count:Number(gap.to)-Number(gap.from)+1}));
    return {...row,total:amount(row.total),gaps,missing:gaps.reduce((sum,gap)=>sum+gap.count,0)};
  });
  const group=hasSale=>{const row=unverifiedRows.find(item=>item.hasSale===hasSale);return {count:Number(row?.count||0),total:amount(row?.total)}};
  return {available:days.length>0||unverifiedRows.length>0,days,missing:days.reduce((sum,day)=>sum+day.missing,0),unverified:{withSale:group(true),withoutSale:group(false)}};
}
