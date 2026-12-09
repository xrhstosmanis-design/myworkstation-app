import crypto from "node:crypto";
import {z} from "zod";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {invoiceIssuerName,invoiceSummary} from "../mydata-xml.js";
import {assertCustomerDemoOutboundAllowed,assertCustomerDemoRuntimeClosed} from "../customer-demo-runtime.js";
import {requestAadeBasicRegistry,verifiedAadeIdentity} from "./aade-basic-registry.js";

const identifier=z.string().trim().min(1).max(160);
const previewInput=z.object({storeId:identifier,taxId:z.string().regex(/^\d{9}$/).optional()}).strict();
const commitInput=z.object({storeId:identifier,previewToken:z.string().min(1).max(12000)}).strict();
const purpose="pos-initial-invoice-supplier-v1",eventType="POS_INVOICE_SUPPLIER_LINKED",ttl=5*60*1000;
const proofSchema=z.object({purpose:z.literal(purpose),id:z.string().uuid(),companyId:identifier,storeId:identifier,orderId:identifier,
  operatorId:identifier,employeeId:identifier,sessionId:identifier,role:identifier,expiresAt:z.number().int().positive(),
  version:z.string().regex(/^[a-f0-9]{64}$/),taxId:z.string().regex(/^\d{9}$/),name:z.string().min(1).max(180),
  nameSource:z.enum(["MYDATA","AADE"]),lookupRevision:z.string().max(120).nullable()}).strict();
const fail=(code,message,status=409)=>Object.assign(new Error(message),{code,status});
const denied=()=>fail("POS_INVOICE_SUPPLIER_DENIED","Δεν έχεις ενεργό δικαίωμα δημιουργίας προμηθευτή από πρόχειρο σε αυτό το κατάστημα.",403);
const changed=()=>fail("POS_INVOICE_SUPPLIER_CHANGED","Το πρόχειρο ή η επιβεβαίωση άλλαξε. Άνοιξε ξανά την προεπισκόπηση.");
const raw=(db,sql,...values)=>db.$queryRawUnsafe(sql,...values);
const hash=value=>crypto.createHash("sha256").update(JSON.stringify(value)).digest("hex");
const cleanName=value=>String(value||"").replace(/[\u0000-\u001f\u007f]/g," ").replace(/\s+/g," ").trim().slice(0,180);
const invoiceNumber=value=>String(value||"").trim().replace(/\s+/g,"").toUpperCase();
const activeAt=(row,now)=>Boolean(row?.active&&(!row.startsAt||new Date(row.startsAt)<=now)&&(!row.endsAt||new Date(row.endsAt)>=now));
async function exists(db,table){return Boolean((await raw(db,"SELECT to_regclass(format('%I.%I',current_schema(),$1::text))::text AS name",table))[0]?.name)}

function scope(actor,orderId,storeId){
  if(actor?.tokenType!=="STORE_OPERATOR"||actor.staffAccess===true||!actor.operatorSessionId||!actor.employeeId||!actor.companyId||!actor.storeId||storeId!==actor.storeId||!actor.id||actor.id!==(actor.operatorId||actor.id))throw denied();
  identifier.parse(orderId);assertCustomerDemoRuntimeClosed(actor);
  return {companyId:actor.companyId,storeId,orderId,operatorId:actor.id,employeeId:actor.employeeId,sessionId:actor.operatorSessionId,role:actor.role};
}

