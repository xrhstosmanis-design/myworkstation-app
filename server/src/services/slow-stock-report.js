import {createHash} from 'node:crypto';
import {greeceRangeDate,greeceDateInput} from '../../../shared/greece-time.mjs';
import {comparisonUnit} from '../lib/supplier-price-comparison.js';
const invalid=()=>Object.assign(Error('Επίλεξε έγκυρο διάστημα έως 366 ημέρες και όριο πωλήσεων 0–10000.'),{status:400});
export function slowStockFilters(query){
 const {from,to,search='',maxSold=2}=query;
 if(![from,to].every(x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x))||typeof search!=='string'||search.length>120||!Number.isFinite(Number(maxSold))||Number(maxSold)<0||Number(maxSold)>10000||!['string','number'].includes(typeof maxSold)||String(maxSold).trim()==='')throw invalid();
 const days=(Date.parse(to)-Date.parse(from))/86400000+1;if(!(days>=1&&days<=366))throw invalid();
 return {from,to,search:search.trim(),maxSold:Number(maxSold),start:greeceRangeDate(from),end:greeceRangeDate(new Date(Date.parse(to)+86400000).toISOString().slice(0,10))};
}
const number=x=>x===null||x===undefined||String(x).trim()===''?NaN:Number(x);
export function slowStockRows(raw,maxSold){
 if(!Array.isArray(raw)||raw.length>10000)throw Object.assign(Error('Πάνω από 10.000 είδη· περιόρισε την αναζήτηση. Δεν εμφανίζεται ελλιπής αναφορά.'),{status:422});
 const seen=new Set(),rows=[];let excluded=0;
 for(const r of raw){
  if(typeof r.productId!=='string'||seen.has(r.productId))throw Error('Μη έγκυρη πηγή ειδών.');seen.add(r.productId);
  const stock=number(r.stock),sold=number(r.sold),returned=number(r.returned);
  if(!comparisonUnit(r.unit)||![stock,sold,returned].every(x=>Number.isFinite(x)&&Math.abs(x)<=1e12)||sold<0||returned<0||r.invalid===true||!r.name){excluded++;continue;}
  if(stock>5&&sold<=maxSold)rows.push({productId:r.productId,name:String(r.name).slice(0,500),sku:String(r.sku||'').slice(0,120),unit:r.unit,stock,sold,returned,net:sold-returned,...(Object.hasOwn(r,'lastPurchaseAt')?{lastPurchaseDate:r.lastPurchaseAt?greeceDateInput(r.lastPurchaseAt):null}:{})});
 }
 return {rows,excluded};
}
export function slowStockHash(report){const {asOf,reportHash,canEmail,...content}=report;return createHash('sha256').update(JSON.stringify(content)).digest('hex');}
export async function readSlowStockReport(db,{companyId,storeId,filters,now=new Date(),includeLastPurchase=true}){
 const {start,end,from,to,search,maxSold}=filters;if(!companyId||!storeId||!Number.isFinite(now.getTime())||to>greeceDateInput(now))throw invalid();
 // Use the immutable stock posting for POS packs, never today's pack factor.
 const [tables]=await db.$queryRaw`SELECT to_regclass('"PosPackageStockPosting"')::text AS posting,to_regclass('"StoreStockPackage"')::text AS package`;
 const packs=Boolean(tables?.posting&&tables?.package);
 if(Boolean(tables?.posting)!==Boolean(tables?.package))throw Object.assign(Error('Η πηγή συσκευασιών δεν είναι πλήρης. Απαιτείται έλεγχος.'),{status:503});
 const product=packs?'COALESCE(pp."baseProductId",cfg."baseProductId",l."productId")':'l."productId"';
 const quantity=packs?`CASE WHEN pp."id" IS NOT NULL THEN -pp."quantity" WHEN s."source"='POS_REVERSAL' THEN -ABS(l."quantity") ELSE l."quantity" END`:`CASE WHEN s."source"='POS_REVERSAL' THEN -ABS(l."quantity") ELSE l."quantity" END`;
 const joins=packs?`LEFT JOIN "PosPackageStockPosting" pp ON pp."lineId"=l."id" AND pp."saleId"=s."id" AND pp."companyId"=$1 AND pp."storeId"=$2
 LEFT JOIN "StoreStockPackage" cfg ON cfg."productId"=l."productId" AND cfg."companyId"=$1 AND cfg."storeId"=$2`:'';
 const missingPack=packs?' OR (cfg."productId" IS NOT NULL AND pp."id" IS NULL)':'';
 const virtualPack=packs?'AND NOT EXISTS(SELECT 1 FROM "StoreStockPackage" cfg WHERE cfg."companyId"=$1 AND cfg."storeId"=$2 AND cfg."productId"=p."id")':'';
 const purchaseSelect=includeLastPurchase?', purchase."lastPurchaseAt"':'';
 const purchaseJoin=includeLastPurchase?`LEFT JOIN LATERAL (
  SELECT MAX(d."documentDate") AS "lastPurchaseAt"
  FROM "PurchaseDocumentLine" l JOIN "PurchaseDocument" d ON d."id"=l."purchaseDocumentId"
  WHERE l."productId"=c."productId" AND l."quantity">0 AND l."quantity"<>'NaN'::numeric
    AND d."companyId"=$1 AND d."storeId"=$2 AND d."status"='APPROVED'
    AND d."documentType" IS DISTINCT FROM 'CREDIT_NOTE' AND d."documentDate"<=$7::timestamp
    AND NOT EXISTS (
      SELECT 1 FROM "PurchaseOrder" reopened
      WHERE reopened."id"=d."id" AND reopened."companyId"=$1 AND reopened."storeId"=$2 AND reopened."reopenVersion">0
    )
 ) purchase ON true`:'';
 // Only trusted static fragments above enter SQL. All caller values stay bound.
 const sql=`WITH candidates AS (
  SELECT p."id" AS "productId",p."name",p."sku",p."unit",sp."currentStock" AS stock
  FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=$1
  WHERE sp."storeId"=$2 AND sp."active"=true AND p."active"=true AND p."trackStock"=true AND sp."currentStock">5
   ${virtualPack}
   AND ($3='' OR strpos(lower(p."name"),lower($3))>0 OR strpos(lower(p."sku"),lower($3))>0
    OR EXISTS(SELECT 1 FROM "ProductBarcode" b WHERE b."productId"=p."id" AND b."barcode"=$3))
 ), normalized AS (
  SELECT ${product} AS "productId",${quantity} AS quantity,
   (l."quantity" IS NULL OR l."quantity"='NaN'::numeric${missingPack}) AS invalid
  FROM "Sale" s JOIN "SaleLine" l ON l."saleId"=s."id" ${joins}
  WHERE s."companyId"=$1 AND s."storeId"=$2 AND s."status"='COMPLETED'
   AND s."source" IN ('POS','POS_REVERSAL') AND COALESCE(s."transactionMode",'NORMAL')<>'CREDIT'
   AND s."occurredAt">=$4::timestamp AND s."occurredAt"<$5::timestamp
 ), movement AS (
  SELECT n."productId",SUM(GREATEST(n.quantity,0)) AS sold,SUM(GREATEST(-n.quantity,0)) AS returned,
   BOOL_OR(n.invalid OR n.quantity IS NULL OR n.quantity='NaN'::numeric) AS invalid
  FROM normalized n JOIN candidates c ON c."productId"=n."productId" GROUP BY n."productId"
 ) SELECT c.*,COALESCE(m.sold,0) AS sold,COALESCE(m.returned,0) AS returned,COALESCE(m.invalid,false) AS invalid${purchaseSelect}
 FROM candidates c LEFT JOIN movement m ON m."productId"=c."productId"
 ${purchaseJoin}
 WHERE COALESCE(m.sold,0)<=$6 ORDER BY c."name",c."productId" LIMIT 10001`;
 const raw=await db.$queryRawUnsafe(sql,companyId,storeId,search,start.toISOString().slice(0,-1),end.toISOString().slice(0,-1),maxSold,...(includeLastPurchase?[now.toISOString().slice(0,-1)]:[]));
 const result=slowStockRows(raw,maxSold);
 return {companyId,storeId,from,to,maxSold,search,asOf:now.toISOString(),stockBasis:'CURRENT_SNAPSHOT',...result};
}
