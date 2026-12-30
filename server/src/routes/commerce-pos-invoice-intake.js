import {assertSingleBarcode} from '../lib/product-barcode-codes.js';
import {fillDefaultVatDepartment} from "../lib/default-vat-department.js";
import {lockEditablePurchaseOrder} from "../services/purchase-order-reopen.js";
import {executeHotTableBootstrap} from "../hot-table-schema.js";
import crypto from "crypto";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {requireCompanyModule} from "../middleware/module-access.js";
import {stockConversionFromDescription} from "../lib/invoice-column-reading.js";
import {invoiceLineWithExcise,invoiceLineTaxAmounts} from "../lib/invoice-excise-intake.js";

const router=Router();
const id=()=>crypto.randomUUID();
const managers=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const normalizeDocumentNumber=value=>String(value||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");
const norm=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("el-GR").replace(/[^A-ZΑ-Ω0-9]/g,"");
const num=value=>{const n=Number(String(value??"").replace(/\s/g,"").replace(/\.(?=\d{3}(?:\D|$))/g,"").replace(",",".").replace(/[^0-9.-]/g,""));return Number.isFinite(n)?n:null};
const infoLinePattern=/(ΤΙΜΟΛΟΓΙΟ|INVOICE|ΗΜΕΡΟΜΗΝΙΑ|DATE|ΩΡΑ|ΑΦΜ|ΔΟΥ|ΕΠΩΝΥΜΙΑ|ΔΙΕΥΘΥΝΣΗ|ΤΗΛ|EMAIL|URL|ΣΕΙΡΑ|ΕΙΔΟΣΠΑΡΑΣΤΑΤΙΚΟΥ|ΣΤΟΙΧΕΙΑΠΕΛΑΤΗ|ΣΤΟΙΧΕΙΑΠΑΡΑΣΤΑΤΙΚΟΥ|ΣΥΝΟΛΟ|ΣΥΝΟΛΟΠΟΣΟΤΗΤΩΝ|SUBTOTAL|TOTAL|ΠΛΗΡΩΤΕΟ|ΚΑΘΑΡΗΑΞΙΑ|ΚΑΘΑΡΗ|ΑΞΙΑΦΠΑ|ΑΞΙΑΠΡΟΕΚΠΤ|ΦΠΑ|VAT|ΕΚΠΤΩΣΗ|ΕΚΠΤ|DISCOUNT|ΕΠΙΒΑΡΥΝΣ|ΜΕΤΑΦΟΡΙΚΑ|ΠΑΡΑΤΗΡΗΣ|ΑΝΑΛΥΣΗΦΠΑ)/;

function candidateInfo(value){
  const text=String(value||"").replace(/\s+/g," ").trim();
  if(!text||text.length<3)return {candidate:false,text,barcode:null,amounts:[]};
  const upper=norm(text);
  const barcode=(text.match(/(?:^|\D)(\d{8,14})(?:\D|$)/)||[])[1]||null;
  const amounts=(text.match(/\d{1,3}(?:\.\d{3})*(?:,\d{2,4})|\d+(?:[.,]\d{2,4})/g)||[]).map(num).filter(v=>v!==null&&v>=0);
  const hasLetters=/[A-Za-zΑ-Ωα-ω]/.test(text);
  const candidate=!infoLinePattern.test(upper)&&hasLetters&&(Boolean(barcode)||amounts.length>=1);
  return {candidate,text,barcode,amounts};
}

async function ensureColumns(){
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "settlementMode" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "paymentTransactionId" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseDocument" ADD COLUMN IF NOT EXISTS "purchaseOrderId" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "sourceType" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrder" ADD COLUMN IF NOT EXISTS "sourceDocumentId" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrRawText" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrConfidence" NUMERIC(6,3)`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "resolutionStatus" TEXT NOT NULL DEFAULT 'MATCHED'`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "detectedBarcode" TEXT`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrSequence" INTEGER`);
  await executeHotTableBootstrap(prisma,`ALTER TABLE "PurchaseOrderLine" ADD COLUMN IF NOT EXISTS "ocrLineType" TEXT NOT NULL DEFAULT 'PRODUCT'`);
}

function requireManager(req,res,next){
  if(req.user?.tokenType==="STORE_OPERATOR"||!managers.has(req.user?.role))return res.status(403).json({error:"Η επίλυση γραμμών τιμολογίου γίνεται μόνο από Ιδιοκτήτη ή Διαχειριστή."});
  next();
}