// Re-read and hold the actual profile/session rows through the commit. Neither
// a JWT permission snapshot nor a role name can grant this separate action.
export async function authorizePosInvoiceSupplier(tx,actor,s,{now=new Date(),documents=false,correction=false}={}){
  const permission=correction?"correctInvoiceSupplier":"createInvoiceSupplier";
  const deny=correction
    ? ()=>fail("POS_INVOICE_SUPPLIER_CORRECTION_DENIED","Δεν έχεις ενεργό δικαίωμα διόρθωσης προμηθευτή σε αυτό το κατάστημα.",403)
    : denied;
  const [row]=await raw(tx,`SELECT c."displayName",c."role",c."active",e."active" AS "employeeActive",
    s."active" AS "storeActive",co."active" AS "companyActive",co."licenseStatus",co."subscriptionEndsAt",
    os."expiresAt",os."revokedAt",p."posAccess",p."backofficeMenu",p."permissions",
    (NOT COALESCE(p."permissions"?'workforcePosLink',false) OR EXISTS (
      SELECT 1 FROM "WorkforceEmployee" w WHERE w."id"=p."permissions"->'workforcePosLink'->>'employeeId'
      AND w."companyId"=c."companyId" AND w."active" AND (w."baseStoreId"=c."storeId" OR EXISTS (
        SELECT 1 FROM "WorkforceEmployeeStoreAccess" a WHERE a."employeeId"=w."id" AND a."storeId"=c."storeId" AND a."active")))) AS "workforceAllowed"
    FROM "StoreOperatorCredential" c
    JOIN "Employee" e ON e."id"=c."employeeId"
    JOIN "Store" s ON s."id"=c."storeId" AND s."companyId"=c."companyId"
    JOIN "Company" co ON co."id"=c."companyId"
    JOIN "StoreOperatorSession" os ON os."id"=$1 AND os."operatorId"=c."id" AND os."companyId"=c."companyId" AND os."storeId"=c."storeId"
    JOIN "StoreOperatorProfile" p ON p."employeeId"=c."employeeId" AND p."storeId"=c."storeId" AND p."companyId"=c."companyId"
    WHERE c."id"=$2 AND c."employeeId"=$3 AND c."companyId"=$4 AND c."storeId"=$5
    FOR SHARE OF c,e,s,co,os,p`,s.sessionId,s.operatorId,s.employeeId,s.companyId,s.storeId);
  if(!row||!row.active||!row.employeeActive||!row.storeActive||!row.companyActive||!row.expiresAt||new Date(row.expiresAt)<=now||row.revokedAt||row.role!==s.role||row.posAccess===false||row.workforceAllowed===false||row.backofficeMenu?.orders!==true||row.permissions?.[permission]!==true)throw deny();
  if(["EXPIRED","SUSPENDED"].includes(row.licenseStatus)||row.subscriptionEndsAt&&new Date(row.subscriptionEndsAt)<now)throw deny();
  const modules=await raw(tx,`SELECT "moduleKey","active","startsAt","endsAt" FROM "CompanyModule" WHERE "companyId"=$1 AND "moduleKey" IN ('INVENTORY','DOCUMENTS') FOR SHARE`,s.companyId);
  const inventory=modules.find(m=>m.moduleKey==="INVENTORY"),documentModule=modules.find(m=>m.moduleKey==="DOCUMENTS");
  const [override]=await raw(tx,`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "companyId"=$1 AND "storeId"=$2 AND "moduleKey"='INVENTORY' FOR SHARE`,s.companyId,s.storeId);
  if(!activeAt(inventory,now)||override&&!activeAt(override,now)||documents&&!activeAt(documentModule,now))throw deny();
  if(actor.terminalId){
    const terminals=await raw(tx,`SELECT "id" FROM "StoreInstallationTerminal" WHERE "id"=$1 AND "storeId"=$2 AND "companyId"=$3 AND "terminalPos"=$4 AND "active"=true FOR SHARE`,actor.terminalId,s.storeId,s.companyId,actor.terminalPos);
    if(terminals.length!==1)throw deny();
  }
  return row.displayName||actor.fullName||"Χειριστής POS";
}

async function orderRow(tx,s){
  const [order]=await raw(tx,`SELECT * FROM "PurchaseOrder" WHERE "id"=$1 AND "companyId"=$2 AND "storeId"=$3 FOR UPDATE`,s.orderId,s.companyId,s.storeId);
  if(!order)throw fail("POS_INVOICE_DRAFT_NOT_FOUND","Δεν βρέθηκε το πρόχειρο στο κατάστημά σου.",404);
  return order;
}

