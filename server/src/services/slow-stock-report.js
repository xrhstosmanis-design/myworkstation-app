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
  if(stock>5&&sold<=maxSold)rows.push({productId:r.productId,name:String(r.name).slice(0,500),sku:String(r.sku||'').slice(0,120),unit:r.unit,stock,sold,returned,net:sold-returned});
 }
 return {rows,excluded};
}
export function slowStockHash(report){const {asOf,reportHash,canEmail,...content}=report;return createHash('sha256').update(JSON.stringify(content)).digest('hex');}
export async function readSlowStockReport(db,{companyId,storeId,filters,now=new Date()}){
 const {start,end,from,to,search,maxSold}=filters;if(!companyId||!storeId||!Number.isFinite(now.getTime())||to>greeceDateInput(now))throw invalid();
 const raw=await db.$queryRaw`
 WITH candidates AS (
  SELECT p."id" AS "productId",p."name",p."sku",p."unit",sp."currentStock" AS stock
  FROM "StoreProduct" sp JOIN "Product" p ON p."id"=sp."productId" AND p."companyId"=${companyId}
  WHERE sp."storeId"=${storeId} AND sp."active"=true AND p."active"=true AND p."trackStock"=true AND sp."currentStock">5
   AND (${search}='' OR strpos(lower(p."name"),lower(${search}))>0 OR strpos(lower(p."sku"),lower(${search}))>0
    OR EXISTS(SELECT 1 FROM "ProductBarcode" b WHERE b."productId"=p."id" AND b."barcode"=${search}))
 ), movement AS (
  SELECT l."productId",
   SUM(CASE WHEN s."source"='POS' AND l."quantity">0 THEN l."quantity" ELSE 0 END) AS sold,
   SUM(CASE WHEN s."source"='POS_REVERSAL' THEN ABS(l."quantity") WHEN l."quantity"<0 THEN -l."quantity" ELSE 0 END) AS returned,
   BOOL_OR(l."quantity" IS NULL OR l."quantity"='NaN'::numeric) AS invalid
  FROM "Sale" s JOIN "SaleLine" l ON l."saleId"=s."id" JOIN candidates c ON c."productId"=l."productId"
  WHERE s."companyId"=${companyId} AND s."storeId"=${storeId} AND s."status"='COMPLETED'
   AND s."source" IN ('POS','POS_REVERSAL') AND COALESCE(s."transactionMode",'NORMAL')<>'CREDIT'
   AND s."occurredAt">=${start.toISOString().slice(0,-1)}::timestamp AND s."occurredAt"<${end.toISOString().slice(0,-1)}::timestamp
  GROUP BY l."productId"
 ) SELECT c.*,COALESCE(m.sold,0) AS sold,COALESCE(m.returned,0) AS returned,COALESCE(m.invalid,false) AS invalid
 FROM candidates c LEFT JOIN movement m ON m."productId"=c."productId"
 WHERE COALESCE(m.sold,0)<=${maxSold} ORDER BY c."name",c."productId" LIMIT 10001`;
 const result=slowStockRows(raw,maxSold);
 return {companyId,storeId,from,to,maxSold,search,asOf:now.toISOString(),stockBasis:'CURRENT_SNAPSHOT',...result};
}
