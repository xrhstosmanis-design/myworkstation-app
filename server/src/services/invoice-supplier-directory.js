import crypto from "node:crypto";
import {z} from "zod";
import {lockInvoiceStore} from "../lib/invoice-common-draft.js";
import {invoiceIssuerName,invoiceSummary} from "../mydata-xml.js";
import {requireStaffAction,requireStaffGrant,staffError} from "./backoffice-staff-access.js";

import {lookupVerifiedStoreInvoiceIssuer} from "./pos-invoice-supplier.js";

const issuerSupplierBody=z.object({storeId:z.string().min(1).max(160),official:z.literal(true).optional()}).strict();

export async function findInvoiceSupplier(db,companyId,taxId,{includeInactive=false}={}){
  const rows=await db.$queryRaw`
    SELECT "id","name","taxId","active" FROM "Supplier"
    WHERE "companyId"=${companyId} AND (${includeInactive} OR "active"=true)
      AND regexp_replace(COALESCE("taxId",''),'[^0-9]','','g')=${taxId}
    ORDER BY "id" LIMIT 2`;
  if(rows.length>1)throw staffError(409,"SUPPLIER_AFM_AMBIGUOUS","Βρέθηκαν πολλοί προμηθευτές με αυτό το ΑΦΜ. Χρειάζεται έλεγχος της καρτέλας.");
  const row=rows[0];
  if(row&&!row.active)throw staffError(409,"SUPPLIER_INACTIVE","Υπάρχει ανενεργός προμηθευτής με αυτό το ΑΦΜ.");
  return row?{id:row.id,name:row.name,taxId:row.taxId}:null;
}

async function readIssuer(tx,{companyId,storeId,orderId}){
  const source=await tx.$queryRaw`
      SELECT m."id" AS "sourceId",m."issuerVat",m."rawPayload"->>'xml' AS "xml"
      FROM "PurchaseOrder" o JOIN "MyDataInboundDocument" m
        ON m."companyId"=o."companyId" AND m."storeId"=o."storeId"
        AND m."rawPayload"->>'mydataDraftOrderId'=o."id"
      WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}
        AND o."sourceType"='POS_OCR_DRAFT' AND o."status"='NEW'
        AND o."supplierId" IS NULL AND COALESCE(o."reopenVersion",0)=0
      ORDER BY m."id" LIMIT 2 FOR UPDATE OF o,m`;
  if(source.length!==1)throw staffError(409,"INVOICE_ISSUER_NOT_VERIFIED","Χρειάζεται ένα επιβεβαιωμένο myDATA πρωτότυπο για το συγκεκριμένο πρόχειρο.");
  const taxId=String(source[0].issuerVat||"");
  if(!/^\d{9}$/.test(taxId)||invoiceSummary(source[0].xml).issuerVat!==taxId)
    throw staffError(409,"INVOICE_ISSUER_NOT_VERIFIED","Δεν επιβεβαιώθηκε το ΑΦΜ του εκδότη από το myDATA.");
  return {...source[0],taxId,name:invoiceIssuerName(source[0].xml)?.slice(0,180)};
}

export async function createInvoiceIssuerSupplier(db,req,orderId,rawBody,{verify=requireStaffAction,verifyGrant=requireStaffGrant,lookup=lookupVerifiedStoreInvoiceIssuer}={}){
  const {storeId,official}=issuerSupplierBody.parse(rawBody);
  const {companyId,id:actorId}=req.user;
  if(req.user.staffAccess!==true||req.user.storeId!==storeId)throw staffError();
  const scope={companyId,storeId,orderId};
  const verifiedSource=async tx=>{
    await verify(tx,req,storeId,"invoices.supplier-create");
    if(official)await verifyGrant(tx,req.user,storeId,"invoices.supplier-lookup-official");
    await lockInvoiceStore(tx,companyId,storeId);
    return readIssuer(tx,scope);
  };
  const lookupSource=official?await db.$transaction(verifiedSource):null;
  const verified=lookupSource?await lookup(db,scope,lookupSource.taxId):null;
  return db.$transaction(async tx=>{
    const source=await verifiedSource(tx);
    const {taxId}=source;
    if(official&&(lookupSource.sourceId!==source.sourceId||lookupSource.xml!==source.xml||verified?.taxId!==taxId))
      throw staffError(409,"INVOICE_ISSUER_NOT_VERIFIED","Το συνδεδεμένο myDATA ή το επιβεβαιωμένο ΑΦΜ άλλαξε.");
    const name=official?verified.name?.trim().slice(0,180):source.name;
    if(!name)throw staffError(409,"INVOICE_ISSUER_NOT_VERIFIED","Δεν επιβεβαιώθηκε η επωνυμία του εκδότη.");
    await tx.$queryRaw`SELECT (pg_advisory_xact_lock(hashtext(${`invoice-issuer-supplier:${companyId}:${taxId}`})) IS NULL) AS "locked"`;
    const existing=await findInvoiceSupplier(tx,companyId,taxId,{includeInactive:true});
    if(existing)return {...existing,created:false};
    const [supplier]=await tx.$queryRaw`
      INSERT INTO "Supplier" ("id","companyId","name","taxId")
      VALUES (${crypto.randomUUID()},${companyId},${name},${taxId})
      ON CONFLICT ("companyId","taxId") WHERE "taxId" IS NOT NULL DO NOTHING
      RETURNING "id","name","taxId"`;
    if(!supplier){
      const concurrent=await findInvoiceSupplier(tx,companyId,taxId,{includeInactive:true});
      if(!concurrent)throw staffError(409,"SUPPLIER_AFM_CHANGED","Ο προμηθευτής άλλαξε. Δοκίμασε ξανά.");
      return {...concurrent,created:false};
    }
    await tx.$executeRaw`
      INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","actorId","eventType","details")
      VALUES (${crypto.randomUUID()},${companyId},${storeId},${actorId},'INVOICE_ISSUER_SUPPLIER_CREATED',
        ${JSON.stringify({orderId,sourceId:source.sourceId,supplierId:supplier.id,...(official?{nameSource:"AADE"}:{})})}::jsonb)`;
    return {...supplier,created:true};
  });
}
