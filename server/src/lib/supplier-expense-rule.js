// 26/12/2026 (ρητή οδηγία ιδιοκτήτη): προμηθευτής «πάντα έξοδο, όχι εμπόρευμα».
// Π.χ. ΚΕΝΤΡΟ ΚΙΝΗΤΗΣ ΤΗΛΕΦΩΝΙΑΣ: κάρτες PAYSAFE και χρόνος ομιλίας δεν είναι είδη αποθήκης.
// Ο Ιδιοκτήτης/Super Admin ορίζει τον κανόνα μία φορά ανά προμηθευτή εταιρείας (κεντρικά για όλα τα
// καταστήματα). Σε κάθε λήψη myDATA (και στην αυτόματη ανά 15′) τα νέα πρόχειρα τιμολόγια αυτού του
// προμηθευτή γίνονται εγκεκριμένο παραστατικό εξόδου με τα ποσά του myDATA, χωρίς είδη και χωρίς
// κίνηση αποθήκης, και το πρόχειρο αγοράς αρχειοθετείται — ό,τι κάνει χειροκίνητα το
// «έξοδο, όχι εμπόρευμα». Όλα σε μία συναλλαγή: είτε γίνονται και τα δύο είτε τίποτα.
import crypto from "crypto";
import {expenseDocumentId} from "../routes/expense-documents.js";
import {archiveOne} from "../routes/purchase-archive.js";
import {lockInvoiceStore} from "./invoice-common-draft.js";

export const SUPPLIER_EXPENSE_CATEGORIES={ELECTRICITY:"Ρεύμα (ΔΕΗ)",TELECOM:"Τηλεφωνία/Internet",INSURANCE:"Ασφάλιστρα",BANK:"Τράπεζα/προμήθειες",RENT:"Ενοίκιο",SERVICES:"Υπηρεσίες",EQUIPMENT:"Εξοπλισμός",OTHER:"Άλλο"};
// Μόνο τιμολόγια πώλησης προς εμάς (1.1–1.6). Όχι πιστωτικά, όχι 2.x (π.χ. αυτοτιμολόγηση προμηθειών).
export const SUPPLIER_EXPENSE_INVOICE_TYPES="^1[.][1-6]$";
const SELF_PRICING="<([[:alnum:]_]+:)?selfPricing>[[:space:]]*true";

// Αποθήκευση: ρυθμίσεις εταιρείας "ManagementParameters"."settings"->'supplierExpenseRules'
// ({supplierId:{category,reason,setByUserId,setAt}}). Υπάρχων, δηλωμένος πίνακας· κανένας νέος πίνακας
// ή στήλη. Η οθόνη Παραμέτρων γράφει μόνο τη δική της ενότητα, άρα δεν σβήνει τους κανόνες.
const RULES="supplierExpenseRules";
async function parametersTableExists(db){
  const [row]=await db.$queryRaw`SELECT to_regclass('"ManagementParameters"')::text AS name`;
  return Boolean(row?.name);
}
export async function listSupplierExpenseRules(db,companyId){
  if(!await parametersTableExists(db))return [];
  return db.$queryRaw`SELECT r."key" AS "supplierId",s."name" AS "supplierName",s."taxId",r."value"->>'category' AS "category",r."value"->>'reason' AS "reason",r."value"->>'setAt' AS "setAt"
    FROM "ManagementParameters" p CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(p."settings"->${RULES})='object' THEN p."settings"->${RULES} ELSE '{}'::jsonb END) r
    LEFT JOIN "Supplier" s ON s."id"=r."key" AND s."companyId"=p."companyId"
    WHERE p."companyId"=${companyId} ORDER BY s."name" LIMIT 200`;
}
const auditRule=(tx,req,eventType,details)=>tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
  VALUES (${crypto.randomUUID()},${req.user.companyId},${details.storeId},${req.user.id},${eventType},${JSON.stringify(details)}::jsonb)`;
export async function setSupplierExpenseRule(db,req,{storeId,supplierId,category,reason,remove=false}){
  const companyId=req.user.companyId;
  const [supplier]=await db.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "id"=${supplierId} AND "companyId"=${companyId} LIMIT 1`;
  if(!supplier)return {ok:false,status:404,error:"Δεν βρέθηκε ο προμηθευτής."};
  if(!remove&&!SUPPLIER_EXPENSE_CATEGORIES[category])return {ok:false,status:400,error:"Μη έγκυρη κατηγορία εξόδου."};
  if(!await parametersTableExists(db))return {ok:false,status:409,error:"Άνοιξε πρώτα μία φορά τις Παραμέτρους της εταιρείας."};
  const rule=JSON.stringify({category,reason,setByUserId:req.user.id,setAt:new Date().toISOString()});
  await db.$transaction(async tx=>{
    if(remove)await tx.$executeRaw`UPDATE "ManagementParameters" SET "settings"="settings" #- ARRAY[${RULES},${supplierId}]::text[],"updatedAt"=NOW() WHERE "companyId"=${companyId}`;
    else{
      await tx.$executeRaw`INSERT INTO "ManagementParameters" ("id","companyId","settings") VALUES (${crypto.randomUUID()},${companyId},'{}'::jsonb) ON CONFLICT ("companyId") DO NOTHING`;
      await tx.$executeRaw`UPDATE "ManagementParameters" SET "settings"=jsonb_set("settings",ARRAY[${RULES}]::text[],
        (CASE WHEN jsonb_typeof("settings"->${RULES})='object' THEN "settings"->${RULES} ELSE '{}'::jsonb END)||jsonb_build_object(${supplierId}::text,${rule}::jsonb)),"updatedAt"=NOW()
        WHERE "companyId"=${companyId}`;
    }
    await auditRule(tx,req,remove?"SUPPLIER_EXPENSE_RULE_REMOVED":"SUPPLIER_EXPENSE_RULE_SET",{storeId,supplierId,supplierName:supplier.name,taxId:supplier.taxId||null,...(remove?{}:{category,reason})});
  });
  return {ok:true,supplierId,supplierName:supplier.name,taxId:supplier.taxId||null,removed:remove,...(remove?{}:{category,reason})};
}