// A manual order has no original document. An OCR order must own exactly one
// original DRAFT. Shared/merged, paid and posted associations stay with their
// existing BackOffice correction owner and are deliberately not admitted here.
async function initialDraft(tx,s,order,{linkedSupplierId=null}={}){
  if(order.status!=="NEW"||order.supplierId!==linkedSupplierId||Number(order.reopenVersion||0)!==0||order.awaitingInvoice||order.finalizedAt||order.invoicedAt)throw fail("POS_INVOICE_DRAFT_NOT_INITIAL","Η ενέργεια αφορά μόνο νέο πρόχειρο χωρίς προμηθευτή, πληρωμή ή οριστικοποίηση.");
  const manual=order.sourceType==null&&order.sourceDocumentId==null;
  if(!manual&&(order.sourceType!=="POS_OCR_DRAFT"||!order.sourceDocumentId||order.sourceDocumentId===order.id))throw changed();
  const docs=await raw(tx,`SELECT * FROM "PurchaseDocument" WHERE "companyId"=$1 AND ("id"=$2 OR "id"=$3 OR "purchaseOrderId"=$2) ORDER BY "id" FOR UPDATE`,s.companyId,s.orderId,order.sourceDocumentId);
  const source=docs[0]||null;
  if(manual?docs.length!==0:docs.length!==1||source.id!==order.sourceDocumentId||source.companyId!==s.companyId||source.storeId!==s.storeId||source.purchaseOrderId!==s.orderId||source.sourceType!=="POS_OCR_DRAFT"||source.status!=="DRAFT"||source.supplierId!==linkedSupplierId||source.documentType!=="INVOICE"||invoiceNumber(source.documentNumber)!==invoiceNumber(order.invoiceNumber))throw changed();
  if(source&&(source.paymentTransactionId||source.settlementMode&&!['CREDIT','UNPAID'].includes(source.settlementMode)))throw fail("POS_INVOICE_DRAFT_PAID","Το πρόχειρο έχει σύνδεση πληρωμής ή διακανονισμού και χρειάζεται έλεγχο από το BackOffice.");
  const ids=[s.orderId,...docs.map(d=>d.id)];
  if(source&&(await raw(tx,`SELECT "id" FROM "PurchaseOrder" WHERE "sourceDocumentId"=$1 AND "id"<>$2 LIMIT 1`,source.id,s.orderId)).length)throw changed();
  if(await exists(tx,"InvoiceDraftAlias")&&(await raw(tx,`SELECT "aliasOrderId" FROM "InvoiceDraftAlias" WHERE "aliasOrderId"=ANY($1::text[]) OR "canonicalOrderId"=ANY($1::text[]) OR "aliasDocumentId"=ANY($1::text[]) OR "canonicalDocumentId"=ANY($1::text[]) LIMIT 1`,ids)).length)throw changed();
  for(const [table,column] of [["SupplierPaymentAllocation","purchaseDocumentId"],["PurchaseDocumentAdjustment","purchaseDocumentId"],["PurchaseOrderPosting","orderId"]]){
    if(await exists(tx,table)&&(await raw(tx,`SELECT 1 FROM "${table}" WHERE "companyId"=$1 AND "${column}"=ANY($2::text[]) LIMIT 1`,s.companyId,ids)).length)throw changed();
  }
  if(await exists(tx,"InvoiceStockPosting")&&(await raw(tx,`SELECT 1 FROM "InvoiceStockPosting" WHERE "companyId"=$1 AND ("orderId"=$2 OR "sourceDocumentId"=ANY($3::text[]) OR "postedDocumentId"=ANY($3::text[])) LIMIT 1`,s.companyId,s.orderId,ids)).length)throw changed();
  if(await exists(tx,"StoreTransaction")&&(await raw(tx,`SELECT "id" FROM "StoreTransaction" WHERE "companyId"=$1 AND "attachmentFilename"=ANY($2::text[]) LIMIT 1`,s.companyId,ids)).length)throw fail("POS_INVOICE_DRAFT_PAID","Υπάρχει συνδεδεμένη οικονομική εγγραφή. Χρειάζεται έλεγχος από το BackOffice.");
  let inbound=null;
  if(await exists(tx,"MyDataInboundDocument")){
    const rows=await raw(tx,`SELECT "id","issuerVat","rawPayload"->>'xml' AS "xml","rawPayload"->>'mydataDraftOrderId' AS "orderId","rawPayload"->>'mydataDraftDocumentId' AS "documentId" FROM "MyDataInboundDocument" WHERE "companyId"=$1 AND "storeId"=$2 AND ("rawPayload"->>'mydataDraftOrderId'=$3 OR "rawPayload"->>'mydataDraftDocumentId'=$4) ORDER BY "id" LIMIT 2 FOR SHARE`,s.companyId,s.storeId,s.orderId,order.sourceDocumentId);
    if(rows.length>1)throw changed();
    inbound=rows[0]||null;
  }
  if(inbound&&(manual||inbound.orderId!==s.orderId||inbound.documentId!==source.id||!/^\d{9}$/.test(inbound.issuerVat||"")||invoiceSummary(inbound.xml).issuerVat!==inbound.issuerVat))throw fail("POS_INVOICE_ISSUER_UNVERIFIED","Δεν συμφωνεί η ταυτότητα του εκδότη με το πρωτότυπο myDATA.");
  if(!inbound&&/^myDATA\s*•\s*MARK\b/i.test(order.description||""))throw fail("POS_INVOICE_ISSUER_UNVERIFIED","Δεν επιβεβαιώθηκε το πρωτότυπο myDATA του προχείρου.");
  return {order,source,inbound,version:hash({order,source,inbound})};
}

