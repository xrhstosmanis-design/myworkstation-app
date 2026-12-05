import {inboxBusinessLabel} from "../../shared/invoice-inbox-state.mjs";
import {inboxProcessingJoin,inboxProcessingState} from "./lib/inbox-processing-state.js";
const normalize=value=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/ς/g,"σ").toLocaleLowerCase("el-GR");
const escape=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const from=`FROM "DocumentInbox" i LEFT JOIN "Supplier" s ON s."id"=i."supplierId" AND s."companyId"=i."companyId" LEFT JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=i."companyId" LEFT JOIN "MyDataInboundDocument" m ON m."inboxId"=i."id" AND m."companyId"=i."companyId" AND m."storeId"=i."storeId"`;
const xmlDraftJoin=`LEFT JOIN "PurchaseOrder" xml_order
 ON m."rawPayload"->>'mydataDraftSource'='AADE_XML'
 AND xml_order."id"=m."rawPayload"->>'mydataDraftOrderId'
 AND xml_order."companyId"=i."companyId" AND xml_order."storeId"=i."storeId"
 AND xml_order."status" IN ('NEW','FINAL','INVOICED')
 LEFT JOIN "PurchaseDocument" xml_document
 ON xml_document."id"=m."rawPayload"->>'mydataDraftDocumentId'
 AND xml_document."id"=xml_order."sourceDocumentId" AND xml_document."purchaseOrderId"=xml_order."id"
 AND xml_document."companyId"=i."companyId" AND xml_document."storeId"=i."storeId"
 AND xml_document."status" IN ('DRAFT','APPROVED')`;
const archiveProcessingState=`CASE
 WHEN i."status"='ARCHIVED' THEN 'ARCHIVED'
 WHEN m."rawPayload"->>'mydataDraftSource'='AADE_XML' AND i."attachmentId" IS NULL THEN
   CASE WHEN xml_document."id" IS NULL THEN 'LINK_REVIEW'
        WHEN xml_order."status"='INVOICED' OR xml_document."status"='APPROVED' THEN 'REGISTERED'
        ELSE 'DRAFT' END
 ELSE ${inboxProcessingState} END`;
const archiveProcessingFields=`${archiveProcessingState} AS "processingStatus",
 CASE WHEN i."attachmentId" IS NULL AND xml_document."id" IS NOT NULL THEN xml_order."id"
      WHEN processing."linkCount"=1 THEN processing."orderId" END AS "linkedOrderId",
 COALESCE(processing."paymentCount",0) AS "paymentCount",
 CASE WHEN processing."paymentCount"=1 THEN processing."paymentAmount" END AS "paymentAmount"`;
