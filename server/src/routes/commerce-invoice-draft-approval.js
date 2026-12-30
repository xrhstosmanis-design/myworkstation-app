import {fillDefaultVatDepartment} from "../lib/default-vat-department.js";
import {invoiceMarginWarnings} from "../../../shared/product-margin-warnings.mjs";
import {ensureInvoiceCommonDraftSchema,lockInvoiceStore,assertInvoiceStockAvailable,recordInvoiceStockPosting} from "../lib/invoice-common-draft.js";
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {requireCompanyModule} from "../middleware/module-access.js";

const router=Router();
const id=()=>crypto.randomUUID();
const normalizeDocumentNumber=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");
const normalizeSupplierItemCode=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");

function canApprove(req){
  return req.user?.tokenType!=="STORE_OPERATOR"&&["OWNER","ADMIN","MANAGER"].includes(req.user?.role);
}

function canReprocess(req){
  return req.user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER","ADMIN","MANAGER"].includes(req.user?.role);
}

const lineSchema=z.object({
  productId:z.string(),
  supplierItemCode:z.string().trim().max(120).optional().nullable(),
  supplierBarcode:z.string().trim().max(120).optional().nullable(),
  description:z.string().trim().min(1).max(250),
  quantity:z.coerce.number().positive(),
  unit:z.enum(["PIECE","PACKAGE"]),
  unitsPerPackage:z.coerce.number().positive().max(100000),
  unitCost:z.coerce.number().min(0),
  vatRate:z.coerce.number().min(0).max(100)
});

async function findDuplicateInvoice(tx,{companyId,supplierId,documentNumber}){
  const normalized=normalizeDocumentNumber(documentNumber);
  if(!supplierId||!normalized)return null;
  const docs=await tx.$queryRaw`
    SELECT d."id",d."status",d."documentNumber",d."documentDate",st."name" AS "storeName"
    FROM "PurchaseDocument" d
    LEFT JOIN "Store" st ON st."id"=d."storeId"
    WHERE d."companyId"=${companyId} AND d."supplierId"=${supplierId}
      AND d."status" IN ('DRAFT','APPROVED')
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(d."documentNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY d."documentDate" DESC LIMIT 1`;
  if(docs[0])return {source:"PURCHASE_DOCUMENT",...docs[0]};
  const orders=await tx.$queryRaw`
    SELECT o."id",o."status",o."invoiceNumber" AS "documentNumber",o."createdAt" AS "documentDate",st."name" AS "storeName"
    FROM "PurchaseOrder" o
    LEFT JOIN "Store" st ON st."id"=o."storeId"
    WHERE o."companyId"=${companyId} AND o."supplierId"=${supplierId}
      AND o."status" IN ('NEW','FINAL','INVOICED')
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(o."invoiceNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY o."updatedAt" DESC LIMIT 1`;
  if(orders[0])return {source:"PURCHASE_ORDER",...orders[0]};
  return null;
}

// Runs before commerce-v1 /documents/inbox. Exact same file cannot be stored twice.
router.post("/documents/inbox",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{
  try{
    if(req.user.staffAccess===true)return next();
    const body=z.object({storeId:z.string(),supplierId:z.string().optional().nullable(),file:z.object({dataUrl:z.string(),filename:z.string().optional()})}).passthrough().parse(req.body||{});
    const match=/^data:(application\/pdf|image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.file.dataUrl||"");
    if(!match)return next();
    const bytes=Buffer.from(match[2],"base64");
    const checksum=crypto.createHash("sha256").update(bytes).digest("hex");
    const duplicate=await prisma.$queryRaw`
      SELECT i."id",i."status",i."receivedAt",s."name" AS "storeName",sp."name" AS "supplierName",a."filename"
      FROM "DocumentInbox" i
      JOIN "DocumentAttachment" a ON a."id"=i."attachmentId"
      LEFT JOIN "Store" s ON s."id"=i."storeId"
      LEFT JOIN "Supplier" sp ON sp."id"=i."supplierId"
      WHERE i."companyId"=${req.user.companyId}
        AND i."storeId"=${body.storeId}
        AND a."checksum"=${checksum}
      ORDER BY i."receivedAt" DESC LIMIT 1`;
    if(duplicate[0])return res.status(409).json({
      error:`Το ίδιο αρχείο τιμολογίου έχει ήδη σταλεί${duplicate[0].storeName?` στο ${duplicate[0].storeName}`:""}. Δεν δημιουργήθηκε δεύτερη εγγραφή.`,
      duplicate:true,
      existing:{id:duplicate[0].id,status:duplicate[0].status,receivedAt:duplicate[0].receivedAt,filename:duplicate[0].filename,supplierName:duplicate[0].supplierName||null}
    });
    next();
  }catch(error){next(error)}
});