async function duplicateInvoice(tx,{companyId,supplierId,documentNumber}){
  const normalized=normalizeDocumentNumber(documentNumber);
  if(!supplierId||!normalized)return null;
  const orphans=await tx.$queryRaw`
    SELECT d."id"
    FROM "PurchaseDocument" d
    WHERE d."companyId"=${companyId} AND d."supplierId"=${supplierId}
      AND d."status"='DRAFT' AND d."sourceType"='POS_OCR_DRAFT'
      AND d."paymentTransactionId" IS NULL
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(d."documentNumber",'')),'\\s+','','g'))=${normalized}
      AND NOT EXISTS (
        SELECT 1 FROM "PurchaseOrder" o
        WHERE o."id"=d."purchaseOrderId" AND o."companyId"=d."companyId"
      )`;
  for(const orphan of orphans){
    await tx.$executeRaw`UPDATE "AiReaderJob" SET "purchaseDocumentId"=NULL,"status"='LOCAL_COMPLETE',"updatedAt"=CURRENT_TIMESTAMP WHERE "companyId"=${companyId} AND "purchaseDocumentId"=${orphan.id}`;
    await tx.$executeRaw`DELETE FROM "PurchaseDocument" WHERE "id"=${orphan.id} AND "companyId"=${companyId} AND "status"='DRAFT' AND "paymentTransactionId" IS NULL`;
  }
  const docs=await tx.$queryRaw`
    SELECT d."id",d."status",d."documentNumber",s."name" AS "storeName"
    FROM "PurchaseDocument" d
    LEFT JOIN "Store" s ON s."id"=d."storeId"
    WHERE d."companyId"=${companyId} AND d."supplierId"=${supplierId}
      AND d."status" IN ('DRAFT','APPROVED')
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(d."documentNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY d."documentDate" DESC LIMIT 1`;
  if(docs[0])return docs[0];
  const orders=await tx.$queryRaw`
    SELECT o."id",o."status",o."invoiceNumber" AS "documentNumber",s."name" AS "storeName"
    FROM "PurchaseOrder" o
    LEFT JOIN "Store" s ON s."id"=o."storeId"
    WHERE o."companyId"=${companyId} AND o."supplierId"=${supplierId}
      AND o."status" IN ('NEW','FINAL','INVOICED')
      AND UPPER(REGEXP_REPLACE(TRIM(COALESCE(o."invoiceNumber",'')),'\\s+','','g'))=${normalized}
    ORDER BY o."updatedAt" DESC LIMIT 1`;
  return orders[0]||null;
}