const cents=v=>Math.round(Number(v||0)*100);
const dateOnly=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||"").slice(0,10);
export async function applySupplierExpenseRules(db,req,storeId,{limit=20}={}){
  const modules=req.license?.activeModules||[];
  // Ίδιες άδειες με τη χειροκίνητη ροή: έξοδα (CASH_CONTROL) και αγορές (INVENTORY).
  if(!(req.license?.superAdminBypass||(modules.includes("INVENTORY")&&modules.includes("CASH_CONTROL"))))return 0;
  if(!await parametersTableExists(db))return 0;
  const companyId=req.user.companyId;
  const rows=await db.$queryRaw`
    WITH "ruleDraft" AS MATERIALIZED (
      -- 31/12/2026: πρώτα τα πρόχειρα προμηθευτών με κανόνα, μετά το myDATA τους, ώστε να μην ανοίγει το XML όλων.
      SELECT o."id",o."invoiceNumber",s."name" AS "supplierName",s."taxId",
        p."settings"->${RULES}->o."supplierId"->>'category' AS "category",p."settings"->${RULES}->o."supplierId"->>'reason' AS "reason"
      FROM "PurchaseOrder" o
      JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
      JOIN "ManagementParameters" p ON p."companyId"=o."companyId" AND jsonb_typeof(p."settings"->${RULES}->o."supplierId")='object'
      WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT'
        AND o."awaitingInvoice" IS NOT TRUE AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0' AND s."taxId" IS NOT NULL)
    SELECT m."inboxId",o."id" AS "orderId",o."invoiceNumber",m."series",m."documentNumber",m."issueDate",m."mark",
      m."totalNet",m."totalVat",m."totalGross",o."supplierName",o."category",o."reason"
    FROM "ruleDraft" o
    JOIN "MyDataInboundDocument" m ON m."rawPayload"->>'mydataDraftOrderId'=o."id" AND m."companyId"=${companyId} AND m."storeId"=${storeId}
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE i."status"='IN_REVIEW'
      AND m."invoiceType" ~ ${SUPPLIER_EXPENSE_INVOICE_TYPES}
      AND o."taxId"=m."issuerVat"
      AND m."rawPayload"->>'supplierExpenseRuleChecked' IS NULL
      AND COALESCE(m."rawPayload"->>'xml','') !~* ${SELF_PRICING}
    ORDER BY m."fetchedAt",m."id" LIMIT ${limit}`;
  let done=0;
  for(const row of rows){
    let outcome;
    try{outcome=await expenseOne(db,req,storeId,row)}
    catch(cause){if(!(Number(cause?.status)>=400&&Number(cause?.status)<500))continue;outcome={ok:false,reason:"REFUSED"}}
    if(outcome.ok)done++;
    // Μια άρνηση (π.χ. πληρωμένο πρόχειρο, διπλός αριθμός) δεν ξαναδοκιμάζεται· μένει για τον χειριστή.
    await db.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('supplierExpenseRuleChecked',${outcome.ok?"EXPENSE":outcome.reason}::text)
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${row.inboxId}`;
  }
  return done;
}

async function expenseOne(db,req,storeId,row){
  const companyId=req.user.companyId;
  const net=cents(row.totalNet),vat=cents(row.totalVat),gross=cents(row.totalGross);
  const documentDate=dateOnly(row.issueDate);
  if(!(net>0&&gross>0&&vat>=0&&net+vat===gross))return {ok:false,reason:"AMOUNTS"};
  if(!/^\d{4}-\d{2}-\d{2}$/.test(documentDate))return {ok:false,reason:"DATE"};
  const documentNumber=String(row.invoiceNumber||[row.series,row.documentNumber].filter(Boolean).join(" ")||`MARK ${row.mark}`).trim().slice(0,80);
  const label=SUPPLIER_EXPENSE_CATEGORIES[row.category]||SUPPLIER_EXPENSE_CATEGORIES.OTHER;
  const issuer=String(row.supplierName||"Άγνωστος εκδότης").slice(0,100);
  const description=`${issuer} · ${`${label}: ${row.reason}`.slice(0,140)}`;
  const docId=expenseDocumentId(companyId,storeId,`supplier-expense-rule-${row.orderId}`);
  return db.$transaction(async tx=>{
    await lockInvoiceStore(tx,companyId,storeId);
    await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`${companyId}:${storeId}:expense-documents`})) IS NULL) AS locked`;
    const duplicate=await tx.$queryRaw`SELECT 1 FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "sourceType"='MANUAL_EXPENSE'
      AND LOWER(TRIM("documentNumber"))=LOWER(TRIM(${documentNumber})) LIMIT 1`;
    if(duplicate.length)return {ok:false,reason:"DUPLICATE_EXPENSE"};
    // Πρώτα η αρχειοθέτηση με όλους τους ελέγχους της (απόθεμα, πληρωμή, επαναφορά, αναμονή τιμολογίου).
    const archived=await archiveOne(tx,req,{storeId,orderId:row.orderId,reason:`Έξοδο, όχι εμπόρευμα (κανόνας προμηθευτή): ${label}: ${row.reason}`.slice(0,300)});
    if(!archived.ok||archived.idempotent){const e=new Error("refused");e.refusal=archived.reason||"ALREADY";throw e}
    await tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId")
      VALUES (${docId},${companyId},${storeId},'INVOICE',${documentNumber},${new Date(documentDate+"T00:00:00Z")},${net/100},${vat/100},${gross/100},'MANUAL_EXPENSE','APPROVED',${req.user.id})`;
    await tx.$executeRaw`INSERT INTO "PurchaseDocumentLine" ("id","purchaseDocumentId","productId","description","quantity","unit","unitCost","netAmount","vatRate","vatAmount","grossAmount")
      VALUES (${docId+"_line"},${docId},NULL,${description},1,'SERVICE',${net/100},${net/100},${vat/net*100},${vat/100},${gross/100})`;
    const details={documentId:docId,documentNumber,totalNet:net/100,totalVat:vat/100,totalGross:gross/100,stockUpdated:false,orderId:row.orderId,mark:row.mark,rule:"SUPPLIER_EXPENSE_RULE"};
    for(const eventType of ["EXPENSE_DOCUMENT_DRAFT_CREATED","EXPENSE_DOCUMENT_APPROVED"])
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details") VALUES (${crypto.randomUUID()},${companyId},${storeId},${req.user.id},${eventType},${JSON.stringify(details)}::jsonb)`;
    return {ok:true,expenseDocumentId:docId};
  },{timeout:30000}).catch(error=>{if(error?.refusal)return {ok:false,reason:error.refusal};throw error});
}
