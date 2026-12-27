// 27/12/2026 (Λευκαδίτης «2533», Διαδόχου): τρία τιμολόγια φωτογραφήθηκαν στο ταμείο σαν σελίδες ενός, με αριθμό
// τον κωδικό πελάτη, ενώ τα ίδια τρία είχαν έρθει από το myDATA. Κανένας έλεγχος αριθμού ή ποσού δεν τα έπιανε.
// Πρόχειρο ΧΩΡΙΣ δικό του myDATA, του οποίου είδη, τεμάχια και σύνολο είναι ακριβώς το άθροισμα δύο ή περισσότερων
// τιμολογίων του ίδιου προμηθευτή ΜΕ διαφορετικό δικό τους ΜΑΡΚ, σταματά πριν από την καταχώρηση.
import {acknowledgedDuplicates} from "./invoice-not-duplicate.js";
const DAYS=3,MAX_PARTS=15,MIN_PRODUCTS=3;
const cents=v=>Math.round(Number(v||0)*100);
const clean=v=>String(v||"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-ZΑ-Ω0-9]/g,"");
const euro=v=>`${Number(v).toFixed(2).replace(".",",")} €`;
const date=v=>v?new Date(v).toISOString().slice(0,10).split("-").reverse().join("/"):null;
const label=i=>`${i.documentNumber||"χωρίς αριθμό"}${i.documentDate?` της ${date(i.documentDate)}`:""} (${euro(i.totalGross)})`;

function quantities(lines,productByCode){
 const result=new Map();
 for(const line of lines){
  const pieces=Number(line.pieces),code=clean(line.supplierCode);
  const key=line.productId||productByCode.get(code)||(code?"code:"+code:clean(line.description)&&"text:"+clean(line.description));
  if(!key||!(pieces>0))return null;
  result.set(key,(result.get(key)||0)+pieces);
 }
 return result.size?result:null;
}
const sameAmount=(a,b)=>Math.abs(a-b)<.001;

/** Two or more parts that together are exactly the combined invoice, or null. `required` must be among them. */
export function findCombinedParts(combined,parts,{required=null}={}){
 const productByCode=new Map();
 for(const line of [combined,...parts].flatMap(i=>i.lines))if(line.productId&&clean(line.supplierCode))productByCode.set(clean(line.supplierCode),line.productId);
 const target=quantities(combined.lines,productByCode);
 if(!target||target.size<MIN_PRODUCTS)return null;
 const usable=[];
 for(const part of parts){
  const amounts=quantities(part.lines,productByCode);
  if(amounts&&[...amounts].every(([key,pieces])=>pieces<=(target.get(key)||0)+.001))usable.push({part,amounts});
  else if(part.id===required)return null;
 }
 if(usable.length<2||usable.length>MAX_PARTS)return null;
 usable.sort((a,b)=>(b.part.id===required)-(a.part.id===required)||b.amounts.size-a.amounts.size);
 const goal=cents(combined.totalGross);
 const search=(index,left,gross,chosen)=>{
  if([...left.values()].every(v=>v<.001))return chosen.length>=2&&(!required||chosen.some(p=>p.id===required))&&Math.abs(gross-goal)<=5+chosen.length?chosen:null;
  for(let i=index;i<usable.length;i++){
   if(required&&!chosen.length&&i>0)return null;
   const {part,amounts}=usable[i];
   if(gross+cents(part.totalGross)>goal+5+chosen.length+1||![...amounts].every(([key,pieces])=>pieces<=left.get(key)+.001))continue;
   const next=new Map(left);for(const [key,pieces]of amounts)next.set(key,sameAmount(next.get(key),pieces)?0:next.get(key)-pieces);
   const found=search(i+1,next,gross+cents(part.totalGross),[...chosen,part]);
   if(found)return found;
  }
  return null;
 };
 return search(0,target,0,[]);
}

export async function assertNotCombinedInvoices(tx,{companyId,storeId,sourceDocumentId}){
 const rows=await tx.$queryRaw`
  WITH current_doc AS (
   SELECT d."id",d."supplierId",d."documentDate" FROM "PurchaseDocument" d
   WHERE d."id"=${sourceDocumentId} AND d."companyId"=${companyId} AND d."storeId"=${storeId}
    AND d."sourceType"='POS_OCR_DRAFT' AND d."documentType"='INVOICE' AND d."supplierId" IS NOT NULL AND d."documentDate" IS NOT NULL
  )
  SELECT d."id",o."id" AS "orderId",d."documentNumber",d."documentDate",d."totalGross",
   (SELECT MIN(m."mark") FROM "MyDataInboundDocument" m WHERE m."companyId"=o."companyId" AND m."storeId"=o."storeId"
     AND m."rawPayload"->>'mydataDraftOrderId'=o."id" AND COALESCE(m."mark",'')<>'') AS "mark",
   jsonb_agg(jsonb_build_object('productId',l."productId",'supplierCode',l."supplierCode",'description',l."description",
    'pieces',l."quantity"*COALESCE(l."stockUnitsPerInvoiceUnit",1))) AS "lines"
  FROM current_doc c
  JOIN "PurchaseDocument" d ON d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."supplierId"=c."supplierId"
   AND d."documentDate" BETWEEN c."documentDate"-make_interval(days=>${DAYS}::int) AND c."documentDate"+make_interval(days=>${DAYS}::int)
  JOIN "PurchaseOrder" o ON o."sourceDocumentId"=d."id" AND o."companyId"=d."companyId" AND o."storeId"=d."storeId"
  JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
  WHERE d."sourceType"='POS_OCR_DRAFT' AND d."documentType"='INVOICE' AND d."status" IN ('DRAFT','APPROVED') AND o."status" IN ('NEW','FINAL','INVOICED')
  GROUP BY d."id",o."id",o."companyId",o."storeId",d."documentNumber",d."documentDate",d."totalGross"`;
 const current=rows.find(r=>r.id===sourceDocumentId);
 if(!current)return;
 const marked=[...new Map(rows.filter(r=>r.mark).map(r=>[r.mark,r])).values()];
 if(marked.length<2)return;
 let combined=null,parts=null;
 if(!current.mark){combined=current;parts=findCombinedParts(current,marked);}
 else if(marked.includes(current))for(const other of rows)if(!other.mark&&(parts=findCombinedParts(other,marked,{required:current.id}))){combined=other;break;}
 if(!parts)return;
 const acknowledged=await acknowledgedDuplicates(tx,{companyId,storeId,sourceDocumentId});
 const other=combined===current?parts[0]:combined;
 if(acknowledged.has("DOC:"+other.id))return;
 throw Object.assign(new Error(`Πιθανό διπλό: το ${label(combined)} έχει ακριβώς τα ίδια είδη, τεμάχια και σύνολο με τα τιμολόγια ${parts.map(label).join(", ")} μαζί, που ήρθαν από το myDATA. Μάλλον φωτογραφήθηκαν πολλά τιμολόγια σαν σελίδες ενός. Κράτησε τα τιμολόγια του myDATA και διέγραψε το ${combined.documentNumber||"άλλο πρόχειρο"}. Δεν έγινε κίνηση αποθήκης.`),
  {status:409,code:"INVOICE_COMBINED_DUPLICATE",duplicateOf:{documentId:other.id,orderId:other.orderId,documentNumber:other.documentNumber,documentDate:other.documentDate,totalGross:Number(other.totalGross)}});
}
