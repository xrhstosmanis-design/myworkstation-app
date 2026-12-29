// 29/12/2026: το ίδιο τιμολόγιο περνούσε δύο φορές, μία χειροκίνητα («32735» ή χωρίς αριθμό) και μία
// από το myDATA («0 32735»). Οι κοινοί έλεγχοι συγκρίνουν μόνο πρόχειρα με αποθηκευμένο πρωτότυπο, και ο
// έλεγχος αριθμού μόνο πανομοιότυπο κείμενο. Εδώ συγκρίνεται η χειροκίνητη αγορά με κάθε άλλη αγορά του
// ίδιου καταστήματος: ίδιος προμηθευτής ΚΑΙ ίδιο σύνολο ΚΑΙ ίδιος αριθμός (ή κενός αριθμός σε κοντινή ημέρα).
import {acknowledgedDuplicates} from "./invoice-not-duplicate.js";

const DAY=86400000;
const NUMBERED_DAYS=120;
const UNNUMBERED_DAYS=3;
const time=value=>{const t=value?new Date(value).getTime():NaN;return Number.isFinite(t)?t:null};
const cents=value=>Math.round(Number(value||0)*100);

// numberParts/seriesReadingOf έρχονται από το invoice-common-draft.js ώστε η ανάγνωση αριθμού να είναι μία.
export function manualDuplicateOf(current,other,{numberParts,seriesReadingOf}){
 // Χωρίς μία χειροκίνητη πλευρά ισχύουν οι υπάρχοντες έλεγχοι των πρωτοτύπων.
 if(current.sourceDocumentId&&other.sourceDocumentId)return false;
 if([current,other].some(row=>row.documentType==="CREDIT_NOTE"))return false;
 if(!(cents(current.gross)>0)||Math.abs(cents(current.gross)-cents(other.gross))>5)return false;
 const a=time(current.documentDate??current.createdAt),b=time(other.documentDate??other.createdAt);
 if(a===null||b===null)return false;
 const days=Math.abs(a-b)/DAY;
 const blank=[current,other].map(row=>!String(row.invoiceNumber||"").trim());
 if(blank[0]||blank[1])return days<=UNNUMBERED_DAYS;
 const x=numberParts(current.invoiceNumber),y=numberParts(other.invoiceNumber);
 return Boolean(x.number&&x.number===y.number&&seriesReadingOf(x.series,y.series)&&days<=NUMBERED_DAYS);
}

export async function findManualDuplicate(tx,{companyId,storeId,orderId},helpers){
 if(!orderId)return null;
 const [current]=await tx.$queryRaw`SELECT o."id",o."supplierId",o."invoiceNumber",o."sourceDocumentId",o."createdAt",d."documentDate",d."documentType",
   REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g') AS "taxId",
   (SELECT COALESCE(SUM(l."grossAmount"),0) FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "gross"
  FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
  LEFT JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId"
  WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId} LIMIT 1`;
 if(!current?.supplierId||!(cents(current.gross)>0))return null;
 const manual=!current.sourceDocumentId;
 const rows=await tx.$queryRaw`SELECT * FROM (
   SELECT o."id",o."status",o."invoiceNumber",o."sourceDocumentId",o."createdAt",d."documentDate",d."documentType",
    (SELECT COALESCE(SUM(l."grossAmount"),0) FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "gross"
   FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
   LEFT JOIN "PurchaseDocument" d ON d."id"=o."sourceDocumentId" AND d."companyId"=o."companyId"
   WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."id"<>${orderId}
    AND o."status" IN ('NEW','FINAL','INVOICED')
    AND (${manual} OR o."sourceDocumentId" IS NULL)
    AND (o."supplierId"=${current.supplierId} OR (${current.taxId}<>'' AND REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${current.taxId}))
  ) candidate WHERE ABS(candidate."gross"-${Number(current.gross)}::numeric)<=0.050001
  ORDER BY CASE candidate."status" WHEN 'INVOICED' THEN 1 WHEN 'FINAL' THEN 2 ELSE 3 END,candidate."createdAt" DESC LIMIT 200`;
 const matches=rows.filter(row=>manualDuplicateOf(current,row,helpers));
 if(!matches.length)return null;
 const acknowledged=await acknowledgedDuplicates(tx,{companyId,storeId,sourceDocumentId:current.sourceDocumentId});
 return matches.find(row=>!acknowledged.has("DOC:"+(row.sourceDocumentId||row.id)))||null;
}

const greekDay=value=>{const t=time(value);return t===null?"":new Date(t).toISOString().slice(0,10).split("-").reverse().join("/")};
export function manualDuplicateError(row){
 const documentDate=row.documentDate??row.createdAt,when=greekDay(documentDate);
 const label=String(row.invoiceNumber||"").trim()?`το ${row.invoiceNumber}`:"αγορά χωρίς αριθμό τιμολογίου";
 const how=row.sourceDocumentId?"από το myDATA/φωτογραφία":"χειροκίνητα";
 const state=row.status==="NEW"?`περιμένει ως πρόχειρο ${how}`:`έχει ήδη περαστεί ${how}`;
 const next=row.status==="NEW"?"Κράτησε μόνο το ένα από τα δύο.":String(row.invoiceNumber||"").trim()
  ?"Αν είναι το ίδιο τιμολόγιο, μην το περάσεις ξανά."
  :"Αν είναι άλλο τιμολόγιο, συμπλήρωσε πρώτα τον αριθμό του.";
 return Object.assign(new Error(`Πιθανό διπλό τιμολόγιο: ${label}${when?` της ${when}`:""} (${Number(row.gross).toFixed(2).replace(".",",")} €) από τον ίδιο προμηθευτή και με το ίδιο σύνολο ${state}. ${next} Δεν έγινε κίνηση αποθήκης.`),
  {status:409,code:"INVOICE_DUPLICATE_REVIEW_REQUIRED",duplicateOf:{documentId:row.sourceDocumentId||row.id,orderId:row.id,documentNumber:row.invoiceNumber||null,documentDate,totalGross:Number(row.gross)}});
}