function candidateOcrRows(resultJson){
  const structured=Array.isArray(resultJson?.productLines)?resultJson.productLines:[];
  if(structured.length){
    return structured.slice(0,500).map((entry,index)=>{
      const quantity=Math.max(0,Number(entry?.quantity||0));
      const {netAmount,exciseTotal,vatRate,grossAmount}=invoiceLineWithExcise(entry);
      let unitCost=Math.max(0,Number(entry?.unitCost||0));
      if(!unitCost&&quantity>0&&netAmount>0)unitCost=netAmount/quantity;
      const code=String(entry?.code||"").trim();
      const description=String(entry?.description||entry?.rawText||"").replace(/^\s*\d{4,10}\s+/,'').replace(/\s+/g," ").trim();
      const barcode=String(entry?.barcode||"").trim()||null;
      const suppliedMultiplier=Number(entry?.stockUnitsPerInvoiceUnit??entry?.unitsPerPackage??0);
      // Stock is stored in the product's base unit: explicit TEM/TMX becomes
      // pieces, while printed KG/KGR becomes grams. Values such as 250ml and
      // 24x355ml deliberately do not match either rule.
      const conversion=stockConversionFromDescription(description,suppliedMultiplier,entry?.invoiceUnit||entry?.unit),rawPackageSize=conversion.multiplier;
      const invoiceUnit=String(entry?.invoiceUnit||entry?.unit||"").toUpperCase()==="PACKAGE"||rawPackageSize>1?"PACKAGE":"PIECE";
      const stockUnitsPerInvoiceUnit=invoiceUnit==="PACKAGE"?(rawPackageSize>0?rawPackageSize:0):1;
      return {sequence:index+1,text:String(entry?.rawText||description).trim(),description,barcode,code,unitCost,quantity,netAmount,exciseTotal,vatRate,grossAmount,invoiceUnit,stockUnitsPerInvoiceUnit,stockMeasure:conversion.stockMeasure,packSizeNeedsReview:invoiceUnit==="PACKAGE"&&stockUnitsPerInvoiceUnit<1,verifiedPiece:entry?.sourceColumnsVerified===true&&/^(PIECE|PCS|TEM|TMX|ΤΕΜ|ΤΜΧ)\.?$/i.test(String(entry?.invoiceUnit||entry?.unit||"").trim()),confidence:Number(entry?.confidence||resultJson?.aiConfidence||0),lineType:"PRODUCT",structured:true};
    }).filter(row=>row.description.length>=2);
  }
  const source=Array.isArray(resultJson?.lines)?resultJson.lines:[];
  const rows=[];
  for(const [index,entry] of source.entries()){
    const parsed=candidateInfo(entry?.text||"");
    if(!parsed.candidate)continue;
    const {text,barcode,amounts}=parsed;
    let description=text
      .replace(/(?:^|\D)\d{8,14}(?:\D|$)/g," ")
      .replace(/\s+\d{1,3}(?:\.\d{3})*(?:,\d{2,4})\s*€?\s*$/g,"")
      .replace(/\s+/g," ").trim();
    if(description.length<2)description=text;
    const unitCost=amounts.length?Number(amounts[amounts.length-1]||0):0;
    let quantity=1;
    const qMatch=text.match(/(?:^|\s)(\d{1,4}(?:[.,]\d{1,3})?)\s*(?:ΤΕΜ|ΤΜΧ|PCS|X|Χ)\b/i);
    if(qMatch){const q=num(qMatch[1]);if(q&&q>0)quantity=q;}
    rows.push({sequence:index+1,text,description,barcode,unitCost,quantity,confidence:Number(entry?.confidence||0),lineType:"PRODUCT",structured:false});
  }
  return rows.slice(0,500);
}

async function matchProducts(tx,companyId,supplierId,rows){
  const products=await tx.$queryRaw`
    SELECT p."id",p."name",p."vatRate",p."salePrice",p."costPrice",
      COALESCE((SELECT json_agg(pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS "barcodes"
    FROM "Product" p WHERE p."companyId"=${companyId} AND p."active"=true`;
  const byBarcode=new Map();
  for(const p of products)for(const barcode of p.barcodes||[])byBarcode.set(String(barcode),p);
  const byId=new Map(products.map(product=>[product.id,product]));
  const normalizeCode=value=>String(value||"").toLocaleUpperCase("el-GR").replace(/\s+/g,"");
  const codes=[...new Set(rows.map(row=>normalizeCode(row.code)).filter(Boolean))];
  const mappings=codes.length?await tx.$queryRaw`
    SELECT DISTINCT UPPER(REGEXP_REPLACE("supplierItemCode",'\\s+','','g')) AS "supplierItemCode",
      "productId","unitsPerPackage"
    FROM "SupplierProductMapping"
    WHERE "companyId"=${companyId} AND "supplierId"=${supplierId} AND "confirmedAt" IS NOT NULL
      AND UPPER(REGEXP_REPLACE("supplierItemCode",'\\s+','','g'))=ANY(${codes}::text[])`:[];
  const byCode=new Map();
  for(const mapping of mappings){
    const code=mapping.supplierItemCode;
    byCode.set(code,byCode.has(code)?null:mapping);
  }
  for(const row of rows){
    const code=normalizeCode(row.code);
    const mapping=byCode.get(code);
    if(mapping===null){
      row.product=null;
      continue;
    }
    const mappedProduct=byId.get(mapping?.productId);
    let product=mappedProduct||(row.barcode?byBarcode.get(String(row.barcode)):null);
    const pack=Number(mapping?.unitsPerPackage);
    if(mappedProduct&&!row.verifiedPiece&&row.stockUnitsPerInvoiceUnit<=1&&Number.isInteger(pack)&&pack>1&&pack<=100000){
      row.invoiceUnit="PACKAGE";
      row.stockUnitsPerInvoiceUnit=pack;
      row.packSizeNeedsReview=false;
    }
    if(!product){
      const key=norm(row.description);
      if(key.length>=4){
        const exact=products.find(p=>norm(p.name)===key);
        const contains=exact||products.find(p=>{const pk=norm(p.name);return key.length>=6&&pk.length>=6&&(pk.includes(key)||key.includes(pk));});
        product=contains||null;
      }
    }
    row.product=product||null;
  }
  return rows;
}

