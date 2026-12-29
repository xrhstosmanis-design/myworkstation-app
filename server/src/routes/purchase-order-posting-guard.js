import {requireStaffOrderAction} from '../services/backoffice-staff-access.js';
import {invoiceShelfLabelReason,saveInvoiceShelfLabels,readInvoiceCreatedProductIds} from "../services/invoice-shelf-labels.js";
import {recordSupplierPurchaseChanges} from "../services/purchase-cost-increase-event.js";
import {applyPackStockCorrectionInTransaction} from "./purchase-order-unresolved-guard.js";
import {requireStaffAction} from '../services/backoffice-staff-access.js';
import {assertReopenedIdentity,reuseReopenedPurchaseDocument} from "../services/purchase-order-reopen.js";
import {ensureInvoiceCommonDraftSchema,lockInvoiceStore,assertInvoiceStockAvailable,recordInvoiceStockPosting,productIdsWithNewerPurchase} from "../lib/invoice-common-draft.js";
import {assertMeasuredPurchasePosting} from "../lib/assistant-measured-purchase-line.js";
import crypto from "crypto";
import {Router} from "express";
import {prisma} from "../prisma.js";

const router=Router();
const roles=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const id=()=>crypto.randomUUID();
const n=value=>Number(value||0);
const normalizeDocumentNumber=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");

let schemaPromise;
async function ensureSchema(){
  if(!schemaPromise){
    schemaPromise=(async()=>{
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "PurchaseOrderPosting" (
        "orderId" TEXT PRIMARY KEY,
        "companyId" TEXT NOT NULL,
        "supplierId" TEXT,
        "documentFingerprint" TEXT,
        "purchaseDocumentId" TEXT,
        "postedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "postedByUserId" TEXT,
        "postedByName" TEXT,
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PurchaseOrderPosting_company_idx" ON "PurchaseOrderPosting" ("companyId","postedAt" DESC)`);
      await prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PurchaseOrderPosting_fingerprint_key" ON "PurchaseOrderPosting" ("companyId","documentFingerprint") WHERE "documentFingerprint" IS NOT NULL`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoiceStockExclusionEmail" (
        "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "orderId" TEXT NOT NULL,
        "reopenVersion" INTEGER NOT NULL, "payload" JSONB NOT NULL,
        "attempts" INTEGER NOT NULL DEFAULT 0, "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        "sentAt" TIMESTAMPTZ, PRIMARY KEY ("companyId","storeId","orderId","reopenVersion")
      )`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "StoreOperatorAudit" ("id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"operatorId" TEXT,"actorId" TEXT NOT NULL,"eventType" TEXT NOT NULL,"details" JSONB NOT NULL DEFAULT '{}'::jsonb,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "SupplierProductLink" (
        "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"supplierId" TEXT NOT NULL,"productId" TEXT NOT NULL,
        "supplierCode" TEXT,"active" BOOLEAN NOT NULL DEFAULT true,"source" TEXT NOT NULL DEFAULT 'MANUAL',
        "updatedBy" TEXT,"updatedByName" TEXT,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE("companyId","supplierId","productId"))`);
    })().catch(error=>{schemaPromise=undefined;throw error});
  }
  return schemaPromise;
}

function fingerprint(companyId,supplierId,documentNumber){
  const normalized=normalizeDocumentNumber(documentNumber);
  if(!supplierId||!normalized)return null;
  return crypto.createHash("sha256").update(`${companyId}|${supplierId}|${normalized}`).digest("hex");
}

async function duplicateDetails(tx,{companyId,supplierId,documentNumber,orderId=null,sourceDocumentId=null}){
  const normalized=normalizeDocumentNumber(documentNumber);
  if(!supplierId||!normalized)return null;
  const excludedOrderId=orderId||"";
  const [supplier]=await tx.$queryRaw`SELECT REGEXP_REPLACE(COALESCE("taxId",''),'[^0-9]','','g') AS "taxId"
    FROM "Supplier" WHERE "companyId"=${companyId} AND "id"=${supplierId}`;
  const supplierTaxId=supplier?.taxId||"";
  const orderRows=await tx.$queryRaw`
    SELECT o."id",o."invoiceNumber",o."status",o."createdAt",s."name" AS "supplierName",st."name" AS "storeName"
    FROM "PurchaseOrder" o
    LEFT JOIN "Supplier" s ON s."id"=o."supplierId"
    LEFT JOIN "Store" st ON st."id"=o."storeId"
    WHERE o."companyId"=${companyId}
      AND (o."supplierId"=${supplierId} OR (${supplierTaxId}<>'' AND s."companyId"=${companyId}
        AND REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${supplierTaxId}))
      AND (${excludedOrderId}='' OR o."id"<>${excludedOrderId})
      AND o."status" IN ('NEW','FINAL','INVOICED')
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(o."invoiceNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY CASE o."status" WHEN 'INVOICED' THEN 1 WHEN 'FINAL' THEN 2 ELSE 3 END,o."updatedAt" DESC LIMIT 1`;
  if(orderRows[0])return {source:"PURCHASE_ORDER",...orderRows[0]};

  const docRows=await tx.$queryRaw`
    SELECT d."id",d."documentNumber" AS "invoiceNumber",d."status",d."documentDate" AS "createdAt",s."name" AS "supplierName",st."name" AS "storeName"
    FROM "PurchaseDocument" d
    LEFT JOIN "Supplier" s ON s."id"=d."supplierId"
    LEFT JOIN "Store" st ON st."id"=d."storeId"
    WHERE d."companyId"=${companyId}
      AND (d."supplierId"=${supplierId} OR (${supplierTaxId}<>'' AND s."companyId"=${companyId}
        AND REGEXP_REPLACE(COALESCE(s."taxId",''),'[^0-9]','','g')=${supplierTaxId}))
      AND d."id"<>${excludedOrderId}
      AND d."id"<>${sourceDocumentId||""}
      AND d."status"='APPROVED'
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(d."documentNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY d."documentDate" DESC LIMIT 1`;
  if(docRows[0])return {source:"PURCHASE_DOCUMENT",...docRows[0]};
  return null;
}

router.use(async(req,res,next)=>{try{await ensureSchema();await ensureInvoiceCommonDraftSchema(prisma);next()}catch(error){next(error)}});