router.post("/documents/inbox/:inboxId/reprocess",requireCompanyModule("DOCUMENTS"),requireCompanyModule("AI_READER"),async(req,res,next)=>{
  try{
    if(!canReprocess(req))return res.status(403).json({error:"Η επανεπεξεργασία τιμολογίου γίνεται μόνο από εξουσιοδοτημένο BackOffice χρήστη."});
    const result=await prisma.$transaction(async tx=>{
      const rows=await tx.$queryRaw`
        SELECT i."id",i."storeId",i."supplierId",i."attachmentId",i."status",a."filename",a."mimeType",a."contentData"
        FROM "DocumentInbox" i
        JOIN "DocumentAttachment" a ON a."id"=i."attachmentId" AND a."companyId"=i."companyId"
        WHERE i."id"=${req.params.inboxId} AND i."companyId"=${req.user.companyId}
        LIMIT 1 FOR UPDATE OF i`;
      const inbox=rows[0];
      if(!inbox){const error=new Error("Δεν βρέθηκε το παλιό τιμολόγιο στη Θυρίδα.");error.status=404;throw error}
      if(inbox.status==="ARCHIVED")throw Object.assign(new Error("Το τιμολόγιο έχει αρχειοθετηθεί."),{status:409});
      if(!inbox.contentData){const error=new Error("Το παλιό τιμολόγιο δεν έχει διαθέσιμο αρχείο για επανεπεξεργασία.");error.status=409;throw error}
      const jobs=await tx.$queryRaw`
        SELECT "id","status","purchaseDocumentId","resultJson"
        FROM "AiReaderJob"
        WHERE "companyId"=${req.user.companyId} AND "storeId"=${inbox.storeId} AND "attachmentId"=${inbox.attachmentId}
        ORDER BY "createdAt" DESC LIMIT 1 FOR UPDATE`;
      const existing=jobs[0]||null;
      if(existing?.purchaseDocumentId||["AWAITING_APPROVAL","CONFIRMED"].includes(existing?.status)){
        const error=new Error("Το τιμολόγιο έχει ήδη μεταφερθεί για έλεγχο. Δεν δημιουργήθηκε δεύτερη αγορά.");error.status=409;throw error;
      }
      const productLines=Array.isArray(existing?.resultJson?.productLines)?existing.resultJson.productLines:[];
      const jobId=existing?.id||id();
      if(!existing)await tx.$executeRaw`
        INSERT INTO "AiReaderJob" ("id","companyId","storeId","attachmentId","stage","status","localConfidence","resultJson","requestedByUserId")
        VALUES (${jobId},${req.user.companyId},${inbox.storeId},${inbox.attachmentId},'LOCAL','LOCAL_COMPLETE',0,${JSON.stringify({rawText:"",lines:[],pageCount:null,pdfNote:"Επανεπεξεργασία υπάρχοντος τιμολογίου από τη Θυρίδα"})}::jsonb,${req.user.id})`;
      await tx.$executeRaw`
        UPDATE "DocumentInbox"
        SET "status"='IN_REVIEW',"note"=${`Επανεπεξεργασία υπάρχοντος αρχείου • AI job ${jobId} • χωρίς νέα πληρωμή ή upload`},"updatedAt"=CURRENT_TIMESTAMP
        WHERE "id"=${inbox.id} AND "companyId"=${req.user.companyId}`;
      return {jobId,reused:Boolean(existing),needsRecheck:productLines.length===0,productLineCount:productLines.length,filename:inbox.filename,supplierId:inbox.supplierId||null};
    });
    res.status(result.reused?200:201).json({ok:true,...result,paymentCreated:false,uploadCreated:false});
  }catch(error){next(error)}
});