async function ownedOrder(companyId,orderId){
  const rows=await prisma.$queryRaw`SELECT "id","storeId","supplierId","status","sourceType","invoiceNumber" FROM "PurchaseOrder" WHERE "id"=${orderId} AND "companyId"=${companyId} LIMIT 1`;
  return rows[0]||null;
}
async function ownedLine(companyId,orderId,lineId){
  const rows=await prisma.$queryRaw`
    SELECT l.*,o."storeId",o."status",o."sourceType",o."reopenVersion"
    FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId"
    WHERE l."id"=${lineId} AND l."orderId"=${orderId} AND o."companyId"=${companyId} LIMIT 1`;
  return rows[0]||null;
}

router.use(async(req,res,next)=>{try{await ensureColumns();next()}catch(error){next(error)}});

router.post("/ai-reader/jobs/:jobId/pos-intake",requireCompanyModule("AI_READER"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{
  try{
    const body=z.object({supplierId:z.string().min(1),documentNumber:z.string().trim().min(1).max(80),documentDate:z.coerce.date().optional().nullable(),totalGross:z.coerce.number().positive().max(999999999),settlementMode:z.enum(["PAID","CREDIT"]),paymentTransactionId:z.string().trim().min(1).max(180).optional().nullable(),note:z.string().trim().max(500).optional().nullable()}).parse(req.body||{});
    const jobs=await prisma.$queryRaw`SELECT "id","storeId","status","purchaseDocumentId","resultJson" FROM "AiReaderJob" WHERE "id"=${req.params.jobId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    const job=jobs[0];
    if(!job)return res.status(404).json({error:"Δεν βρέθηκε η ανάγνωση του τιμολογίου."});
    if(job.purchaseDocumentId||["AWAITING_APPROVAL","CONFIRMED"].includes(job.status))return res.status(409).json({error:"Το τιμολόγιο έχει ήδη σταλεί στις Παραγγελίες & Αγορές."});
    if(req.user?.tokenType==="STORE_OPERATOR"&&req.user.storeId!==job.storeId)return res.status(403).json({error:"Το τιμολόγιο δεν ανήκει στο κατάστημα του χειριστή."});
    const supplier=await prisma.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "id"=${body.supplierId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;
    if(!supplier[0])return res.status(404).json({error:"Δεν βρέθηκε ο προμηθευτής."});

    const result=await prisma.$transaction(async tx=>{
      const locked=await tx.$queryRaw`SELECT "status","purchaseDocumentId" FROM "AiReaderJob" WHERE "id"=${job.id} AND "companyId"=${req.user.companyId} FOR UPDATE`;
      if(!locked[0]||locked[0].purchaseDocumentId||["AWAITING_APPROVAL","CONFIRMED"].includes(locked[0].status)){const error=new Error("Το τιμολόγιο έχει ήδη σταλεί στις Παραγγελίες & Αγορές.");error.status=409;throw error;}
      const duplicate=await duplicateInvoice(tx,{companyId:req.user.companyId,supplierId:body.supplierId,documentNumber:body.documentNumber});
      if(duplicate){const error=new Error(`Το τιμολόγιο ${body.documentNumber} υπάρχει ήδη${duplicate.storeName?` στο ${duplicate.storeName}`:""} (${duplicate.status}). Δεν δημιουργήθηκε δεύτερη εγγραφή.`);error.status=409;throw error;}
      let shift=null;
      if(body.settlementMode==="PAID"){
        const shifts=await tx.$queryRaw`SELECT "id" FROM "CashShiftSession" WHERE "companyId"=${req.user.companyId} AND "storeId"=${job.storeId} AND "status"='OPEN' ORDER BY "openedAt" DESC LIMIT 1 FOR UPDATE`;
        shift=shifts[0]||null;if(!shift){const error=new Error("Δεν υπάρχει ανοιχτή βάρδια. Πληρωμένο με μετρητά τιμολόγιο δεν μπορεί να καταχωρηθεί χωρίς ενεργή βάρδια.");error.status=409;throw error;}
      }
      const documentId=id(),orderId=id(),actor=req.user.fullName||"Χειριστής",createdByUserId=req.user?.tokenType==="STORE_OPERATOR"?null:req.user.id;
      await tx.$executeRaw`INSERT INTO "PurchaseDocument" ("id","companyId","storeId","supplierId","documentType","documentNumber","documentDate","totalNet","totalVat","totalGross","sourceType","status","createdByUserId","settlementMode","purchaseOrderId") VALUES (${documentId},${req.user.companyId},${job.storeId},${body.supplierId},'INVOICE',${body.documentNumber},${body.documentDate||new Date()},0,0,${body.totalGross},'POS_OCR_DRAFT','DRAFT',${createdByUserId},${body.settlementMode},${orderId})`;
      await tx.$executeRaw`INSERT INTO "PurchaseOrder" ("id","companyId","storeId","supplierId","status","invoiceNumber","description","createdByUserId","createdByName","updatedByName","sourceType","sourceDocumentId") VALUES (${orderId},${req.user.companyId},${job.storeId},${body.supplierId},'NEW',${body.documentNumber},${body.note||`OCR τιμολόγιο ${body.documentNumber} — έλεγχος πριν την οριστικοποίηση`},${createdByUserId},${actor},${actor},'POS_OCR_DRAFT',${documentId})`;

      const ocrRows=await matchProducts(tx,req.user.companyId,body.supplierId,candidateOcrRows(job.resultJson||{}));
      for(const row of ocrRows){
        const product=row.product;
        const quantity=row.structured?Math.max(0,Number(row.quantity||0)):Math.max(0.0001,Number(row.quantity||1));
        const unitCost=Math.max(0,Number(row.unitCost||0));
        const vatRate=row.structured?Math.max(0,Number(row.vatRate||0)):(product?Number(product.vatRate||0):0);
        const calculatedNet=quantity*unitCost;
        const netAmount=row.structured&&Number(row.netAmount||0)>0?Math.max(0,Number(row.netAmount)):calculatedNet;
        const structuredGross=row.structured?Math.max(0,Number(row.grossAmount||0)):0;
        const {exciseTotal,vatAmount,grossAmount}=invoiceLineTaxAmounts({netAmount,exciseTotal:row.structured?row.exciseTotal:0,grossAmount:structuredGross,vatRate});
        const resolutionStatus=product&&!row.packSizeNeedsReview?"MATCHED":"UNRESOLVED";
        await tx.$executeRaw`INSERT INTO "PurchaseOrderLine" ("id","orderId","productId","description","quantity","unitCost","discount1","discount2","discount3","exciseTotal","vatRate","gift","initialUnitCost","markupPercent","proposedSalePrice","netAmount","vatAmount","grossAmount","ocrRawText","ocrConfidence","resolutionStatus","detectedBarcode","ocrSequence","ocrLineType","supplierCode","invoiceUnit","stockUnitsPerInvoiceUnit") VALUES (${id()},${orderId},${product?.id||null},${row.description},${quantity},${unitCost},0,0,0,${exciseTotal},${vatRate},false,${unitCost},0,${Number(product?.salePrice||0)},${netAmount},${vatAmount},${grossAmount},${row.text},${row.confidence},${resolutionStatus},${row.barcode||null},${row.sequence},'PRODUCT',${row.code||null},${row.invoiceUnit||'PIECE'},${Number(row.stockUnitsPerInvoiceUnit||1)})`;
      }

      let paymentTransactionId=null;
      if(body.settlementMode==="PAID"){
        paymentTransactionId=body.paymentTransactionId||`pay_${crypto.createHash("sha256").update(`${req.user.companyId}:${job.storeId}:invoice:${documentId}`).digest("hex")}`;
        if(body.paymentTransactionId){
          const existing=await tx.$queryRaw`SELECT "id" FROM "StoreTransaction" WHERE "id"=${body.paymentTransactionId} AND "companyId"=${req.user.companyId} AND "storeId"=${job.storeId} AND "type"='SUPPLIER_PAYMENT' LIMIT 1 FOR UPDATE`;
          if(!existing[0]){const error=new Error("Δεν βρέθηκε η αρχική πληρωμή του τιμολογίου.");error.status=409;throw error;}
          await tx.$executeRaw`UPDATE "StoreTransaction" SET "attachmentMimeType"='application/vnd.myworkstation.purchase-document',"attachmentFilename"=${documentId},"description"=COALESCE("description",${body.note||`Πληρωμένο μετρητά τιμολόγιο ${body.documentNumber}`}) WHERE "id"=${body.paymentTransactionId} AND "companyId"=${req.user.companyId}`;
        }else await tx.$executeRaw`INSERT INTO "StoreTransaction" ("id","companyId","storeId","sessionId","type","amount","description","supplierId","supplierName","subtractFromShift","actorId","actorName","attachmentData","attachmentMimeType","attachmentFilename","attachmentChecksum") VALUES (${paymentTransactionId},${req.user.companyId},${job.storeId},${shift.id},'SUPPLIER_PAYMENT',${body.totalGross},${body.note||`Πληρωμένο μετρητά τιμολόγιο ${body.documentNumber} — αναμονή ελέγχου BackOffice`},${body.supplierId},${supplier[0].name},true,${req.user.id},${actor},NULL,'application/vnd.myworkstation.purchase-document',${documentId},${crypto.createHash("sha256").update(`invoice:${documentId}`).digest("hex")})`;
        await tx.$executeRaw`UPDATE "PurchaseDocument" SET "paymentTransactionId"=${paymentTransactionId} WHERE "id"=${documentId}`;
      }
      await tx.$executeRaw`UPDATE "AiReaderJob" SET "status"='AWAITING_APPROVAL',"purchaseDocumentId"=${documentId},"updatedAt"=CURRENT_TIMESTAMP WHERE "id"=${job.id}`;
      return {documentId,orderId,paymentTransactionId,lineCount:ocrRows.length,unresolved:ocrRows.filter(r=>!r.product).length};
    });

    res.status(201).json({ok:true,id:result.documentId,purchaseOrderId:result.orderId,status:"DRAFT",settlementMode:body.settlementMode,paymentRecorded:Boolean(result.paymentTransactionId),paymentTransactionId:result.paymentTransactionId,subtractFromShift:body.settlementMode==="PAID",stockUpdated:false,awaitingApproval:true,lineCount:result.lineCount,unresolvedLines:result.unresolved,message:body.settlementMode==="PAID"?`Το τιμολόγιο καταχωρίστηκε, αφαιρέθηκε από την ενεργή βάρδια και στάλθηκε στις Παραγγελίες & Αγορές για έλεγχο. ${result.unresolved} γραμμές χρειάζονται επίλυση. Η αποθήκη δεν ενημερώθηκε ακόμη.`:`Το τιμολόγιο καταχωρίστηκε με πίστωση και στάλθηκε στις Παραγγελίες & Αγορές για έλεγχο. ${result.unresolved} γραμμές χρειάζονται επίλυση. Δεν αφαιρέθηκε ποσό από τη βάρδια και η αποθήκη δεν ενημερώθηκε ακόμη.`});
  }catch(error){next(error)}
});

router.get("/purchase-orders/:orderId/ocr-lines",requireManager,async(req,res,next)=>{
  try{
    const order=await ownedOrder(req.user.companyId,req.params.orderId);if(!order)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
    const rows=await prisma.$queryRaw`
      SELECT l."id",l."productId",l."description",l."quantity",l."unitCost",l."vatRate",l."grossAmount",l."ocrRawText",l."ocrConfidence",l."resolutionStatus",l."detectedBarcode",l."ocrSequence",l."ocrLineType",p."name" AS "productName",p."sku",p."salePrice",p."costPrice",COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS "barcodes"
      FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" AND p."companyId"=${req.user.companyId}
      WHERE l."orderId"=${order.id} ORDER BY COALESCE(l."ocrSequence",2147483647),l."createdAt",l."id"`;
    if(order.sourceType==="POS_OCR_DRAFT"&&order.status==="NEW"){
      for(const row of rows){
        if(row.productId||row.resolutionStatus!=="UNRESOLVED")continue;
        if(row.ocrLineType==="PRODUCT")continue;
        if(candidateInfo(row.ocrRawText||row.description||"").candidate)continue;
        await prisma.$executeRaw`UPDATE "PurchaseOrderLine" SET "resolutionStatus"='INFO',"ocrLineType"='INFO',"unitCost"=0,"netAmount"=0,"vatAmount"=0,"grossAmount"=0,"updatedAt"=NOW() WHERE "id"=${row.id} AND "orderId"=${order.id}`;
        row.resolutionStatus="INFO";row.ocrLineType="INFO";row.unitCost=0;row.grossAmount=0;
      }
    }
    const visibleRows=order.sourceType==="POS_OCR_DRAFT"?rows.filter(r=>r.resolutionStatus!=="INFO"):rows;
    res.json({order,rows:visibleRows.map(r=>({...r,quantity:Number(r.quantity||0),unitCost:Number(r.unitCost||0),vatRate:Number(r.vatRate||0),grossAmount:Number(r.grossAmount||0),ocrConfidence:Number(r.ocrConfidence||0)})),unresolved:visibleRows.filter(r=>r.resolutionStatus==='UNRESOLVED').length});
  }catch(error){next(error)}
});

router.get("/purchase-orders/:orderId/ocr-lines/:lineId/search",requireManager,async(req,res,next)=>{
  try{
    const order=await ownedOrder(req.user.companyId,req.params.orderId);if(!order)return res.status(404).json({error:"Δεν βρέθηκε η παραγγελία."});
    const q=String(req.query.q||"").trim();if(q.length<2)return res.status(400).json({error:"Γράψε τουλάχιστον 2 χαρακτήρες ή barcode."});const like=`%${q}%`;
    const local=await prisma.$queryRaw`SELECT p."id",p."name",p."sku",p."vatRate",p."salePrice",p."costPrice",'LOCAL' AS "source",COALESCE((SELECT json_agg(pb."barcode" ORDER BY pb."barcode") FROM "ProductBarcode" pb WHERE pb."productId"=p."id"),'[]') AS "barcodes" FROM "Product" p WHERE p."companyId"=${req.user.companyId} AND p."active"=true AND (p."name" ILIKE ${like} OR p."sku" ILIKE ${like} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode" ILIKE ${like})) ORDER BY CASE WHEN p."sku"=${q} OR EXISTS(SELECT 1 FROM "ProductBarcode" pb WHERE pb."productId"=p."id" AND pb."barcode"=${q}) THEN 0 ELSE 1 END,p."name" LIMIT 30`;
    const master=await prisma.$queryRaw`SELECT mp."id",mp."name",mp."sourceCode" AS "sku",mp."vatRate",0::numeric AS "salePrice",0::numeric AS "costPrice",'MASTER_CATALOG' AS "source",COALESCE((SELECT json_agg(mb."barcode" ORDER BY mb."barcode") FROM "MasterProductBarcode" mb WHERE mb."masterProductId"=mp."id"),'[]') AS "barcodes" FROM "MasterProduct" mp WHERE mp."active"=true AND (mp."name" ILIKE ${like} OR mp."sourceCode" ILIKE ${like} OR EXISTS(SELECT 1 FROM "MasterProductBarcode" mb WHERE mb."masterProductId"=mp."id" AND mb."barcode" ILIKE ${like})) ORDER BY mp."name" LIMIT 20`;
    res.json({query:q,rows:[...local,...master].map(r=>({...r,vatRate:Number(r.vatRate||0),salePrice:Number(r.salePrice||0),costPrice:Number(r.costPrice||0)}))});
  }catch(error){next(error)}
});

router.post("/purchase-orders/:orderId/ocr-lines/:lineId/resolve-existing",requireManager,async(req,res,next)=>{
  try{
    const body=z.object({productId:z.string().min(1),addBarcode:z.boolean().optional().default(false),barcode:z.string().trim().max(80).optional().nullable()}).parse(req.body||{});
    const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});if(line.status!=="NEW")return res.status(409).json({error:"Αλλαγές αντιστοίχισης επιτρέπονται μόνο σε Νέα παραγγελία."});
    const products=await prisma.$queryRaw`SELECT "id","name","vatRate","salePrice","costPrice" FROM "Product" WHERE "id"=${body.productId} AND "companyId"=${req.user.companyId} AND "active"=true LIMIT 1`;const product=products[0];if(!product)return res.status(404).json({error:"Δεν βρέθηκε το προϊόν."});
    const barcode=String(body.barcode||line.detectedBarcode||"").trim();if(body.addBarcode)assertSingleBarcode(barcode);
    await prisma.$transaction(async tx=>{await lockEditablePurchaseOrder(tx,{id:line.orderId,companyId:req.user.companyId,storeId:line.storeId,reopenVersion:line.reopenVersion});
      if(body.addBarcode&&barcode){const duplicate=await tx.$queryRaw`SELECT p."id",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${req.user.companyId} AND pb."barcode"=${barcode} LIMIT 1`;if(duplicate[0]&&duplicate[0].id!==product.id){const error=new Error(`Το barcode ${barcode} ανήκει ήδη στο προϊόν «${duplicate[0].name}».`);error.status=409;throw error;}if(!duplicate[0])await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${id()},${product.id},${barcode},1)`;}
      const quantity=Math.max(0.0001,Number(line.quantity||1)),unitCost=Math.max(0,Number(line.unitCost||0)),vatRate=Number(product.vatRate||0),net=quantity*unitCost,vat=net*vatRate/100;
      await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${product.id},"vatRate"=${vatRate},"netAmount"=${net},"vatAmount"=${vat},"grossAmount"=${net+vat},"proposedSalePrice"=${Number(product.salePrice||0)},"resolutionStatus"='MATCHED',"updatedAt"=NOW() WHERE "id"=${line.id}`;
    });
    res.json({ok:true,product:{id:product.id,name:product.name},barcodeAdded:Boolean(body.addBarcode&&barcode)});
  }catch(error){next(error)}
});