router.post("/",async(req,res,next)=>{
  try{
    if(!(req.user?.staffAccess===true&&req.staffGrant?.capability==='invoices.approve')&&!req.posPurchaseOrderAccess&&(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role)))return next();
    const supplierId=req.body?.supplierId||null;
    const invoiceNumber=req.body?.invoiceNumber||null;
    if(!supplierId||!normalizeDocumentNumber(invoiceNumber))return next();
    const duplicate=await prisma.$transaction(tx=>duplicateDetails(tx,{companyId:req.user.companyId,supplierId,documentNumber:invoiceNumber}));
    if(!duplicate)return next();
    return res.status(409).json({
      error:`Το παραστατικό ${invoiceNumber} υπάρχει ήδη${duplicate.storeName?` στο ${duplicate.storeName}`:""} (${duplicate.status||"καταχωρημένο"}). Δεν δημιουργήθηκε νέα παραγγελία.`,
      duplicate
    });
  }catch(error){next(error)}
});

router.delete("/:orderId",async(req,res,next)=>{
  try{
    const delegated=req.user?.staffAccess===true&&req.staffGrant?.capability==='invoices.delete-draft';
    if(req.user?.tokenType==="STORE_OPERATOR"||!delegated&&!roles.has(req.user?.role))return res.status(403).json({error:"Δεν έχεις δικαίωμα διαγραφής παραγγελίας."});
    const companyId=req.user.companyId;
    const result=await prisma.$transaction(async tx=>{
      if(delegated)await requireStaffOrderAction(tx,req,req.params.orderId,'invoices.delete-draft');
      const rows=await tx.$queryRaw`
        SELECT o."id",o."status",o."invoiceNumber",o."storeId",o."supplierId",o."sourceType",o."sourceDocumentId",
          o."description",s."name" AS "supplierName",st."name" AS "storeName"
        FROM "PurchaseOrder" o
        LEFT JOIN "Supplier" s ON s."id"=o."supplierId" AND s."companyId"=o."companyId"
        LEFT JOIN "Store" st ON st."id"=o."storeId" AND st."companyId"=o."companyId"
        WHERE o."id"=${req.params.orderId} AND o."companyId"=${companyId}
        FOR UPDATE OF o`;
      const found=rows[0];
      if(!found){const error=new Error("Δεν βρέθηκε η παραγγελία.");error.status=404;throw error}
      if(found.status!=="NEW"){
        const error=new Error("Διαγράφονται μόνο πρόχειρες / Νέες παραγγελίες. Η Οριστική ή Τιμολογημένη παραγγελία χρειάζεται ακύρωση/αντιστροφή.");
        error.status=409;
        throw error;
      }
      const posting=await tx.$queryRaw`SELECT "orderId" FROM "PurchaseOrderPosting" WHERE "orderId"=${found.id} LIMIT 1`;
      if(posting[0]){
        const error=new Error("Η παραγγελία έχει ήδη επηρεάσει την αποθήκη και δεν μπορεί να διαγραφεί.");
        error.status=409;
        throw error;
      }
      const totals=(await tx.$queryRaw`SELECT COUNT("id")::int AS "lineCount",COALESCE(SUM("netAmount"),0) AS "totalNet",COALESCE(SUM("grossAmount"),0) AS "totalGross" FROM "PurchaseOrderLine" WHERE "orderId"=${found.id}`)[0]||{};
      let linkedDocument=null,preservedPaymentTransactionId=null;
      {
        const documents=await tx.$queryRaw`SELECT "id","status","paymentTransactionId" FROM "PurchaseDocument" WHERE "companyId"=${companyId} AND "storeId"=${found.storeId} AND ("id"=${found.sourceDocumentId||null} OR "purchaseOrderId"=${found.id}) FOR UPDATE`;
        if(documents.length>1)throw Object.assign(new Error("Βρέθηκαν πολλαπλά συνδεδεμένα παραστατικά. Χρειάζεται έλεγχος πριν από τη διαγραφή."),{status:409});
        linkedDocument=documents[0]||null;
        if(linkedDocument?.status&&linkedDocument.status!=="DRAFT"){
          const error=new Error("Το συνδεδεμένο παραστατικό δεν είναι πλέον πρόχειρο και δεν μπορεί να διαγραφεί.");error.status=409;throw error;
        }
        if(linkedDocument?.paymentTransactionId){
          const payments=await tx.$queryRaw`SELECT t."id",t."invoiceDocumentNumber" FROM "StoreTransaction" t
            LEFT JOIN "Supplier" paid ON paid."id"=t."supplierId" AND paid."companyId"=t."companyId"
            JOIN "Supplier" selected ON selected."id"=${found.supplierId} AND selected."companyId"=t."companyId"
            WHERE t."id"=${linkedDocument.paymentTransactionId} AND t."companyId"=${companyId} AND t."type"='SUPPLIER_PAYMENT' AND t."storeId"=${found.storeId} AND t."reversedAt" IS NULL
              AND (t."supplierId"=${found.supplierId} OR (REGEXP_REPLACE(COALESCE(selected."taxId",''),'\\D','','g')<>'' AND REGEXP_REPLACE(COALESCE(paid."taxId",''),'\\D','','g')=REGEXP_REPLACE(selected."taxId",'\\D','','g')))
            LIMIT 1 FOR UPDATE OF t`;
          if(payments[0]){
            preservedPaymentTransactionId=payments[0].id;
            // Keep the financial movement and its original shift/actor. Retain the
            // invoice identity after the source draft/photos have been removed.
            await tx.$executeRaw`UPDATE "StoreTransaction" SET "invoiceDocumentNumber"=COALESCE(NULLIF("invoiceDocumentNumber",''),${found.invoiceNumber}),"attachmentData"=NULL,"attachmentMimeType"=NULL,"attachmentFilename"=NULL WHERE "id"=${preservedPaymentTransactionId} AND "companyId"=${companyId} AND "attachmentMimeType"='application/vnd.myworkstation.purchase-document' AND "attachmentFilename"=${linkedDocument.id}`;
          }
        }
      }
      const actorId=req.user.id||req.user.operatorId;
      const actorName=req.user.fullName||req.user.name||req.user.email||"Χρήστης";
      await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details") VALUES (${id()},${companyId},${found.storeId},${req.user.operatorId||null},${actorId},'PURCHASE_ORDER_DELETED',${JSON.stringify({orderId:found.id,invoiceNumber:found.invoiceNumber,supplierId:found.supplierId,supplierName:found.supplierName,storeName:found.storeName,status:found.status,lineCount:Number(totals.lineCount||0),totalNet:n(totals.totalNet),totalGross:n(totals.totalGross),sourceType:found.sourceType,sourceDocumentId:found.sourceDocumentId,actorName,sourceFileDeleted:Boolean(linkedDocument),paymentPreserved:Boolean(preservedPaymentTransactionId),preservedPaymentTransactionId})}::jsonb)`;
      await tx.$executeRaw`DELETE FROM "PurchaseOrderLine" WHERE "orderId"=${found.id}`;
      await tx.$executeRaw`DELETE FROM "PurchaseOrder" WHERE "id"=${found.id} AND "companyId"=${companyId}`;
      if(linkedDocument){
        const sourceAttachments=await tx.$queryRaw`SELECT DISTINCT "attachmentId" FROM "AiReaderJob" WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${linkedDocument.id} AND "attachmentId" IS NOT NULL`;
        await tx.$executeRaw`DELETE FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=${linkedDocument.id}`;
        await tx.$executeRaw`DELETE FROM "PurchaseDocument" WHERE "id"=${linkedDocument.id} AND "companyId"=${companyId} AND "status"='DRAFT'`;
        for(const source of sourceAttachments){
          await tx.$executeRaw`DELETE FROM "DocumentInbox" WHERE "companyId"=${companyId} AND "attachmentId"=${source.attachmentId}`;
          await tx.$executeRaw`DELETE FROM "AiReaderJob" WHERE "companyId"=${companyId} AND "attachmentId"=${source.attachmentId}`;
          await tx.$executeRaw`DELETE FROM "DocumentAttachment" WHERE "id"=${source.attachmentId} AND "companyId"=${companyId}`;
        }
      }
      return {ok:true,deleted:true,id:found.id,invoiceNumber:found.invoiceNumber,paymentPreserved:Boolean(preservedPaymentTransactionId),message:preservedPaymentTransactionId?"Το πρόχειρο και οι φωτογραφίες διαγράφηκαν. Η ενεργή πληρωμή διατηρήθηκε για νέα εισαγωγή χωρίς χρέωση.":"Το πρόχειρο διαγράφηκε."};
    });
    res.json(result);
  }catch(error){next(error)}
});