export function archiveQuery(companyId,storeId,filters={},count=false,withAllocations=false){
  const values=[companyId,storeId],where=['i."companyId"=$1','i."storeId"=$2'];
  const add=(sql,value)=>{values.push(value);where.push(sql.replace("?",`$${values.length}`))};
  const processing=String(filters.processing||"ALL");
  if(!["ALL","PENDING","REGISTERED","DRAFT","NO_DRAFT","LINK_REVIEW","ARCHIVED"].includes(processing))throw Object.assign(new Error("Μη έγκυρη κατάσταση θυρίδας."),{status:400});
  const withProcessing=!count||processing!=="ALL";
  if(processing!=="ALL")where.push(processing==="PENDING"?`(${archiveProcessingState}) NOT IN ('REGISTERED','ARCHIVED')`:`(${archiveProcessingState})='${processing}'`);
  if(filters.supplier)add('s."name"=?',String(filters.supplier).slice(0,180));
  const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  for(const value of [filters.date,filters.dateFrom,filters.dateTo])if(value&&!validDate(value))throw Object.assign(new Error("Μη έγκυρη ημερομηνία."),{status:400});
  if(filters.dateFrom&&filters.dateTo&&filters.dateFrom>filters.dateTo)throw Object.assign(new Error("Η ημερομηνία από πρέπει να προηγείται της έως."),{status:400});
  if(filters.date)add('m."issueDate"=?::date',filters.date);
  if(filters.dateFrom)add('m."issueDate">=?::date',filters.dateFrom);
  if(filters.dateTo)add('m."issueDate"<=?::date',filters.dateTo);
  if(filters.receivedToday&&filters.receivedBeforeToday)throw Object.assign(new Error("Επίλεξε τιμολόγια ημέρας ή παλιά τιμολόγια."),{status:400});
  if(filters.receivedToday)where.push(`(i."receivedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Athens')::date=(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Athens')::date`);
  if(filters.receivedBeforeToday)where.push(`(i."receivedAt" IS NULL OR (i."receivedAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Athens')::date<(CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Athens')::date)`);
  if(filters.id)add('i."id"=?',String(filters.id));
  const haystack=`translate(lower(concat_ws(' ',s."name",a."filename",i."note",m."mark",m."series",m."documentNumber",m."issuerVat")), 'άέήίόύώϊΐϋΰς', 'αεηιουωιιυυσ')`;
  for(const term of normalize(String(filters.q||"").slice(0,200)).split(/\s+/).filter(Boolean))add(`strpos(${haystack},?)>0`,term);
  const select=count?'COUNT(*)::int AS "count"':`i."id",i."status",i."receivedAt",i."note",i."responsibleName",i."supplierId",s."name" AS "supplierName",a."filename",a."mimeType",(a."contentData" IS NOT NULL) AS "hasAttachment",m."mark",m."issuerVat",m."series",m."documentNumber",m."issueDate",m."currency",m."totalNet",m."totalVat",m."totalGross",(m."rawPayload"->>'mydataViewerProvider' IS NULL AND m."rawPayload"->>'xml' LIKE '%downloadingInvoiceUrl%') AS "hasProviderOriginal",m."rawPayload"->>'mydataViewerProvider' AS "mydataViewerProvider",m."rawPayload"->>'originalError' AS "originalError",m."rawPayload"->>'originalJobId' AS "originalJobId",${archiveProcessingFields}`;
  let sql=`SELECT ${select} ${from} ${withProcessing?`${inboxProcessingJoin(withAllocations)} ${xmlDraftJoin}`:""} WHERE ${where.join(" AND ")}`;
  if(!count){const requestedLimit=Number(filters.limit),requestedOffset=Number(filters.offset),limit=Number.isFinite(requestedLimit)?Math.min(20001,Math.max(1,Math.floor(requestedLimit)||100)):100,offset=Number.isFinite(requestedOffset)?Math.max(0,Math.floor(requestedOffset)):0;values.push(limit,offset);sql+=` ORDER BY COALESCE(s."name",'Χωρίς αντιστοίχιση') ASC,m."issueDate" DESC NULLS LAST,i."receivedAt" DESC,i."id" DESC LIMIT $${values.length-1} OFFSET $${values.length}`;}
  return {sql,values};
}
export const archiveDate=row=>row.issueDate?new Date(row.issueDate).toISOString().slice(0,10):"";
export const archiveStatus=row=>row.processingStatus?inboxBusinessLabel(row):({RECEIVED:row.mark?"Εισερχόμενο myDATA - προς έλεγχο":"Αρχειοθετήθηκε",IN_REVIEW:"Σε έλεγχο",PROCESSED:"Ελεγμένο"}[row.status]||row.status);
export function archiveExportRows(rows){return [...rows].sort((a,b)=>String(a.supplierName||"Χωρίς αντιστοίχιση").localeCompare(String(b.supplierName||"Χωρίς αντιστοίχιση"),"el")||archiveDate(b).localeCompare(archiveDate(a))||String(a.documentNumber||"").localeCompare(String(b.documentNumber||""))).map(row=>({"Ημερομηνία":archiveDate(row),"Ημερομηνία λήψης":row.receivedAt?new Date(row.receivedAt).toISOString():"","Προμηθευτής":row.supplierName||"Χωρίς αντιστοίχιση","ΑΦΜ εκδότη":row.issuerVat||"","Σειρά":row.series||"","Αριθμός":row.documentNumber||"","MARK":row.mark||"","Καθαρή αξία":row.totalNet==null?null:Number(row.totalNet),"ΦΠΑ":row.totalVat==null?null:Number(row.totalVat),"Σύνολο":row.totalGross==null?null:Number(row.totalGross),"Νόμισμα":row.currency||"","Κατάσταση":archiveStatus(row),"Πρωτότυπο αρχείο":row.hasAttachment?"Διαθέσιμο":"Δεν έχει επισυναφθεί","Σημείωση":row.note||""}))}
export function archiveReportHtml(rows,storeName){
  const exported=archiveExportRows(rows),columns=["Ημερομηνία","Προμηθευτής","ΑΦΜ εκδότη","Σειρά","Αριθμός","MARK","Καθαρή αξία","ΦΠΑ","Σύνολο","Κατάσταση"];
  return `<!doctype html><html lang="el"><meta charset="utf-8"><title>Αναφορά παραστατικών</title><style>@page{size:A4 landscape;margin:12mm}body{font:11px Arial,sans-serif;color:#173d59}h1{font-size:20px}table{border-collapse:collapse;width:100%;table-layout:fixed}th,td{border:1px solid #ccd7df;padding:5px;text-align:left;overflow-wrap:normal;word-break:normal}td{white-space:nowrap}td:nth-child(2),td:nth-child(10){white-space:normal;overflow-wrap:break-word}td:nth-child(4),td:nth-child(5),td:nth-child(6){white-space:normal;overflow-wrap:anywhere}thead{display:table-header-group}tr{break-inside:avoid}th{background:#e7eef5}.actions{margin:15px 0}@media print{.actions{display:none}}</style><h1>Αναφορά παραστατικών - ${escape(storeName)}</h1><p>${rows.length} παραστατικά. Στοιχεία θυρίδας/myDATA - δεν είναι πρωτότυπα PDF προμηθευτών ή απόδειξη τελικής καταχώρισης.</p><div class="actions"><button onclick="window.print()">Εκτύπωση / Αποθήκευση ως PDF</button></div><table><colgroup>${[8,18,9,9,13,15,7,5,7,9].map(width=>`<col style="width:${width}%">`).join("")}</colgroup><thead><tr>${columns.map(c=>`<th>${escape(c)}</th>`).join("")}</tr></thead><tbody>${exported.map((row,index)=>`${index===0||row["Προμηθευτής"]!==exported[index-1]["Προμηθευτής"]||row["Ημερομηνία"]!==exported[index-1]["Ημερομηνία"]?`<tr><th colspan="${columns.length}">${escape(row["Προμηθευτής"])} — ${escape(row["Ημερομηνία"]||"Χωρίς ημερομηνία έκδοσης")}</th></tr>`:""}<tr>${columns.map(c=>`<td>${escape(row[c])}</td>`).join("")}</tr>`).join("")}</tbody></table></html>`;
}