router.post("/purchase-orders/:orderId/ocr-lines/:lineId/create-product",requireManager,async(req,res,next)=>{
  try{
    const body=z.object({name:z.string().trim().min(2).max(250),barcode:z.string().trim().max(80).optional().nullable(),vatRate:z.coerce.number().min(0).max(100).default(24),salePrice:z.coerce.number().min(0).default(0),categoryId:z.string().optional().nullable()}).parse(req.body||{});
    const line=await ownedLine(req.user.companyId,req.params.orderId,req.params.lineId);if(!line)return res.status(404).json({error:"Δεν βρέθηκε η γραμμή."});if(line.status!=="NEW")return res.status(409).json({error:"Νέο προϊόν από τιμολόγιο δημιουργείται μόνο πριν την Οριστικοποίηση."});
    const barcode=String(body.barcode||line.detectedBarcode||"").trim();assertSingleBarcode(barcode);if(barcode){const d=await prisma.$queryRaw`SELECT p."id",p."name" FROM "ProductBarcode" pb JOIN "Product" p ON p."id"=pb."productId" WHERE p."companyId"=${req.user.companyId} AND pb."barcode"=${barcode} LIMIT 1`;if(d[0])return res.status(409).json({error:`Το barcode υπάρχει ήδη στο «${d[0].name}». Χρησιμοποίησε Συγχώνευση/Αντιστοίχιση.`});}
    const productId=id();
    await prisma.$transaction(async tx=>{await lockEditablePurchaseOrder(tx,{id:line.orderId,companyId:req.user.companyId,storeId:line.storeId,reopenVersion:line.reopenVersion});
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${req.user.companyId+':product-sku'}))`;
      const nextSkuRows=await tx.$queryRaw`SELECT COALESCE(MAX(CASE WHEN "sku" ~ '^[0-8]?[0-9]{1,6}$' THEN "sku"::bigint END),10000)+1 AS "next" FROM "Product" WHERE "companyId"=${req.user.companyId}`;const sku=String(nextSkuRows[0]?.next||10001);
      await tx.$executeRaw`INSERT INTO "Product" ("id","companyId","categoryId","sku","name","unit","vatRate","vatVerified","salePrice","costPrice","trackStock","active") VALUES (${productId},${req.user.companyId},${body.categoryId||null},${sku},${body.name},'PIECE',${body.vatRate},true,${body.salePrice},${Number(line.unitCost||0)},true,true)`;
      await fillDefaultVatDepartment(tx,{companyId:req.user.companyId,productId,vatRate:body.vatRate});
      if(barcode)await tx.$executeRaw`INSERT INTO "ProductBarcode" ("id","productId","barcode","unitMultiplier") VALUES (${id()},${productId},${barcode},1)`;
      await tx.$executeRaw`INSERT INTO "StoreProduct" ("id","storeId","productId","salePrice","currentStock","active") VALUES (${id()},${line.storeId},${productId},${body.salePrice},0,true) ON CONFLICT ("storeId","productId") DO NOTHING`;
      const quantity=Math.max(0.0001,Number(line.quantity||1)),unitCost=Math.max(0,Number(line.unitCost||0)),net=quantity*unitCost,vat=net*body.vatRate/100;
      await tx.$executeRaw`UPDATE "PurchaseOrderLine" SET "productId"=${productId},"description"=${body.name},"vatRate"=${body.vatRate},"netAmount"=${net},"vatAmount"=${vat},"grossAmount"=${net+vat},"proposedSalePrice"=${body.salePrice},"resolutionStatus"='MATCHED',"updatedAt"=NOW() WHERE "id"=${line.id}`;
    });
    res.status(201).json({ok:true,productId});
  }catch(error){next(error)}
});

export default router;