router.post("/ai-reader/jobs/:jobId/confirm",requireCompanyModule("AI_READER"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{
  try{
    const body=z.object({
      supplierId:z.string(),
      documentType:z.enum(["INVOICE","CREDIT_NOTE"]).default("INVOICE"),
      documentNumber:z.string().trim().max(80).optional().nullable(),
      documentDate:z.coerce.date().optional(),
      lines:z.array(lineSchema).min(1).max(500)
    }).parse(req.body||{});
    const jobs=await prisma.$queryRaw`SELECT "id","storeId","attachmentId","status" FROM "AiReaderJob" WHERE "id"=${req.params.jobId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    const job=jobs[0];
    if(!job)return res.status(404).json({error:"Δεν βρέθηκε η ανάγνωση."});
    if(["AWAITING_APPROVAL","CONFIRMED"].includes(job.status))return res.status(409).json({error:"Η ανάγνωση έχει ήδη σταλεί για έλεγχο ή εγκριθεί."});
    const supplier=await prisma.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
    if(!supplier[0])return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});
    const productIds=[...new Set(body.lines.map(item=>item.productId))];
    const products=await prisma.$queryRaw`SELECT "id" FROM "Product" WHERE "companyId"=${req.user.companyId} AND "active"=true AND "id"=ANY(${productIds}::text[])`;
    if(products.length!==productIds.length)return res.status(404).json({error:"Ένα ή περισσότερα προϊόντα δεν ανήκουν στην εταιρεία."});
    const docId=id();
    const totals=body.lines.reduce((sum,item)=>{const net=item.quantity*item.unitCost,vat=net*item.vatRate/100;return {net:sum.net+net,vat:sum.vat+vat,gross:sum.gross+net+vat}},{net:0,vat:0,gross:0});
    await prisma.$transaction(async tx=>{
      const locked=await tx.$queryRaw`SELECT "status" FROM "AiReaderJob" WHERE "id"=${job.id} AND "companyId"=${req.user.companyId} FOR UPDATE`;
      if(["AWAITING_APPROVAL","CONFIRMED"].includes(locked[0]?.status)){const error=new Error("Η ανάγνωση έχει ήδη σταλεί για έλεγχο ή εγκριθεί.");error.status=409;throw error}
      const duplicate=await findDuplicateInvoice(tx,{companyId:req.user.companyId,supplierId:body.supplierId,documentNumber:body.documentNumber});
      if(duplicate){
        const error=new Error(`Το τιμολόγιο ${body.documentNumber} έχει ήδη καταχωρηθεί${duplicate.storeName?` στο ${duplicate.storeName}`:""} (${duplicate.status}). Δεν δημιουργήθηκε δεύτερο πρόχειρο παραστατικό.`);
        error.status=409;
        throw error;
      }
      await tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId") VALUES (${docId},${req.user.companyId},${job.storeId},${body.supplierId},${body.documentType},${body.documentNumber||null},${body.documentDate||new Date()},${totals.net},${totals.vat},${totals.gross},'OCR_DRAFT','DRAFT',${req.user.id})`;
      for(const item of body.lines){
        const net=item.quantity*item.unitCost,vat=net*item.vatRate/100;
        await tx.$executeRaw`INSERT INTO "PurchaseDocumentLine" ("id","purchaseDocumentId","productId","supplierItemCode","supplierBarcode","description","quantity","unit","unitsPerPackage","unitCost","netAmount","vatRate","vatAmount","grossAmount") VALUES (${id()},${docId},${item.productId},${item.supplierItemCode||null},${item.supplierBarcode||null},${item.description},${item.quantity},${item.unit},${item.unit==="PACKAGE"?item.unitsPerPackage:null},${item.unitCost},${net},${item.vatRate},${vat},${net+vat})`;
      }
      await tx.$executeRaw`UPDATE "AiReaderJob" SET "status"='AWAITING_APPROVAL',"purchaseDocumentId"=${docId},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${job.id}`;
      if(job.attachmentId){
        const existingInbox=await tx.$queryRaw`SELECT "id" FROM "DocumentInbox" WHERE "companyId"=${req.user.companyId} AND "attachmentId"=${job.attachmentId} LIMIT 1 FOR UPDATE`;
        const inboxId=existingInbox[0]?.id||id(),archiveNote=`Καταχωρίστηκε στα Τιμολόγια • Παραστατικό ${body.documentNumber||docId} • Αναμονή τελικού ελέγχου αποθήκης`;
        if(existingInbox[0])await tx.$executeRaw`UPDATE "DocumentInbox" SET "storeId"=${job.storeId},"supplierId"=${body.supplierId},"status"='PROCESSED',"processedAt"=CURRENT_TIMESTAMP,"note"=${archiveNote},"responsibleName"=${req.user.fullName||"BackOffice"},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${inboxId} AND "companyId"=${req.user.companyId}`;
        else await tx.$executeRaw`INSERT INTO "DocumentInbox" ("id","companyId","storeId","supplierId","attachmentId","status","processedAt","note","responsibleName","createdByUserId") VALUES (${inboxId},${req.user.companyId},${job.storeId},${body.supplierId},${job.attachmentId},'PROCESSED',CURRENT_TIMESTAMP,${archiveNote},${req.user.fullName||"BackOffice"},${req.user.id})`;
      }
    });
    res.status(201).json({id:docId,status:"DRAFT",stockUpdated:false,awaitingApproval:true,...totals});
  }catch(error){next(error)}
});