router.patch("/:orderId",async(req,res,next)=>{
  try{
    const requestedStatus=req.body?.status;
    if(requestedStatus!=="FINAL"&&requestedStatus!=="INVOICED"&&!(requestedStatus==="NEW"&&req.body.returnForCorrection===true)){
      if(req.body?.supplierId==null&&req.body?.invoiceNumber==null)return next();
      const companyId=req.user.companyId;
      const [draft]=await prisma.$queryRaw`SELECT "id","storeId","supplierId","invoiceNumber","sourceDocumentId"
        FROM "PurchaseOrder" WHERE "id"=${req.params.orderId} AND "companyId"=${companyId} AND "status"='NEW'`;
      if(!draft||req.user.storeId&&req.user.storeId!==draft.storeId)return next();
      const documentNumber=req.body.invoiceNumber??draft.invoiceNumber;
      const duplicate=await prisma.$transaction(async tx=>{
        if(req.user.staffAccess===true)await requireStaffAction(tx,req,draft.storeId,'invoices.edit');
        return duplicateDetails(tx,{companyId,supplierId:req.body.supplierId??draft.supplierId,documentNumber,orderId:draft.id,sourceDocumentId:draft.sourceDocumentId});
      });
      if(!duplicate)return next();
      return res.status(409).json({error:`Το παραστατικό ${documentNumber} υπάρχει ήδη (${duplicate.status}). Έλεγξε την υπάρχουσα εγγραφή πριν συνεχίσεις.`,code:"INVOICE_DUPLICATE_REVIEW_REQUIRED"});
    }
    if(req.user?.tokenType==="STORE_OPERATOR"){
      if(requestedStatus==="NEW")return res.status(403).json({error:"Η επιστροφή για διόρθωση γίνεται από εξουσιοδοτημένο χρήστη στο BackOffice."});
      if(requestedStatus==="INVOICED"&&req.posPurchaseOrderAccess?.canPostInvoice!==true)
        return res.status(403).json({error:"Δεν έχεις δικαίωμα τελικής καταχώρισης τιμολογίου στο POS."});
      if(requestedStatus==="INVOICED"&&["supplierId","invoiceNumber","description"].some(key=>Object.hasOwn(req.body,key)))
        return res.status(403).json({error:"Τα στοιχεία του οριστικοποιημένου παραστατικού διορθώνονται στο BackOffice."});
    }
    if(!(req.user?.staffAccess===true&&req.staffGrant?.capability==='invoices.approve')&&!req.posPurchaseOrderAccess&&(req.user?.tokenType==="STORE_OPERATOR"||!roles.has(req.user?.role)))return res.status(403).json({error:"Δεν έχεις δικαίωμα οριστικοποίησης αγορών."});

    const companyId=req.user.companyId;
    const actor=req.user.fullName||"Χρήστης";
    const result=await prisma.$transaction(async tx=>{
      const scopes=await tx.$queryRaw`SELECT "storeId" FROM "PurchaseOrder" WHERE "id"=${req.params.orderId} AND "companyId"=${companyId} LIMIT 1`;
      if(!scopes[0])throw Object.assign(new Error("Δεν βρέθηκε η παραγγελία."),{status:404});
      if([req.user?.storeId,req.user?.supportContext?.storeId].some(storeId=>storeId&&String(storeId)!==scopes[0].storeId))throw Object.assign(new Error("Η αγορά ανήκει σε άλλο κατάστημα."),{status:403});
      if(req.user?.staffAccess===true)await requireStaffAction(tx,req,scopes[0].storeId,'invoices.approve');
      await lockInvoiceStore(tx,companyId,scopes[0].storeId);
      const rows=await tx.$queryRaw`
        SELECT o.* FROM "PurchaseOrder" o
        WHERE o."id"=${req.params.orderId} AND o."companyId"=${companyId}
        FOR UPDATE`;
      const found=rows[0];
      if(!found){const error=new Error("Δεν βρέθηκε η παραγγελία.");error.status=404;throw error}
      if(found.status==="ARCHIVED")throw Object.assign(new Error("Το αρχειοθετημένο τιμολόγιο δεν μπορεί να οριστικοποιηθεί."),{status:409});
      if(found.status==="CANCELLED")throw Object.assign(new Error("Η ακυρωμένη αγορά παραμένει κλειδωμένη και δεν μπορεί να οριστικοποιηθεί ξανά."),{status:409});
      if(n(found.reopenVersion)>0){if(req.body?.expectedReopenVersion!==n(found.reopenVersion))throw Object.assign(new Error("Η αγορά έχει επαναφερθεί για διόρθωση. Ανανέωσε πριν την οριστικοποίηση."),{status:409});assertReopenedIdentity(found,req.body||{});}
      if(requestedStatus==="NEW"){
        if(found.status==="NEW")return {ok:true,idempotent:true,status:"NEW"};
        if(found.status!=="FINAL"||!found.awaitingInvoice)throw Object.assign(new Error("Χρησιμοποίησε την ελεγχόμενη επαναφορά καταχωρισμένης αγοράς."),{status:409});
        await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='NEW',"awaitingInvoice"=FALSE,"finalizedAt"=NULL,"updatedByName"=${actor},"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
        return {ok:true,status:"NEW"};
      }
      if(found.status==="INVOICED")return {ok:true,idempotent:true,status:"INVOICED"};
      if(requestedStatus==="INVOICED"&&found.status!=="FINAL"){
        const error=new Error("Η παραγγελία πρέπει πρώτα να οριστικοποιηθεί.");error.status=409;throw error;
      }
      if(requestedStatus==="FINAL"&&found.awaitingInvoice)return {ok:true,idempotent:true,status:"FINAL",awaitingInvoice:true};

      // The approved document is necessarily visible to duplicateDetails.
      // A repeat FINAL for its own posting is idempotent, not a second invoice.
      if(requestedStatus==="FINAL"&&found.status==="FINAL"){
        const ownPosting=await tx.$queryRaw`SELECT "purchaseDocumentId" FROM "PurchaseOrderPosting" WHERE "orderId"=${found.id} AND "companyId"=${companyId} LIMIT 1`;
        if(ownPosting[0])return {ok:true,idempotent:true,status:"FINAL",purchaseDocumentId:ownPosting[0].purchaseDocumentId};
      }

      if(found.status==="FINAL"&&req.body?.supplierId!=null&&req.body.supplierId!==found.supplierId){
        throw Object.assign(new Error("Για αλλαγή προμηθευτή στην οριστική αγορά χρησιμοποίησε τη Διόρθωση προμηθευτή με έλεγχο της αρχικής πληρωμής."),{status:409});
      }
      const effectiveSupplierId=req.body?.supplierId??found.supplierId??null;
      const effectiveInvoiceNumber=req.body?.invoiceNumber??found.invoiceNumber??null;
      const effectiveDescription=req.body?.description??found.description??null;
      if(effectiveSupplierId){
        const supplier=await tx.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${String(effectiveSupplierId)} AND "companyId"=${companyId} AND "active"=true LIMIT 1`;
        if(!supplier[0]){const error=new Error("Δεν βρέθηκε ο προμηθευτής.");error.status=404;throw error}
      }

      const [supplierIdentity]=effectiveSupplierId?await tx.$queryRaw`SELECT REGEXP_REPLACE(COALESCE("taxId",''),'[^0-9]','','g') AS "taxId"
        FROM "Supplier" WHERE "companyId"=${companyId} AND "id"=${effectiveSupplierId}`:[];
      const normalizedNumber=normalizeDocumentNumber(effectiveInvoiceNumber);
      if(effectiveSupplierId&&normalizedNumber){
        const lockKey=JSON.stringify(["purchase-order-posting",companyId,supplierIdentity?.taxId||effectiveSupplierId,normalizedNumber]);
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey},0))`;
      }
      const duplicate=await duplicateDetails(tx,{companyId,supplierId:effectiveSupplierId,documentNumber:effectiveInvoiceNumber,orderId:found.id,sourceDocumentId:found.sourceDocumentId});
      if(duplicate){
        const error=new Error(`Το παραστατικό ${effectiveInvoiceNumber} έχει ήδη καταχωρηθεί${duplicate.storeName?` στο ${duplicate.storeName}`:""}. Δεν έγινε δεύτερη καταχώρηση.`);
        error.status=409;
        error.duplicate=duplicate;
        throw error;
      }

      const fp=fingerprint(companyId,effectiveSupplierId,effectiveInvoiceNumber);
      const postingRows=await tx.$queryRaw`SELECT * FROM "PurchaseOrderPosting" WHERE "orderId"=${found.id} LIMIT 1`;
      const existingPosting=postingRows[0]||null;

      if(requestedStatus==="FINAL"&&found.status==="FINAL"&&existingPosting){
        return {ok:true,idempotent:true,status:"FINAL",purchaseDocumentId:existingPosting.purchaseDocumentId};
      }

      const deferredPosting=requestedStatus==="INVOICED"&&found.awaitingInvoice===true;
      const linkedDraft=found.sourceType==="POS_OCR_DRAFT"&&found.sourceDocumentId
        ? (await tx.$queryRaw`SELECT "id","documentType","status","totalGross","documentDate" FROM "PurchaseDocument"
          WHERE "id"=${found.sourceDocumentId} AND "companyId"=${companyId} AND "storeId"=${found.storeId}
            AND "purchaseOrderId"=${found.id} FOR UPDATE`)[0]
        : null;
      if(requestedStatus==="FINAL"&&found.status==="NEW"&&found.sourceType==="POS_OCR_DRAFT"&&
          (!linkedDraft||linkedDraft.status!=="DRAFT"))
        throw Object.assign(new Error("Δεν επιβεβαιώθηκε το ενεργό πρωτότυπο τιμολογίου."),{status:409});
      const awaitingInvoice=requestedStatus==="FINAL"&&found.status==="NEW"&&!existingPosting&&linkedDraft?.documentType==="INVOICE"&&linkedDraft.status==="DRAFT";
      // 21/12/2026: τιμολόγηση χωρίς κίνηση αποθήκης (Claude): η οριστικοποίηση πρέπει να μείνει σε αναμονή τιμολόγησης,
      // αλλιώς θα καταχωρούσε απόθεμα. Καμία αλλαγή όταν το πεδίο δεν στέλνεται.
      if(requestedStatus==="FINAL"&&req.body?.requireAwaitingInvoice===true&&!awaitingInvoice)
        throw Object.assign(new Error("Η οριστικοποίηση αυτού του τιμολογίου θα καταχωρούσε απόθεμα. Δεν έγινε αλλαγή."),{status:409});
      if(deferredPosting&&(existingPosting||linkedDraft?.documentType!=="INVOICE"||linkedDraft.status!=="DRAFT"))
        throw Object.assign(new Error("Η πηγή ή η καταχώριση του τιμολογίου άλλαξε. Ανανέωσε τον έλεγχο."),{status:409});
      if(awaitingInvoice||(requestedStatus==="FINAL"&&!existingPosting)||deferredPosting){
        const commonSource=found.sourceDocumentId||found.id;
        await assertInvoiceStockAvailable(tx,{companyId,storeId:found.storeId,sourceDocumentId:commonSource,orderId:found.id,allowReopenedOrder:true});
        const lines=await tx.$queryRaw`
          SELECT l.*,p."trackStock" FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${companyId}
          WHERE l."orderId"=${found.id}
          ORDER BY l."createdAt",l."id"`;
        if(!lines.length){const error=new Error("Δεν μπορεί να οριστικοποιηθεί αγορά χωρίς είδη.");error.status=409;throw error}

        const measuredLines=lines.filter(line=>line.printedMeasureUnit||line.stockMeasureUnit);
        if(measuredLines.length){
          const productIds=[...new Set(lines.map(line=>line.productId).filter(Boolean))];
          const products=await tx.$queryRaw`SELECT p."id",p."unit" FROM "Product" p JOIN "StoreProduct" sp ON sp."productId"=p."id"
            WHERE p."companyId"=${companyId} AND sp."storeId"=${found.storeId}
              AND p."active"=TRUE AND sp."active"=TRUE AND p."id"=ANY(${productIds}::text[]) ORDER BY p."id" FOR UPDATE OF p,sp`;
          assertMeasuredPurchasePosting(measuredLines,products);
        }

        if(lines.some(line=>line.invoiceUnit==="PACKAGE"&&line.stockUnitsPerInvoiceUnit!=null&&n(line.stockUnitsPerInvoiceUnit)===0))
          throw Object.assign(new Error("Επιβεβαίωσε τα τεμάχια ανά κιβώτιο πριν την οριστικοποίηση ή την τιμολόγηση."),{status:409});

        if(awaitingInvoice){
          await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"awaitingInvoice"=TRUE,
            "supplierId"=${effectiveSupplierId},"invoiceNumber"=${effectiveInvoiceNumber},"description"=${effectiveDescription},
            "updatedByName"=${actor},"finalizedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
          return {ok:true,status:"FINAL",awaitingInvoice:true};
        }
        if(deferredPosting){
          if(lines.some(line=>!line.productId&&n(line.quantity)>0&&(n(line.unitCost)>0||n(line.grossAmount)>0)||line.invoiceUnit==="PACKAGE"&&n(line.stockUnitsPerInvoiceUnit)<=0))
            throw Object.assign(new Error("Ολοκλήρωσε την αντιστοίχιση ειδών και συσκευασιών πριν την Τιμολόγηση."),{status:409});
          const gross=Math.round((lines.reduce((sum,line)=>sum+n(line.grossAmount),0)+Number.EPSILON)*100)/100;
          const printedTotal=Math.round((n(linkedDraft.totalGross)+Number.EPSILON)*100)/100;
          if(printedTotal>0&&Math.abs(Math.round((gross-printedTotal)*100))>5&&
              (req.totalMismatchOverride?.linesTotal!==gross||req.totalMismatchOverride?.invoiceTotal!==printedTotal))
            throw Object.assign(new Error("Το σύνολο του τιμολογίου άλλαξε. Ανανέωσε και έλεγξε ξανά."),{status:409,code:"INVOICE_TOTAL_MISMATCH"});
        }

        const linkedCredit=found.sourceDocumentId?await tx.$queryRaw`SELECT "id","documentType","status","totalGross" FROM "PurchaseDocument" WHERE "id"=${found.sourceDocumentId} AND "companyId"=${companyId} AND "purchaseOrderId"=${found.id} FOR UPDATE`:[];
        if(linkedCredit[0]?.documentType==="CREDIT_NOTE"){
          const credit=linkedCredit[0];
          if(credit.status!=="DRAFT")throw Object.assign(new Error("Το πιστωτικό έχει ήδη εγκριθεί ή δεν είναι πλέον πρόχειρο."),{status:409});
          if(lines.some(line=>!line.productId||n(line.quantity)<=0||n(line.grossAmount)<0))throw Object.assign(new Error("Αντιστοίχισε όλα τα επιστρεφόμενα προϊόντα και τις θετικές ποσότητες πριν από την έγκριση του πιστωτικού."),{status:409});
          const net=lines.reduce((sum,line)=>sum+n(line.netAmount)+n(line.exciseTotal),0);
          const vat=lines.reduce((sum,line)=>sum+n(line.vatAmount),0);
          const gross=lines.reduce((sum,line)=>sum+n(line.grossAmount),0);
          if(Math.abs(gross-n(credit.totalGross))>0.05)throw Object.assign(new Error("Οι γραμμές πιστωτικού δεν συμφωνούν με το τυπωμένο συνολικό ποσό. Δεν έγινε κίνηση αποθήκης ή συμψηφισμός."),{status:409});
          await tx.$executeRaw`DELETE FROM "PurchaseDocumentLine" WHERE "purchaseDocumentId"=${credit.id}`;
          for(const line of lines){
            const stockUnits=line.invoiceUnit==="PACKAGE"?n(line.stockUnitsPerInvoiceUnit):1;
            if(!Number.isInteger(stockUnits)||stockUnits<1)
              throw Object.assign(new Error("Έλεγξε τα τεμάχια ανά συσκευασία του πιστωτικού."),{status:409});
            const stockQuantity=n(line.quantity)*stockUnits;
            const unitCost=n(line.unitCost)/stockUnits;
            await tx.$executeRaw`INSERT INTO "PurchaseDocumentLine" ("id","purchaseDocumentId","productId","supplierItemCode","description","quantity","unit","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES (${id()},${credit.id},${line.productId},${line.supplierCode||null},${line.description},${stockQuantity},${line.stockMeasureUnit||'PIECE'},${unitCost},${n(line.netAmount)+n(line.exciseTotal)},${n(line.vatRate)},${n(line.vatAmount)},${n(line.grossAmount)})`;
            if(line.trackStock){
              await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","currentStock") VALUES (${id()},${found.storeId},${line.productId},${-stockQuantity}) ON CONFLICT ("storeId","productId") DO UPDATE SET "currentStock"="StoreProduct"."currentStock"+${-stockQuantity},"updatedAt"=NOW()`;
              await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${id()},${found.storeId},${line.productId},'SUPPLIER_RETURN',${-stockQuantity},${unitCost},'CREDIT_NOTE_APPROVAL',${credit.id},${`Πιστωτικό προμηθευτή ${effectiveInvoiceNumber||credit.id}`},${req.user.tokenType==="STORE_OPERATOR"?null:req.user.id})`;
            }
          }
          await tx.$executeRaw`UPDATE "PurchaseDocument" SET "totalNet"=${net},"totalVat"=${vat},"totalGross"=${gross},"status"='APPROVED',"updatedAt"=NOW() WHERE "id"=${credit.id} AND "companyId"=${companyId}`;
          await tx.$executeRaw`INSERT INTO "PurchaseOrderPosting" ("orderId","companyId","supplierId","documentFingerprint","purchaseDocumentId","postedByUserId","postedByName") VALUES (${found.id},${companyId},${effectiveSupplierId},${fp},${credit.id},${req.user.id},${actor})`;
          await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"updatedByName"=${actor},"finalizedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
          await recordInvoiceStockPosting(tx,{companyId,storeId:found.storeId,sourceDocumentId:commonSource,orderId:found.id,postedDocumentId:credit.id,path:"PURCHASE_ORDER"});
          return {ok:true,status:"FINAL",documentType:"CREDIT_NOTE",purchaseDocumentId:credit.id,postedProducts:lines.length,supplierBalanceChange:-gross,cashMovement:false};
        }

        const totalNet=lines.reduce((sum,row)=>sum+n(row.netAmount)+n(row.exciseTotal),0);
        const totalVat=lines.reduce((sum,row)=>sum+n(row.vatAmount),0);
        const totalGross=lines.reduce((sum,row)=>sum+n(row.grossAmount),0);
        const purchaseDocumentId=found.id;
        // Posted for the supplier card only (no stock, with a reason), usually an old invoice: it keeps its own date, so no
        // report takes it for the latest purchase, and it never changes a cost that is already known.
        const supplierCardOnly=deferredPosting&&req.body?.stockExclusionReason!==undefined&&Array.isArray(req.body?.excludeStockLineIds)
          &&lines.every(line=>!line.productId||req.body.excludeStockLineIds.includes(line.id));
        const invoiceDate=supplierCardOnly&&linkedDraft?.documentDate?new Date(linkedDraft.documentDate):null;
        const postedDate=invoiceDate&&invoiceDate<new Date()?invoiceDate:new Date();

        if(n(found.reopenVersion)>0)await reuseReopenedPurchaseDocument(tx,found,{supplierId:effectiveSupplierId,invoiceNumber:effectiveInvoiceNumber,totalNet,totalVat,totalGross});
        else await tx.$executeRaw`
          INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId")
          VALUES (${purchaseDocumentId},${companyId},${found.storeId},${effectiveSupplierId},'INVOICE',${effectiveInvoiceNumber},${postedDate},${totalNet},${totalVat},${totalGross},'PURCHASE_ORDER','APPROVED',${req.user.tokenType==="STORE_OPERATOR"?null:req.user.id})`;

        for(const row of lines){
          // Posted document rows feed inventory prices. Keep the printed values on the order line.
          const measuredFactor=row.stockMeasureUnit?n(row.stockUnitsPerInvoiceUnit):1;
          await tx.$executeRaw`
            INSERT INTO "PurchaseDocumentLine" ("id","purchaseDocumentId","productId","description","quantity","unit","unitCost","netAmount","vatRate","vatAmount","grossAmount")
            VALUES (${id()},${purchaseDocumentId},${row.productId},${row.description},${n(row.quantity)*measuredFactor},${row.stockMeasureUnit||'PIECE'},${n(row.unitCost)/measuredFactor},${n(row.netAmount)+n(row.exciseTotal)},${n(row.vatRate)},${n(row.vatAmount)},${n(row.grossAmount)})`;
        }

        await recordSupplierPurchaseChanges(tx,{companyId,storeId:found.storeId,actorId:req.user.id||req.user.operatorId,supplierId:effectiveSupplierId,documentId:purchaseDocumentId});

        const excludedStockLines=req.body?.excludeStockLineIds;
        if(excludedStockLines!==undefined&&(!deferredPosting||!Array.isArray(excludedStockLines)||excludedStockLines.some(lineId=>typeof lineId!=="string"||!lines.some(line=>line.id===lineId&&line.productId)))){
          throw Object.assign(new Error("Η επιλογή αποθήκης περιέχει μη έγκυρες γραμμές τιμολογίου."),{status:400});
        }
        const stockExclusionReason=req.body?.stockExclusionReason;
        if(stockExclusionReason!==undefined&&(typeof stockExclusionReason!=="string"||stockExclusionReason.trim().length<5||stockExclusionReason.length>300||excludedStockLines===undefined))
          throw Object.assign(new Error("Η αιτιολογία εξαίρεσης αποθήκης δεν είναι έγκυρη."),{status:400});
        const excludedStockLineIds=new Set(excludedStockLines);
        const stockByProduct=new Map();
        for(const row of lines){
          if(!row.productId)continue;
          const current=stockByProduct.get(row.productId)||{quantity:0,net:0,excise:0,stockQuantity:0,stockNet:0,stockExcise:0,supplierCode:null,proposedSalePrice:0};
          const stockUnits = row.invoiceUnit === "PACKAGE" ? n(row.stockUnitsPerInvoiceUnit) : 1;
          if (!Number.isInteger(stockUnits) || stockUnits < 1)
            throw Object.assign(new Error("Έλεγξε τα τεμάχια ανά συσκευασία."), {status:409});
          const invoiceQuantity=n(row.quantity);
          current.quantity+=invoiceQuantity*stockUnits;
          if(!excludedStockLineIds.has(row.id)){
            // Measured stock is posted directly. The legacy correction handles only package deltas.
            current.stockQuantity+=row.stockMeasureUnit?invoiceQuantity*stockUnits:invoiceQuantity;
            current.stockNet+=n(row.netAmount);
            current.stockExcise+=n(row.exciseTotal);
          }
          current.net+=n(row.netAmount);
          current.excise+=n(row.exciseTotal);
          if(row.supplierCode)current.supplierCode=row.supplierCode;
          if(n(row.proposedSalePrice)>0)current.proposedSalePrice=n(row.proposedSalePrice);
          stockByProduct.set(row.productId,current);
        }

        const newerPurchases=await productIdsWithNewerPurchase(tx,{companyId,orderId:found.id});
        const createdProductIds = await readInvoiceCreatedProductIds(tx,found);
        const retailSelections=req.body?.retailPriceSelections??[];
        const selectedRetail=new Map();
        if(!Array.isArray(retailSelections)||retailSelections.length>stockByProduct.size)
          throw Object.assign(new Error("Οι επιλογές λιανικής δεν αντιστοιχούν στο παραστατικό."),{status:400});
        for(const selection of retailSelections){
          const {productId,expectedPrice,proposedPrice}=selection??{};
          if(!stockByProduct.has(productId)||selectedRetail.has(productId)
              ||!Number.isFinite(expectedPrice)||expectedPrice<0||!Number.isFinite(proposedPrice)||proposedPrice<=0)
            throw Object.assign(new Error("Μη έγκυρη επιλογή λιανικής."),{status:400});
          selectedRetail.set(productId,{expectedPrice,proposedPrice});
        }
        const labelSuggestions = [];
        for(const [productId,agg] of [...stockByProduct].sort(([first],[second])=>first.localeCompare(second))){
          const [product] = await tx.$queryRaw`SELECT "salePrice" FROM "Product"
            WHERE "id"=${productId} AND "companyId"=${companyId} FOR UPDATE`;
          const [storeProduct] = await tx.$queryRaw`SELECT "salePrice" FROM "StoreProduct"
            WHERE "storeId"=${found.storeId} AND "productId"=${productId} FOR UPDATE`;
          const previousPrice = Number(storeProduct?.salePrice ?? product?.salePrice ?? 0);
          const selection=selectedRetail.get(productId);
          if(selection&&(selection.expectedPrice!==previousPrice||selection.proposedPrice!==agg.proposedSalePrice))
            throw Object.assign(new Error("Η λιανική άλλαξε. Άνοιξε ξανά το παραστατικό και επιβεβαίωσε την τιμή."),{status:409});
          const newAtStore=!storeProduct || (!Number(found.reopenVersion) && createdProductIds.has(productId));
          const priceToApply=agg.proposedSalePrice>0&&(selection||(!storeProduct&&previousPrice===0))
            ?agg.proposedSalePrice:null;
          const reason = product && invoiceShelfLabelReason({
            newAtStore,previousPrice,appliedPrice:priceToApply??previousPrice
          });
          if(reason)labelSuggestions.push({productId,reason,previousPrice:reason==="NEW_PRODUCT"?null:previousPrice,
            appliedPrice:priceToApply??previousPrice});
          const landedUnitCost=agg.quantity>0?(agg.net+agg.excise)/agg.quantity:0;
          if(agg.stockQuantity!==0||priceToApply!==null)await tx.$executeRaw`
            INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock")
            VALUES (${id()},${found.storeId},${productId},${priceToApply},${agg.stockQuantity})
            ON CONFLICT ("storeId","productId") DO UPDATE SET
              "currentStock"="StoreProduct"."currentStock"+EXCLUDED."currentStock",
              "salePrice"=COALESCE(EXCLUDED."salePrice","StoreProduct"."salePrice"),
              "updatedAt"=NOW()`;
          if(agg.stockQuantity!==0)await tx.$executeRaw`
            INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId")
            VALUES (${id()},${found.storeId},${productId},'PURCHASE',${agg.stockQuantity},${(agg.stockNet+agg.stockExcise)/agg.stockQuantity},'PURCHASE_ORDER',${found.id},${`Οριστικοποίηση αγοράς ${effectiveInvoiceNumber||found.id}`},${req.user.tokenType==="STORE_OPERATOR"?null:req.user.id})`;
          // Free goods, also when billed a token amount, never replace the known cost
          // (same rule as applyPackStockCorrectionInTransaction).
          // Nor does an older invoice entered after a newer purchase.
          if(landedUnitCost>0&&!newerPurchases.has(productId))await tx.$executeRaw`
            UPDATE "Product" SET
              "costPrice"=${landedUnitCost},
              "updatedAt"=NOW()
            WHERE "id"=${productId} AND "companyId"=${companyId}
              AND NOT (${landedUnitCost}::numeric<0.03 AND ${landedUnitCost}::numeric<0.04*COALESCE("salePrice",0))
              AND NOT (${supplierCardOnly}::boolean AND COALESCE("costPrice",0)>0)`;
          if(effectiveSupplierId){
            await tx.$executeRaw`
              INSERT INTO "SupplierProductLink" ("id","companyId","supplierId","productId","supplierCode","active","source","updatedBy","updatedByName")
              VALUES (${id()},${companyId},${effectiveSupplierId},${productId},${agg.supplierCode},true,'PURCHASE_ORDER',${req.user.id},${actor})
              ON CONFLICT ("companyId","supplierId","productId") DO UPDATE SET
                "supplierCode"=COALESCE(EXCLUDED."supplierCode","SupplierProductLink"."supplierCode"),
                "active"=true,"source"='PURCHASE_ORDER',"updatedBy"=${req.user.id},"updatedByName"=${actor},"updatedAt"=NOW()`;
          }
        }

        try{
          await tx.$executeRaw`
            INSERT INTO "PurchaseOrderPosting" ("orderId","companyId","supplierId","documentFingerprint","purchaseDocumentId","postedByUserId","postedByName")
            VALUES (${found.id},${companyId},${effectiveSupplierId},${fp},${purchaseDocumentId},${req.user.id},${actor})`;
        }catch(error){
          if(error?.code==="P2010"||String(error?.message||"").includes("unique")){
            const duplicateError=new Error("Το παραστατικό έχει ήδη καταχωρηθεί. Δεν έγινε δεύτερη κίνηση αποθήκης.");
            duplicateError.status=409;
            throw duplicateError;
          }
          throw error;
        }

        await tx.$executeRaw`
          UPDATE "PurchaseOrder" SET "supplierId"=${effectiveSupplierId},"invoiceNumber"=${effectiveInvoiceNumber},"description"=${effectiveDescription},
            "status"='FINAL',"updatedByName"=${actor},"finalizedAt"=COALESCE("finalizedAt",NOW()),"updatedAt"=NOW()
          WHERE "id"=${found.id} AND "companyId"=${companyId}`;
        await recordInvoiceStockPosting(tx,{companyId,storeId:found.storeId,sourceDocumentId:commonSource,orderId:found.id,postedDocumentId:purchaseDocumentId,path:"PURCHASE_ORDER"});
        await saveInvoiceShelfLabels(tx,{order:found,actor:req.user,suggestions:labelSuggestions});
        if(deferredPosting){
          if(excludedStockLineIds.size){
            const [store]=await tx.$queryRaw`SELECT "name" FROM "Store" WHERE "id"=${found.storeId} AND "companyId"=${companyId}`;
            const [supplier]=await tx.$queryRaw`SELECT "name" FROM "Supplier" WHERE "id"=${effectiveSupplierId} AND "companyId"=${companyId}`;
            const excludedLines=lines.filter(line=>excludedStockLineIds.has(line.id)).map(line=>({
              code:line.supplierCode||line.productId,description:line.description,
              quantity:n(line.quantity),unit:line.printedMeasureUnit||(line.invoiceUnit==="PACKAGE"?"ΚΙΒ":"ΤΜΧ")
            }));
            const payload={
              orderId:found.id,invoiceNumber:effectiveInvoiceNumber,storeName:store?.name||found.storeId,
              supplierName:supplier?.name,actorName:actor,postedAt:new Date().toISOString(),
              stockLineCount:lines.filter(line=>line.productId&&!excludedStockLineIds.has(line.id)).length,excludedLines,
              ...(stockExclusionReason?{reason:stockExclusionReason.trim()}:{})
            };
            await tx.$executeRaw`INSERT INTO "InvoiceStockExclusionEmail" ("companyId","storeId","orderId","reopenVersion","payload")
              VALUES (${companyId},${found.storeId},${found.id},${n(found.reopenVersion)},${JSON.stringify(payload)}::jsonb)
              ON CONFLICT ("companyId","storeId","orderId","reopenVersion") DO NOTHING`;
            await tx.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
              VALUES (${id()},${companyId},${found.storeId},${req.user.operatorId||null},${req.user.id},'INVOICE_STOCK_LINES_EXCLUDED',${JSON.stringify({orderId:found.id,purchaseDocumentId,reopenVersion:n(found.reopenVersion),excludedStockLineIds:[...excludedStockLineIds],...(stockExclusionReason?{reason:stockExclusionReason.trim()}:{})})}::jsonb)`;
          }
          const packStockCorrection=await applyPackStockCorrectionInTransaction(tx,{
            orderId:found.id,companyId,userId:req.user.id,userName:actor,expectedReopenVersion:n(found.reopenVersion),req,excludedStockLineIds,keepKnownCosts:supplierCardOnly
          });
          await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='INVOICED',"awaitingInvoice"=FALSE,
            "invoicedAt"=NOW(),"updatedAt"=NOW() WHERE "id"=${found.id} AND "companyId"=${companyId}`;
          return {ok:true,status:"INVOICED",purchaseDocumentId,postedProducts:stockByProduct.size,packStockCorrection};
        }
        const packStockCorrection=measuredLines.length?await applyPackStockCorrectionInTransaction(tx,{
          orderId:found.id,companyId,userId:req.user.id,userName:actor,expectedReopenVersion:n(found.reopenVersion),req
        }):null;
        return {ok:true,status:"FINAL",purchaseDocumentId,postedProducts:stockByProduct.size,...(packStockCorrection?{packStockCorrection}:{})};
      }

      if(requestedStatus==="INVOICED"){
        if(existingPosting&&fp&&existingPosting.documentFingerprint!==fp){
          await tx.$executeRaw`UPDATE "PurchaseOrderPosting" SET "supplierId"=${effectiveSupplierId},"documentFingerprint"=${fp},"updatedAt"=NOW() WHERE "orderId"=${found.id}`;
        }
        await tx.$executeRaw`
          UPDATE "PurchaseDocument" SET "supplierId"=${effectiveSupplierId},"documentNumber"=${effectiveInvoiceNumber},"updatedAt"=NOW()
          WHERE "id"=${existingPosting?.purchaseDocumentId||found.id} AND "companyId"=${companyId}`;
        await tx.$executeRaw`
          UPDATE "PurchaseOrder" SET "supplierId"=${effectiveSupplierId},"invoiceNumber"=${effectiveInvoiceNumber},"description"=${effectiveDescription},
            "status"='INVOICED',"updatedByName"=${actor},"invoicedAt"=COALESCE("invoicedAt",NOW()),"updatedAt"=NOW()
          WHERE "id"=${found.id} AND "companyId"=${companyId}`;
        return {ok:true,status:"INVOICED",idempotent:true,purchaseDocumentId:existingPosting?.purchaseDocumentId||found.id};
      }

      return {ok:true};
    },{timeout:30000});
    res.json(result);
  }catch(error){
    if(error?.status===409&&error?.duplicate)return res.status(409).json({error:error.message,duplicate:error.duplicate});
    next(error);
  }
});

export default router;