// Reuse the initial-draft and source-identity checks for POS correction.
export async function authorizePosInvoiceSupplierCorrection(tx,actor,orderId,storeId,{documents=false}={}){
  const s=scope(actor,orderId,storeId);
  return authorizePosInvoiceSupplier(tx,actor,s,{correction:true,documents});
}

export async function verifyPosInvoiceSupplierCorrectionDraft(tx,actor,order,target){
  const s=scope(actor,order.id,order.storeId);
  if(!order.supplierId||order.sourceType!=="POS_OCR_DRAFT")throw changed();
  const current=await initialDraft(tx,s,order,{linkedSupplierId:order.supplierId});
  if(current.inbound&&current.inbound.issuerVat!==String(target.taxId).trim())
    throw fail("POS_INVOICE_ISSUER_MISMATCH","Ο προμηθευτής πρέπει να έχει το ΑΦΜ του εκδότη από το πρωτότυπο myDATA.",400);
}

export async function lookupPosInvoiceSupplierCorrection(db,actor,orderId,storeId,taxId){
  const s=scope(actor,orderId,storeId);
  const proof=await officialLookup(db,s,taxId);
  return {taxId:proof.taxId,name:proof.name};
}

async function supplierByTaxId(tx,companyId,taxId){
  const rows=await raw(tx,`SELECT "id","name","taxId","active" FROM "Supplier" WHERE "companyId"=$1 AND regexp_replace(COALESCE("taxId",''),'[^0-9]','','g')=$2 ORDER BY "id" LIMIT 2 FOR SHARE`,companyId,taxId);
  if(rows.length>1)throw fail("SUPPLIER_AFM_AMBIGUOUS","Υπάρχουν πολλοί προμηθευτές με αυτό το ΑΦΜ. Χρειάζεται έλεγχος από το BackOffice.");
  if(rows[0]&&!rows[0].active)throw fail("SUPPLIER_INACTIVE","Ο προμηθευτής με αυτό το ΑΦΜ είναι ανενεργός. Χρειάζεται έλεγχος από το BackOffice.");
  return rows[0]?{id:rows[0].id,name:rows[0].name,taxId}:null;
}