// An explicit operator action creates an unknown product from the reviewed invoice line.
// It never creates stock: the invoice remains a separate draft until BackOffice approval.
router.post("/ai-reader/jobs/:jobId/create-product",requireCompanyModule("AI_READER"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{
  try{
    const body=z.object({
      supplierId:z.string().min(1),
      description:z.string().trim().min(2).max(250),
      supplierItemCode:z.string().trim().max(120).optional().nullable(),
      supplierBarcode:z.string().trim().max(120).optional().nullable(),
      unit:z.enum(["PIECE","PACKAGE"]).default("PIECE"),
      unitCost:z.coerce.number().min(0).max(10000000),
      vatRate:z.coerce.number().min(0).max(100)
    }).parse(req.body||{});
    const jobs=await prisma.$queryRaw`SELECT "id","storeId","status","purchaseDocumentId" FROM "AiReaderJob" WHERE "id"=${req.params.jobId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    const job=jobs[0];
    if(!job)return res.status(404).json({error:"Δεν βρέθηκε η ανάγνωση."});
    if(job.purchaseDocumentId||["AWAITING_APPROVAL","CONFIRMED"].includes(job.status))return res.status(409).json({error:"Το τιμολόγιο έχει ήδη σταλεί για έλεγχο. Το νέο προϊόν δημιουργείται πριν από την αποστολή στα Πρόχειρα."});
    if(req.user?.tokenType==="STORE_OPERATOR"&&req.user.storeId!==job.storeId)return res.status(403).json({error:"Δεν έχεις πρόσβαση σε αυτό το τιμολόγιο."});
    const supplier=await prisma.$queryRaw`SELECT "id" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
    if(!supplier[0])return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});

    const supplierItemCode=normalizeSupplierItemCode(body.supplierItemCode);
    const barcode=String(body.supplierBarcode||"").trim();
    const product=await prisma.$transaction(async tx=>{
      const locked=await tx.$queryRaw`SELECT "status","purchaseDocumentId" FROM "AiReaderJob" WHERE "id"=${job.id} AND "companyId"=${req.user.companyId} FOR UPDATE`;
      if(!locked[0]||locked[0].purchaseDocumentId||["AWAITING_APPROVAL","CONFIRMED"].includes(locked[0].status)){const error=new Error("Το τιμολόγιο έχει ήδη σταλεί για έλεγχο.");error.status=409;throw error}
      if(supplierItemCode){
        const mapped=await tx.$queryRaw`SELECT p."id",p."name",p."sku" FROM "SupplierProductMapping" m JOIN "Product" p ON p."id"=m."productId" WHERE m."companyId"=${req.user.companyId} AND m."supplierId"=${body.supplierId} AND m."supplierItemCode"=${supplierItemCode} AND p."active"=true LIMIT 1`;
        if(mapped[0])return {...mapped[0],barcode:null,reused:true};
      }
      if(barcode){
        const existing=await tx.$queryRaw`SELECT p."id",p."name",p."sku" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${req.user.companyId} AND pb."barcode"=${barcode} AND p."active"=true LIMIT 1`;
        if(existing[0])return {...existing[0],barcode,reused:true};
      }
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user.companyId+':product-sku'}))`;
      const nextSkuRows=await tx.$queryRaw`SELECT COALESCE(MAX(CASE WHEN "sku" ~ '^[0-8]?[0-9]{1,6}$' THEN "sku"::bigint END),10000)+1 AS "next" FROM "Product" WHERE "companyId"=${req.user.companyId}`;
      const productId=id(),sku=String(nextSkuRows[0]?.next||10001);
      await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","sku","name","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active") VALUES (${productId},${req.user.companyId},${sku},${body.description},${body.unit},${body.vatRate},true,0,${body.unitCost},true,true)`;
      await fillDefaultVatDepartment(tx,{companyId:req.user.companyId,productId,vatRate:body.vatRate});
      if(barcode)await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${id()},${productId},${barcode},1)`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active") VALUES (${id()},${job.storeId},${productId},0,0,true) ON CONFLICT ("storeId","productId") DO NOTHING`;
      await tx.$executeRaw`INSERT INTO "SupplierProductLink" ("id","companyId","supplierId","productId","supplierCode","active","source","updatedBy","updatedByName") VALUES (${id()},${req.user.companyId},${body.supplierId},${productId},${supplierItemCode||null},true,'INVOICE',${req.user.id},${req.user.fullName||req.user.email||'BackOffice'}) ON CONFLICT ("companyId","supplierId","productId") DO UPDATE SET "supplierCode"=COALESCE(NULLIF(EXCLUDED."supplierCode",''),"SupplierProductLink"."supplierCode"),"active"=true,"source"='INVOICE',"updatedBy"=EXCLUDED."updatedBy","updatedByName"=EXCLUDED."updatedByName","updatedAt"=CURRENT_TIMESTAMP`;
      if(supplierItemCode)await tx.$executeRaw`
        INSERT INTO "SupplierProductMapping" ("id","companyId","supplierId","supplierItemCode","productId","supplierBarcode","lastDescription","lastUnitCost","usageCount","confirmedByUserId","confirmedAt","lastSeenAt")
        VALUES (${id()},${req.user.companyId},${body.supplierId},${supplierItemCode},${productId},${barcode||null},${body.description},${body.unitCost},1,${req.user.id},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT ("companyId","supplierId","supplierItemCode") DO UPDATE SET "productId"=EXCLUDED."productId","supplierBarcode"=COALESCE(EXCLUDED."supplierBarcode","SupplierProductMapping"."supplierBarcode"),"lastDescription"=EXCLUDED."lastDescription","lastUnitCost"=EXCLUDED."lastUnitCost","usageCount"="SupplierProductMapping"."usageCount"+1,"confirmedByUserId"=EXCLUDED."confirmedByUserId","confirmedAt"=CURRENT_TIMESTAMP,"lastSeenAt"=CURRENT_TIMESTAMP,"updatedAt"=CURRENT_TIMESTAMP`;
      return {id:productId,name:body.description,sku,barcode,reused:false};
    });
    res.status(product.reused?200:201).json({ok:true,product,message:product.reused?"Υπήρχε ήδη προϊόν για τη γραμμή και συνδέθηκε.":"Το νέο προϊόν δημιουργήθηκε. Η ποσότητα θα περάσει στην αποθήκη μόνο μετά την έγκριση του πρόχειρου."});
  }catch(error){next(error)}
});
router.get("/purchases/:documentId/margin-warnings",requireCompanyModule("INVENTORY"),async(req,res,next)=>{try{
 if(!canApprove(req))return res.sendStatus(403);
 const {storeId}=z.object({storeId:z.string().min(1).max(160)}).strict().parse(req.query);
 if(req.user.storeId&&req.user.storeId!==storeId)return res.sendStatus(403);
 const result=await prisma.$transaction(async tx=>{
  await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5000ms'");
  const [doc]=await tx.$queryRaw`SELECT d."id",d."storeId",d."documentType" FROM "PurchaseDocument" d JOIN "Store" st ON st."id"=d."storeId" AND st."companyId"=d."companyId" AND st."active"=TRUE WHERE d."id"=${req.params.documentId} AND d."companyId"=${req.user.companyId} AND d."storeId"=${storeId} LIMIT 1`;
  if(!doc)throw Object.assign(Error('Δεν βρέθηκε το παραστατικό στο κατάστημα.'),{status:404});
  const rows=await tx.$queryRaw`SELECT l.*,p."name" AS "productName",p."sku",COALESCE(sp."salePrice",p."salePrice") AS "currentSalePrice",CASE WHEN sp."vatDepartmentIdOverride" IS NULL THEN p."vatRate" ELSE vd."vatRate" END AS "marginVatRate" FROM "PurchaseDocumentLine" l JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${req.user.companyId} LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=${storeId} LEFT JOIN "ManagementVatDepartment" vd ON vd."id"=sp."vatDepartmentIdOverride" AND vd."companyId"=${req.user.companyId} WHERE l."purchaseDocumentId"=${doc.id}`;
  return {documentId:doc.id,storeId,marginWarnings:invoiceMarginWarnings({order:doc,lines:rows.map(r=>({...r,invoiceUnit:r.unit,stockUnitsPerInvoiceUnit:r.unitsPerPackage}))})};
 },{isolationLevel:'RepeatableRead',maxWait:2000,timeout:8000});res.set('Cache-Control','private, no-store');res.json(result);
}catch(e){next(e)}});

router.post("/purchases/:documentId/approve",requireCompanyModule("INVENTORY"),async(req,res,next)=>{
  try{
    if(!canApprove(req))return res.status(403).json({error:"Μόνο Ιδιοκτήτης ή Διαχειριστής μπορεί να εγκρίνει παραστατικό για την αποθήκη."});
    await ensureInvoiceCommonDraftSchema(prisma);
    const result=await prisma.$transaction(async tx=>{
      const scopes=await tx.$queryRaw`SELECT "storeId" FROM "PurchaseDocument" WHERE "id"=${req.params.documentId} AND "companyId"=${req.user.companyId} LIMIT 1`;
      if(!scopes[0])throw Object.assign(new Error("Δεν βρέθηκε το παραστατικό."),{status:404});
      if(req.body?.expectedStoreId!==undefined&&req.body.expectedStoreId!==scopes[0].storeId)
        throw Object.assign(new Error("Το παραστατικό ανήκει σε άλλο κατάστημα."),{status:404});
      await lockInvoiceStore(tx,req.user.companyId,scopes[0].storeId);
      const docs=await tx.$queryRaw`SELECT * FROM "PurchaseDocument" WHERE "id"=${req.params.documentId} AND "companyId"=${req.user.companyId} FOR UPDATE`;
      const doc=docs[0];
      if(!doc){const error=new Error("Δεν βρέθηκε το παραστατικό.");error.status=404;throw error}
      if(doc.status==="APPROVED")return {alreadyApproved:true,id:doc.id};
      if(doc.status!=="DRAFT"){const error=new Error("Το παραστατικό δεν είναι σε κατάσταση πρόχειρου ελέγχου.");error.status=409;throw error}
      if(doc.purchaseOrderId){
        const orders=await tx.$queryRaw`SELECT o."awaitingInvoice", EXISTS (
          SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id"
            AND (to_jsonb(l)->>'printedMeasureUnit' IS NOT NULL OR to_jsonb(l)->>'stockMeasureUnit' IS NOT NULL)
        ) AS "hasMeasuredLines" FROM "PurchaseOrder" o WHERE o."id"=${doc.purchaseOrderId} AND o."companyId"=${req.user.companyId} AND o."storeId"=${doc.storeId}`;
        if(orders[0]?.awaitingInvoice||orders[0]?.hasMeasuredLines)throw Object.assign(new Error("Η αγορά είναι προς έλεγχο. Χρησιμοποίησε την Τιμολόγηση στην ίδια αγορά."),{status:409,code:"INVOICE_AWAITING_OWNER_POSTING"});
      }
      await assertInvoiceStockAvailable(tx,{companyId:req.user.companyId,storeId:doc.storeId,sourceDocumentId:doc.id,orderId:doc.purchaseOrderId||null});
      const creditNote=doc.documentType==="CREDIT_NOTE",stockSign=creditNote?-1:1;
      const lines=await tx.$queryRaw`SELECT l.*,p."trackStock" FROM "PurchaseDocumentLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${req.user.companyId} WHERE l."purchaseDocumentId"=${doc.id} ORDER BY l."id"`;
      if(!lines.length){const error=new Error("Το παραστατικό δεν έχει γραμμές προϊόντων.");error.status=409;throw error}
      let learnedMappings=0;
      for(const line of lines){
        if(!line.productId)continue;
        const quantity=Number(line.quantity||0),unitsPerPackage=Number(line.unitsPerPackage||1),stockQuantity=stockSign*(line.unit==="PACKAGE"?quantity*unitsPerPackage:quantity);
        const perPieceCost=line.unit==="PACKAGE"?Number(line.unitCost||0)/unitsPerPackage:Number(line.unitCost||0);
        if(line.trackStock){
          await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","currentStock") VALUES (${id()},${doc.storeId},${line.productId},${stockQuantity}) ON CONFLICT ("storeId","productId") DO UPDATE SET "currentStock"="StoreProduct"."currentStock"+${stockQuantity},"updatedAt"=CURRENT_TIMESTAMP`;
          await tx.$executeRaw`INSERT INTO "StockMovement" ("id","storeId","productId","movementType","quantity","unitCost","sourceType","sourceId","note","createdByUserId") VALUES (${id()},${doc.storeId},${line.productId},${creditNote?'SUPPLIER_RETURN':'PURCHASE'},${stockQuantity},${perPieceCost},${creditNote?'CREDIT_NOTE_APPROVAL':'PURCHASE_APPROVAL'},${doc.id},${creditNote?'Πιστωτικό προμηθευτή — επιστροφή από αποθήκη':'Έγκριση πρόχειρου παραστατικού από BackOffice'},${req.user.id})`;
        }
        const supplierItemCode=normalizeSupplierItemCode(line.supplierItemCode);
        if(doc.supplierId)await tx.$executeRaw`INSERT INTO "SupplierProductLink" ("id","companyId","supplierId","productId","supplierCode","active","source","updatedBy","updatedByName") VALUES (${id()},${req.user.companyId},${doc.supplierId},${line.productId},${supplierItemCode||null},true,'INVOICE',${req.user.id},${req.user.fullName||req.user.email||'BackOffice'}) ON CONFLICT ("companyId","supplierId","productId") DO UPDATE SET "supplierCode"=COALESCE(NULLIF(EXCLUDED."supplierCode",''),"SupplierProductLink"."supplierCode"),"active"=true,"source"='INVOICE',"updatedBy"=EXCLUDED."updatedBy","updatedByName"=EXCLUDED."updatedByName","updatedAt"=CURRENT_TIMESTAMP`;
        if(doc.supplierId&&supplierItemCode){
          await tx.$executeRaw`
            INSERT INTO "SupplierProductMapping" ("id","companyId","supplierId","supplierItemCode","productId","supplierBarcode","lastDescription","unitsPerPackage","lastUnitCost","usageCount","confirmedByUserId","confirmedAt","lastSeenAt")
            VALUES (${id()},${req.user.companyId},${doc.supplierId},${supplierItemCode},${line.productId},${line.supplierBarcode||null},${line.description||null},${line.unit==="PACKAGE"?unitsPerPackage:null},${perPieceCost},1,${req.user.id},CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
            ON CONFLICT ("companyId","supplierId","supplierItemCode") DO UPDATE SET
              "productId"=EXCLUDED."productId",
              "supplierBarcode"=COALESCE(EXCLUDED."supplierBarcode","SupplierProductMapping"."supplierBarcode"),
              "lastDescription"=COALESCE(EXCLUDED."lastDescription","SupplierProductMapping"."lastDescription"),
              "unitsPerPackage"=COALESCE(EXCLUDED."unitsPerPackage","SupplierProductMapping"."unitsPerPackage"),
              "lastUnitCost"=COALESCE(EXCLUDED."lastUnitCost","SupplierProductMapping"."lastUnitCost"),
              "usageCount"="SupplierProductMapping"."usageCount"+1,
              "confirmedByUserId"=EXCLUDED."confirmedByUserId",
              "confirmedAt"=CURRENT_TIMESTAMP,
              "lastSeenAt"=CURRENT_TIMESTAMP,
              "updatedAt"=CURRENT_TIMESTAMP`;
          learnedMappings++;
        }
      }
      await tx.$executeRaw`UPDATE "PurchaseDocument" SET "status"='APPROVED',"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${doc.id} AND "companyId"=${req.user.companyId}`;
      await tx.$executeRaw`UPDATE "AiReaderJob" SET "status"='CONFIRMED',"updatedAt"=CURRENT_TIMESTAMP WHERE "purchaseDocumentId"=${doc.id} AND "companyId"=${req.user.companyId}`;
      await recordInvoiceStockPosting(tx,{companyId:req.user.companyId,storeId:doc.storeId,sourceDocumentId:doc.id,orderId:doc.purchaseOrderId||null,postedDocumentId:doc.id,path:"DOCUMENT_APPROVAL"});
      if(doc.purchaseOrderId){
        const fp=doc.supplierId&&doc.documentNumber?crypto.createHash("sha256").update(`${req.user.companyId}|${doc.supplierId}|${normalizeDocumentNumber(doc.documentNumber)}`).digest("hex"):null;
        await tx.$executeRaw`INSERT INTO "PurchaseOrderPosting"("orderId","companyId","supplierId","documentFingerprint","purchaseDocumentId","postedByUserId","postedByName") VALUES(${doc.purchaseOrderId},${req.user.companyId},${doc.supplierId},${fp},${doc.id},${req.user.id},${req.user.fullName||"BackOffice"})`;
        await tx.$executeRaw`UPDATE "PurchaseOrder" SET "status"='FINAL',"finalizedAt"=COALESCE("finalizedAt",NOW()),"updatedAt"=NOW() WHERE "id"=${doc.purchaseOrderId} AND "companyId"=${req.user.companyId} AND "storeId"=${doc.storeId} AND "status"='NEW'`;
      }
      return {alreadyApproved:false,id:doc.id,documentType:doc.documentType,creditNote,learnedMappings};
    });
    res.json({ok:true,...result,status:"APPROVED",stockUpdated:true});
  }catch(error){next(error)}
});

export default router;