const signature=(content,secret)=>crypto.createHmac("sha256",secret+":"+purpose).update(content).digest("base64url");
function signProof(payload,secret){
  if(typeof secret!=="string"||secret.length<16)throw fail("POS_INVOICE_SUPPLIER_UNAVAILABLE","Η ασφαλής επιβεβαίωση δεν είναι διαθέσιμη.",503);
  const content=Buffer.from(JSON.stringify(proofSchema.parse(payload))).toString("base64url");return content+"."+signature(content,secret);
}
function readProof(token,s,secret,now){
  try{
    if(typeof secret!=="string"||secret.length<16)throw changed();
    const parts=token.split(".");if(parts.length!==2||parts.some(p=>!/^[-_A-Za-z0-9]+$/.test(p)))throw changed();
    const a=Buffer.from(signature(parts[0],secret)),b=Buffer.from(parts[1]);
    if(a.length!==b.length||!crypto.timingSafeEqual(a,b))throw changed();
    const p=proofSchema.parse(JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8")));
    if(p.expiresAt<=now||p.expiresAt>now+ttl||Object.keys(s).some(key=>s[key]!==p[key]))throw changed();
    return p;
  }catch{throw changed()}
}

export async function lookupVerifiedStoreInvoiceIssuer(db,s,taxId){
  assertCustomerDemoOutboundAllowed(s);
  if(!await exists(db,"StoreIntegrationCredential"))throw fail("POS_INVOICE_AADE_NOT_CONFIGURED","Δεν έχει ενεργοποιηθεί η αναζήτηση ΑΦΜ της ΑΑΔΕ για το κατάστημα.");
  const [configured]=await raw(db,`SELECT "credentialsEnc","enabled","providerName","environment","updatedAt" FROM "StoreIntegrationCredential" WHERE "companyId"=$1 AND "storeId"=$2 AND "kind"='VAT_LOOKUP'`,s.companyId,s.storeId);
  if(!configured?.enabled||configured.providerName!=="AADE"||configured.environment!=="PRODUCTION")throw fail("POS_INVOICE_AADE_NOT_CONFIGURED","Δεν έχει ενεργοποιηθεί η αναζήτηση ΑΦΜ της ΑΑΔΕ για το κατάστημα.");
  const [company]=await raw(db,`SELECT "taxId" FROM "Company" WHERE "id"=$1`,s.companyId);
  const calledBy=String(company?.taxId||"").toUpperCase().replace(/^EL/,"").replace(/\D/g,"");
  if(!/^\d{9}$/.test(calledBy))throw fail("POS_INVOICE_AADE_NOT_CONFIGURED","Χρειάζεται έγκυρο ΑΦΜ της εταιρείας για την αναζήτηση ΑΑΔΕ.");
  const {decryptStoreIntegrationCredentials}=await import("../routes/platform-store-integrations.js");
  let response;
  try{response=await requestAadeBasicRegistry({credentials:decryptStoreIntegrationCredentials(configured.credentialsEnc),calledBy,taxId})}
  catch{throw fail("POS_INVOICE_AADE_FAILED","Η ΑΑΔΕ δεν επιβεβαίωσε την επωνυμία. Δεν άλλαξαν στοιχεία. Δοκίμασε ξανά.",502)}
  const verified=verifiedAadeIdentity(response,taxId);
  return {taxId,name:cleanName(verified.name),revision:new Date(configured.updatedAt).toISOString()};
}

async function lookupStillActive(tx,s,proof){
  if(proof.nameSource!=="AADE")return;
  const [row]=await raw(tx,`SELECT "enabled","providerName","environment","updatedAt" FROM "StoreIntegrationCredential" WHERE "companyId"=$1 AND "storeId"=$2 AND "kind"='VAT_LOOKUP' FOR SHARE`,s.companyId,s.storeId);
  if(!row?.enabled||row.providerName!=="AADE"||row.environment!=="PRODUCTION"||new Date(row.updatedAt).toISOString()!==proof.lookupRevision)throw changed();
}

export async function previewPosInvoiceSupplier(db,actor,orderId,input,{secret=process.env.JWT_SECRET,now=()=>new Date(),lookup=lookupVerifiedStoreInvoiceIssuer}={}){
  const body=previewInput.parse(input),s=scope(actor,orderId,body.storeId);
  const checked=await db.$transaction(async tx=>{
    await lockInvoiceStore(tx,s.companyId,s.storeId);
    await authorizePosInvoiceSupplier(tx,actor,s,{now:now()});
    return initialDraft(tx,s,await orderRow(tx,s));
  });
  const fixedTaxId=checked.inbound?.issuerVat||null;
  if(fixedTaxId&&body.taxId&&body.taxId!==fixedTaxId)throw fail("POS_INVOICE_ISSUER_MISMATCH","Το ΑΦΜ του εκδότη προκύπτει από το myDATA και δεν αλλάζει.",400);
  const taxId=fixedTaxId||body.taxId;
  const base={eligible:true,needsTaxId:!taxId,taxIdFixed:Boolean(fixedTaxId),orderId,storeId:s.storeId};
  if(!taxId)return {...base,issuer:null,existingSupplier:null,previewToken:null};
  let name=cleanName(checked.inbound&&invoiceIssuerName(checked.inbound.xml)),nameSource="MYDATA",lookupRevision=null;
  if(!name){
    await db.$transaction(tx=>authorizePosInvoiceSupplier(tx,actor,s,{now:now(),documents:true}));
    // The external read intentionally runs without invoice, profile or row locks.
    const verified=await lookup(db,s,taxId);
    if(verified?.taxId!==taxId||!cleanName(verified.name)||!verified.revision)throw fail("POS_INVOICE_AADE_FAILED","Δεν επιβεβαιώθηκε η επωνυμία του προμηθευτή.",422);
    name=cleanName(verified.name);nameSource="AADE";lookupRevision=verified.revision;
  }
  return db.$transaction(async tx=>{
    await lockInvoiceStore(tx,s.companyId,s.storeId);
    await authorizePosInvoiceSupplier(tx,actor,s,{now:now(),documents:nameSource==="AADE"});
    const current=await initialDraft(tx,s,await orderRow(tx,s));if(current.version!==checked.version)throw changed();
    const existingSupplier=await supplierByTaxId(tx,s.companyId,taxId);
    const proof={purpose,id:crypto.randomUUID(),...s,expiresAt:+now()+ttl,version:current.version,taxId,name,nameSource,lookupRevision};
    await lookupStillActive(tx,s,proof);
    return {...base,issuer:{taxId,name,nameSource},existingSupplier,previewToken:signProof(proof,secret)};
  });
}

export async function commitPosInvoiceSupplier(db,actor,orderId,input,{secret=process.env.JWT_SECRET,now=()=>new Date()}={}){
  const body=commitInput.parse(input),s=scope(actor,orderId,body.storeId),proof=readProof(body.previewToken,s,secret,+now());
  return db.$transaction(async tx=>{
    await lockInvoiceStore(tx,s.companyId,s.storeId);
    const actorName=await authorizePosInvoiceSupplier(tx,actor,s,{now:now(),documents:proof.nameSource==="AADE"});
    const order=await orderRow(tx,s);
    const [prior]=await raw(tx,`SELECT "details" FROM "StoreOperatorAudit" WHERE "companyId"=$1 AND "storeId"=$2 AND "operatorId"=$3 AND "eventType"=$4 AND "details"->>'previewId'=$5 AND "details"->>'orderId'=$6 AND "details"->>'sessionId'=$7 LIMIT 1`,s.companyId,s.storeId,s.operatorId,eventType,proof.id,s.orderId,s.sessionId);
    if(prior){
      const currentSupplier=await supplierByTaxId(tx,s.companyId,proof.taxId);
      if(order.supplierId!==prior.details?.supplier?.id||currentSupplier?.id!==order.supplierId)throw changed();
      const current=await initialDraft(tx,s,order,{linkedSupplierId:currentSupplier.id});
      if((current.source?.id||null)!==prior.details.sourceDocumentId)throw changed();
      return {...prior.details.result,supplier:currentSupplier,replay:true};
    }
    const current=await initialDraft(tx,s,order);if(current.version!==proof.version)throw changed();
    if(current.inbound&&current.inbound.issuerVat!==proof.taxId)throw changed();
    await lookupStillActive(tx,s,proof);
    // Same normalized AFM lock as the existing verified staff creator.
    await raw(tx,"SELECT (pg_advisory_xact_lock(hashtext($1)) IS NULL) AS locked",`invoice-issuer-supplier:${s.companyId}:${proof.taxId}`);
    let supplier=await supplierByTaxId(tx,s.companyId,proof.taxId),created=false;
    if(!supplier){
      [supplier]=await raw(tx,`INSERT INTO "Supplier" ("id","companyId","name","taxId") VALUES ($1,$2,$3,$4) ON CONFLICT ("companyId","taxId") WHERE "taxId" IS NOT NULL DO NOTHING RETURNING "id","name","taxId"`,crypto.randomUUID(),s.companyId,proof.name,proof.taxId);
      created=Boolean(supplier);if(!supplier)supplier=await supplierByTaxId(tx,s.companyId,proof.taxId);if(!supplier)throw changed();
    }
    const number=invoiceNumber(order.invoiceNumber),ids=[order.id,...(current.source?[current.source.id]:[])];
    if(number&&(await raw(tx,`SELECT "id" FROM "PurchaseOrder" WHERE "companyId"=$1 AND "supplierId"=$2 AND "id"<>$3 AND "status" IN ('NEW','FINAL','INVOICED') AND UPPER(REGEXP_REPLACE(TRIM(COALESCE("invoiceNumber",'')),'\\s+','','g'))=$4 UNION ALL SELECT "id" FROM "PurchaseDocument" WHERE "companyId"=$1 AND "supplierId"=$2 AND NOT ("id"=ANY($5::text[])) AND "status" IN ('DRAFT','APPROVED') AND UPPER(REGEXP_REPLACE(TRIM(COALESCE("documentNumber",'')),'\\s+','','g'))=$4 LIMIT 1`,s.companyId,supplier.id,s.orderId,number,ids)).length)throw fail("POS_INVOICE_SUPPLIER_DUPLICATE","Υπάρχει άλλο παραστατικό του προμηθευτή με αυτόν τον αριθμό. Χρειάζεται έλεγχος διπλών.");
    const updated=await tx.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "supplierId"=$1,"updatedByName"=$2,"updatedAt"=NOW() WHERE "id"=$3 AND "companyId"=$4 AND "storeId"=$5 AND "supplierId" IS NULL AND "status"='NEW' AND COALESCE("reopenVersion",0)=0`,supplier.id,actorName,s.orderId,s.companyId,s.storeId);
    if(updated!==1)throw changed();
    if(current.source){
      const linked=await tx.$executeRawUnsafe(`UPDATE "PurchaseDocument" SET "supplierId"=$1,"updatedAt"=NOW() WHERE "id"=$2 AND "companyId"=$3 AND "storeId"=$4 AND "purchaseOrderId"=$5 AND "supplierId" IS NULL AND "status"='DRAFT' AND "paymentTransactionId" IS NULL`,supplier.id,current.source.id,s.companyId,s.storeId,s.orderId);
      if(linked!==1)throw changed();
    }
    const result={created,linked:true,replay:false};
    await tx.$executeRawUnsafe(`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES ($1,$2,$3,$4,$4,$5,$6::jsonb)`,crypto.randomUUID(),s.companyId,s.storeId,s.operatorId,eventType,JSON.stringify({orderId:s.orderId,sourceDocumentId:current.source?.id||null,sourceId:current.inbound?.id||null,previewId:proof.id,sessionId:s.sessionId,supplier,result,nameSource:proof.nameSource,paymentChanged:false,stockChanged:false}));
    return {supplier,...result};
  },{maxWait:5000,timeout:15000});
}
