import {Prisma} from "@prisma/client";
import {ensureInvoiceCommonDraftSchema} from "../lib/invoice-common-draft.js";
import {ensureMyDataBranchSchema,hasMyDataBranchMappings,readMyDataBranchForStore} from "../services/mydata-store-branch.js";
import {readMyDataPdfDraftReadiness} from '../lib/mydata-pdf-draft-readiness.js';
import {greeceDateInput,greeceExportRows} from "../../../shared/greece-time.mjs";
import {requireStaffAction,requireStaffGrant} from '../services/backoffice-staff-access.js';
import {assertCustomerDemoOutboundAllowed,isCustomerDemoTenant} from "../customer-demo-runtime.js";
import {backgroundDrain} from "../server-shutdown.js";
import crypto from "crypto";
import * as XLSX from "../lib/xlsx.js";
import {z} from "zod";
import {Router} from "express";
import {prisma} from "../prisma.js";
import {companyModuleState,requireCompanyModule} from "../middleware/module-access.js";
import {posPurchaseOrderAccess,readPosOrdersProfile} from "../middleware/pos-purchase-order-access.js";
import {decryptStoreIntegrationCredentials,ensureStoreIntegrationSchema} from "./platform-store-integrations.js";
import {invoiceNodes,invoiceRecipientBranch,invoiceSummary,myDataError,nextPage,unwrapMyDataXml} from "../mydata-xml.js";
import {myDataHttpError} from "../mydata-http-error.js";
import {archiveQuery,archiveExportRows,archiveReportHtml} from "../invoice-archive.js";
import {linkStoredPosInvoicePhotos} from "../lib/pos-unlinked-mydata.js";
import {findEnteredPurchases} from "../lib/mydata-entered-purchases.js";
import {downloadDraftOriginal,originalCanBeDownloaded} from "../lib/mydata-draft-original.js";
import {prefillMyDataDraftFromParochosDetail,LOCAL_PDF_READERS_VERSION,prefillMyDataDraftFromProviderViewer,prefillMyDataDraftFromXml,myDataXmlHasItemLines,myDataOriginalRetryPending,acquireOriginal,createStoredMyDataReviewDraft,createViewerOnlyXmlDrafts,myDataViewerOnlyMessage,myDataXmlDraftProvider,prepareMyDataXmlReviewDraft,replayPanormouNovemberXmlDrafts,fetchStaffMyDataInboxOriginal,prefillStoredMyDataDraft,providerOriginalRecoveryLinkPattern} from "../mydata-original.js";
import {lifecycleContext,withLifecycleContext} from '../services/store-lifecycle-context.js';
import {assertLifecycleMutation,readLifecycleGeneration,lifecycleMyDataLockKey} from '../services/store-lifecycle-generation.js';

import {myDataReceivingScope,readMyDataReceivingContinuation,saveMyDataReceivingContinuation} from "../services/mydata-receiving-continuation.js";
import {applySupplierExpenseRules} from "../lib/supplier-expense-rule.js";

const router=Router();
let schemaPromise;
const xmlDraftLabCompanyId="cmulmjjoa000oqlbfyi0h53ju";
const xmlDraftLabStoreId="cmulmjjoc000qqlbf2bn2ifj0";

function canSync(req){return req.user?.tokenType!=="STORE_OPERATOR"&&["SUPER_ADMIN","OWNER","ADMIN","MANAGER"].includes(req.user?.role)}
async function ensureSchema(){
  if(!schemaPromise)schemaPromise=(async()=>{
    await prisma.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "MyDataInboundDocument" (
      "id" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"storeId" TEXT NOT NULL,"inboxId" TEXT NOT NULL,
      "mark" TEXT NOT NULL,"uid" TEXT,"issuerVat" TEXT,"counterpartVat" TEXT,"series" TEXT,"documentNumber" TEXT,
      "issueDate" DATE,"invoiceType" TEXT,"currency" TEXT,"totalNet" DECIMAL(14,4) NOT NULL DEFAULT 0,
      "totalVat" DECIMAL(14,4) NOT NULL DEFAULT 0,"totalGross" DECIMAL(14,4) NOT NULL DEFAULT 0,
      "rawPayload" JSONB NOT NULL,"fetchedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE ("companyId","mark"), UNIQUE ("inboxId"))`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "MyDataInboundDocument_store_date_idx" ON "MyDataInboundDocument" ("storeId","issueDate" DESC)`);
  })().catch(error=>{schemaPromise=undefined;throw error});
  return schemaPromise;
}
const endpoint=environment=>environment==="SANDBOX"?"https://mydataapidev.aade.gr/RequestDocs":"https://mydatapi.aade.gr/myDATA/RequestDocs";
function syncError(message,status=502){const error=new Error(message);error.status=status;return error}

router.post("/documents/inbox/:inboxId/provider-original",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  const capability="invoices.fetch-original";
  const {storeId}=z.object({storeId:z.string().min(1).max(160)}).strict().parse(req.body);
  const {companyId,id:actorId}=req.user,inboxId=req.params.inboxId;
  if(req.user.staffAccess!==true||req.user.storeId!==storeId||req.staffGrant?.capability!==capability||!inboxId||inboxId.length>160)
    throw syncError("Δεν επιτρέπεται λήψη πρωτοτύπου σε αυτό το κατάστημα.",403);
  await ensureSchema();
  const result=await fetchStaffMyDataInboxOriginal(prisma,{companyId,storeId,inboxId,actorId},
    db=>requireStaffAction(db,req,storeId,capability));
  res.json(result);
}catch(error){next(error)}});

router.post("/documents/inbox/:inboxId/original",requireCompanyModule("DOCUMENTS"),requireCompanyModule("AI_READER"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{try{
  if(!canSync(req))return res.status(403).json({error:"Ο έλεγχος επιτρέπεται μόνο σε εξουσιοδοτημένο χρήστη BackOffice."});
  const store=await prisma.store.findFirst({where:{id:String(req.body?.storeId||""),companyId:req.user.companyId},select:{id:true}});
  if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});
  await ensureSchema();
  if(req.body?.storedXmlReview===true){
    // 26/12/2026: credit notes only when the caller asks for them explicitly (Claude tool).
    const result=await createStoredMyDataReviewDraft(prisma,{companyId:req.user.companyId,storeId:store.id,inboxId:req.params.inboxId,actorId:req.user.id,includeCredits:req.body.includeCredits===true,
      // 28/12/2026: owner request from the Claude tool; the supplier is chosen later in the draft.
      allowMissingSupplier:req.body.ownerDraft===true,includeStoredPdf:req.body.ownerDraft===true});
    return res.json(result);
  }
  const result=await acquireOriginal(prisma,req.user.companyId,store.id,req.params.inboxId,req.user.id,true);
  const pdfReadiness=await readMyDataPdfDraftReadiness(prisma,{companyId:req.user.companyId,storeId:store.id,inboxId:req.params.inboxId,orderId:result.reconciliationRequired?null:result.purchaseOrderId});
  res.json({...result,pdfReadiness});
}catch(error){next(error)}});

router.post("/documents/mydata/orders/:orderId/prefill",
  (req,res,next)=>req.user?.tokenType==="STORE_OPERATOR"?posPurchaseOrderAccess(req,res,next):next(),
  requireCompanyModule("DOCUMENTS"),requireCompanyModule("AI_READER"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{try{
  if(req.user.staffAccess===true){
    const storeId=req.body?.storeId;
    if(typeof storeId!=="string"||!storeId||storeId.length>160)throw syncError("Επίλεξε κατάστημα.",400);
    if(req.user.storeId!==storeId||req.staffGrant?.capability!=="invoices.mydata-prefill")throw syncError("Δεν επιτρέπεται η συμπλήρωση σε αυτό το κατάστημα.",403);
    const {companyId,id:actorId}=req.user,orderId=req.params.orderId;
    return res.json(await prefillStoredMyDataDraft(prisma,{companyId,storeId,orderId,actorId},
      tx=>requireStaffAction(tx,req,storeId,"invoices.mydata-prefill")));
  }
  if(req.user.tokenType==="STORE_OPERATOR"){
    const {companyId,storeId}=req.posPurchaseOrderAccess;
    const {id:actorId,operatorId}=req.user,orderId=req.params.orderId;
    return res.json(await prefillStoredMyDataDraft(prisma,{companyId,storeId,orderId,actorId,operatorId},async tx=>{
      if(!await readPosOrdersProfile(tx,req.user))throw syncError("Δεν έχεις δικαίωμα συμπλήρωσης τιμολογίου στο POS.",403);
    }));
  }
  if(!canSync(req))return res.status(403).json({error:"Η συμπλήρωση επιτρέπεται μόνο σε εξουσιοδοτημένο χρήστη BackOffice."});
  const companyId=req.user.companyId,storeId=String(req.body?.storeId||""),orderId=req.params.orderId;
  await ensureSchema();
  const rows=await prisma.$queryRaw`
    SELECT m."inboxId" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND o."id"=${orderId}
      AND o."status"='NEW' AND i."status"='IN_REVIEW' AND i."attachmentId" IS NOT NULL
    LIMIT 2`;
  if(rows.length!==1)return res.status(409).json({error:"Δεν βρέθηκε μοναδικό ανοιχτό πρόχειρο myDATA με συνημμένο πρωτότυπο."});
  const result=await acquireOriginal(prisma,companyId,storeId,rows[0].inboxId,req.user.id,true,async()=>{
    throw syncError("Το συνημμένο πρωτότυπο δεν είναι πλέον διαθέσιμο.",409);
  });
  if(result.reconciliationRequired||result.purchaseOrderId!==orderId)return res.json({reconciliationRequired:true});
  const counts=await prisma.$queryRaw`SELECT COUNT(*)::int AS "lineCount" FROM "PurchaseOrderLine" l JOIN "PurchaseOrder" o ON o."id"=l."orderId" WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."storeId"=${storeId}`;
  res.json({lineCount:counts[0].lineCount,...(!counts[0].lineCount&&result.prefillReason?{prefillReason:result.prefillReason}:{})});
}catch(error){next(error)}});

router.get("/documents/inbox/archive",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  if(!canSync(req)&&!(req.user.staffAccess===true&&req.staffGrant?.capability==='invoices.read'))return res.status(403).json({error:"Το αρχείο επιτρέπεται μόνο σε εξουσιοδοτημένο χρήστη BackOffice."});
  const store=await prisma.store.findFirst({where:{id:String(req.query.storeId||""),companyId:req.user.companyId},select:{id:true,name:true}});
  if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});
  await ensureSchema();
  const format=req.query.format||"",exporting=["xlsx","pdf"].includes(format);
  if(format&&!exporting)return res.status(400).json({error:"Μη έγκυρη μορφή εξαγωγής."});
  const offset=exporting?0:Math.max(0,Math.floor(Number(req.query.offset)||0));
  const filters={processing:req.query.processing,q:req.query.q,supplier:req.query.supplier,date:req.query.date,dateFrom:req.query.dateFrom,dateTo:req.query.dateTo,receivedToday:req.query.receivedToday==="true",receivedBeforeToday:req.query.receivedBeforeToday==="true",id:req.query.id,limit:exporting?20001:100,offset};
  const [paymentSchema]=await prisma.$queryRaw`SELECT to_regclass('"SupplierPaymentAllocation"') IS NOT NULL AND to_regclass('"SupplierPaymentSettlement"') IS NOT NULL AS available`;
  const query=archiveQuery(req.user.companyId,store.id,filters,false,paymentSchema?.available===true),count=archiveQuery(req.user.companyId,store.id,filters,true),all=archiveQuery(req.user.companyId,store.id,{processing:filters.processing,receivedToday:filters.receivedToday,receivedBeforeToday:filters.receivedBeforeToday},true);
  const [rows,counts,totals]=await Promise.all([prisma.$queryRawUnsafe(query.sql,...query.values),prisma.$queryRawUnsafe(count.sql,...count.values),prisma.$queryRawUnsafe(all.sql,...all.values)]);
  if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,store.id,'invoices.read');
  if(exporting){
    if(rows.length>20000)return res.status(409).json({error:"Η εξαγωγή ξεπερνά 20.000 εγγραφές. Περιορίστε με ημερομηνία ή προμηθευτή."});
    if(format==="pdf")return res.json({html:archiveReportHtml(rows,store.name),count:rows.length});
    const workbook=XLSX.utils.book_new(),sheet=XLSX.utils.json_to_sheet(greeceExportRows(archiveExportRows(rows)));
    sheet["!cols"]=[{wch:14},{wch:25},{wch:42},{wch:15},{wch:14},{wch:18},{wch:22},{wch:16},{wch:12},{wch:16},{wch:12},{wch:34},{wch:25},{wch:60}];
    XLSX.utils.book_append_sheet(workbook,sheet,"Παραστατικά");
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet([["Κατάστημα",store.name],["Πλήθος",rows.length],["Περιεχόμενο","Στοιχεία θυρίδας/myDATA. Δεν είναι πρωτότυπα PDF ή τελικές καταχωρίσεις."],["Φίλτρα",JSON.stringify({processing:filters.processing||"ALL",q:filters.q||"",supplier:filters.supplier||"",date:filters.date||"",dateFrom:filters.dateFrom||"",dateTo:filters.dateTo||"",receivedToday:filters.receivedToday,receivedBeforeToday:filters.receivedBeforeToday})]]),"Πληροφορίες");
    const buffer=XLSX.write(workbook,{type:"buffer",bookType:"xlsx"});
    return res.json({filename:"mydata-invoices.xlsx",mimeType:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",dataUrl:`data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString("base64")}`,count:rows.length});
  }
  const suppliers=await prisma.$queryRaw`SELECT DISTINCT s."name" FROM "DocumentInbox" i JOIN "Supplier" s ON s."id"=i."supplierId" AND s."companyId"=i."companyId" WHERE i."companyId"=${req.user.companyId} AND i."storeId"=${store.id} ORDER BY s."name"`;
  if(req.user.staffAccess===true)await requireStaffGrant(prisma,req.user,store.id,'invoices.read');
  res.json({items:rows,total:counts[0]?.count||0,archiveTotal:totals[0]?.count||0,offset,limit:100,suppliers:suppliers.map(s=>s.name)});
}catch(error){next(error)}});

const syncInFlight=new Map(),syncStatus=new Map();
const syncStatusKey=(companyId,storeId,generation)=>JSON.stringify([companyId,storeId,generation]);
const delegatedSyncCapability="invoices.sync-mydata";
export async function verifyDelegatedMyDataSync(db,req,verify=requireStaffAction){
  const {companyId,storeId}=req.user;
  if(req.user.staffAccess!==true||!companyId||!storeId||storeId!==req.body?.storeId||req.staffGrant?.capability!==delegatedSyncCapability)
    throw syncError("Δεν επιτρέπεται συγχρονισμός myDATA σε αυτό το κατάστημα.",403);
  await verify(db,req,storeId,delegatedSyncCapability);
  return resolveMyDataRecipientBranch(db,companyId,storeId,true);
}
const missingMyDataBranch=()=>syncError("Ο Ιδιοκτήτης πρέπει να αντιστοιχίσει το υποκατάστημα myDATA πριν από τη λήψη.",409);
async function resolveMyDataRecipientBranch(db,companyId,storeId,delegated){
  const branch=await readMyDataBranchForStore(db,companyId,storeId);
  if(branch!==null)return branch;
  if(await hasMyDataBranchMappings(db,companyId))throw missingMyDataBranch();
  if(!delegated)return null;
  const stores=await db.store.findMany({where:{companyId},select:{id:true},take:2});
  if(stores.length===1&&stores[0].id===storeId)return null;
  throw missingMyDataBranch();
}
// 22/12/2026: βλ. syncMyDataStore — γραμμές από το XML για άδεια πρόχειρα χωρίς PDF (κεντρικά).
export async function prefillEmptyDraftsFromXml(db,req,storeId,{limit=20,prefill=prefillMyDataDraftFromXml}={}){
  const modules=req.license?.activeModules||[];
  if(!(req.license?.superAdminBypass||modules.includes("INVENTORY")))return 0;
  const companyId=req.user.companyId;
  const rows=await db.$queryRaw`
    SELECT m."inboxId",o."id" AS "orderId",m."rawPayload"->>'xml' AS "xml" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId}
      AND i."attachmentId" IS NULL AND i."status"='IN_REVIEW' AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT'
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'xmlLinesPrefillChecked' IS NULL
      AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?invoiceDetails'
      AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
    ORDER BY m."fetchedAt",m."id" LIMIT ${limit}`;
  let filled=0;
  for(const row of rows){
    if(!myDataXmlHasItemLines(row.xml)){await markXmlLinesChecked(db,companyId,storeId,row.inboxId);continue}
    let lineCount=0,transient=false;
    try{lineCount=(await prefill(db,{companyId,storeId,orderId:row.orderId,actorId:req.user.id},async()=>{}))?.lineCount||0}
    catch(cause){transient=!(Number(cause?.status)>=400&&Number(cause?.status)<500)}
    if(lineCount>0)filled++;
    // Ένα προσωρινό σφάλμα (βάση/κλείδωμα) αφήνει το πρόχειρο για την επόμενη λήψη.
    if(!transient)await markXmlLinesChecked(db,companyId,storeId,row.inboxId);
  }
  return filled;
}
// 31/12/2026: πρώτα τα πρόχειρα χωρίς γραμμές και μετά το myDATA τους. Αλλιώς ανοίγει το XML κάθε προχείρου
// του καταστήματος (ΚΑΤ: 1.200 πρόχειρα για 20 κενά, 2–4 δευτ. ανά ερώτημα, κάθε 15 λεπτά).
const emptyMyDataDraftsSql=(companyId,storeId)=>Prisma.sql`"emptyDraft" AS MATERIALIZED (
      SELECT o."id" FROM "PurchaseOrder" o
      WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT'
        AND COALESCE(to_jsonb(o)->>'reopenVersion','0')='0'
        AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id"))`;
// 25/12/2026: πρόχειρα myDATA με αποθηκευμένο PDF και χωρίς γραμμές ξαναδοκιμάζονται μία φορά
// με τους τοπικούς αναγνώστες κάθε φορά που αλλάζει η έκδοσή τους (νέος πάροχος/μορφή), κεντρικά
// σε κάθε λήψη myDATA (και στην αυτόματη ανά 15′). Χωρίς AI/wallet, χωρίς απόθεμα, το πρόχειρο μένει NEW.
// 28/12/2026: τα νεότερα πρώτα. Με εκατοντάδες παλιά άδεια πρόχειρα (ΚΑΤ: 211, από τον Οκτώβριο) η ουρά
// ξεκινούσε από τα παλαιότερα σε κάθε νέα έκδοση και δεν έφτανε ποτέ στα πρόσφατα τιμολόγια.
export async function prefillEmptyDraftsFromStoredPdf(db,req,storeId,{limit=20,prefill=prefillStoredMyDataDraft,version=LOCAL_PDF_READERS_VERSION}={}){
  const modules=req.license?.activeModules||[];
  if(!(req.license?.superAdminBypass||modules.includes("INVENTORY")))return 0;
  const companyId=req.user.companyId;
  const rows=await db.$queryRaw`
    WITH ${emptyMyDataDraftsSql(companyId,storeId)}
    SELECT m."inboxId",o."id" AS "orderId" FROM "emptyDraft" o
    JOIN "MyDataInboundDocument" m ON m."rawPayload"->>'mydataDraftOrderId'=o."id" AND m."companyId"=${companyId} AND m."storeId"=${storeId}
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE i."attachmentId" IS NOT NULL AND i."status"='IN_REVIEW'
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'pdfLinesPrefillVersion' IS DISTINCT FROM ${version}
    ORDER BY m."issueDate" DESC,m."fetchedAt" DESC,m."id" LIMIT ${limit}`;
  let filled=0;
  for(const row of rows){
    let lineCount=0,transient=false;
    try{lineCount=(await prefill(db,{companyId,storeId,orderId:row.orderId,actorId:req.user.id},async()=>{}))?.lineCount||0}
    catch(cause){transient=!(Number(cause?.status)>=400&&Number(cause?.status)<500)}
    if(lineCount>0)filled++;
    if(!transient)await db.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('pdfLinesPrefillVersion',${version}::text)
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${row.inboxId}`;
  }
  return filled;
}
// Ένα σφάλμα του κανόνα εξόδων δεν σταματά ποτέ τη λήψη myDATA· το πρόχειρο μένει για την επόμενη.
// 27/12/2026: κενά πρόχειρα srv2.parochos.gr (π.χ. ZAGKAS, «Απώλεια Διασύνδεσης»): γραμμές από το αναλυτικό
// XML του παρόχου, κεντρικά σε κάθε λήψη myDATA (και στην αυτόματη ανά 15′). Ένα πρόχειρο δοκιμάζεται
// έως 3 φορές όταν ο πάροχος δεν απαντά· αλλιώς μία. Χωρίς AI, χωρίς απόθεμα, το πρόχειρο μένει NEW.
export async function prefillEmptyDraftsFromParochosDetail(db,req,storeId,{limit=10,prefill=prefillMyDataDraftFromParochosDetail}={}){
  const modules=req.license?.activeModules||[];
  if(!(req.license?.superAdminBypass||modules.includes("INVENTORY")))return 0;
  const companyId=req.user.companyId;
  const rows=await db.$queryRaw`
    SELECT m."inboxId",o."id" AS "orderId",COALESCE((m."rawPayload"->>'providerDetailAttempts')::int,0) AS "attempts" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId}
      AND i."attachmentId" IS NULL AND i."status"='IN_REVIEW' AND o."status"='NEW' AND o."sourceType"='POS_OCR_DRAFT'
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'providerDetailChecked' IS NULL
      AND m."rawPayload"->>'xml' ~ 'https://srv2[.]parochos[.]gr/fd/[0-9a-f]{32}:[0-9]'
      AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
    ORDER BY m."fetchedAt",m."id" LIMIT ${limit}`;
  let filled=0;
  for(const row of rows){
    let result={},transient=false;
    try{result=(await prefill(db,{companyId,storeId,orderId:row.orderId,actorId:req.user.id},async()=>{}))||{}}
    catch(cause){transient=!(Number(cause?.status)>=400&&Number(cause?.status)<500)}
    if(result.lineCount>0)filled++;
    if(transient)continue;
    const attempts=Number(row.attempts)+1,done=!result.transient||attempts>=3;
    await db.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('providerDetailAttempts',${attempts}::int)
      ||CASE WHEN ${done} THEN jsonb_build_object('providerDetailChecked','true') ELSE '{}'::jsonb END
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${row.inboxId}`;
  }
  return filled;
}
async function parochosDetailForStore(db,req,storeId){
  try{return await prefillEmptyDraftsFromParochosDetail(db,req,storeId)}catch{return 0}
}
// 30/12/2026: κενά πρόχειρα eskap.gr (π.χ. BAZAAR EXPRESS / ΜΑΡΗΣ): ο πάροχος δεν δίνει PDF, μόνο σελίδα
// με τις γραμμές. Κεντρικά σε κάθε λήψη myDATA· έως 3 φορές όταν η σελίδα δεν απαντά, αλλιώς μία.
// Χωρίς AI, χωρίς απόθεμα, το πρόχειρο μένει NEW. Πρόχειρο με γραμμές (ή σβησμένες) δεν αγγίζεται.
export async function prefillEmptyDraftsFromEskapViewer(db,req,storeId,{limit=10,prefill=prefillMyDataDraftFromProviderViewer}={}){
  const modules=req.license?.activeModules||[];
  if(!(req.license?.superAdminBypass||modules.includes("INVENTORY")))return 0;
  const companyId=req.user.companyId;
  const rows=await db.$queryRaw`
    WITH ${emptyMyDataDraftsSql(companyId,storeId)}
    SELECT m."inboxId",o."id" AS "orderId",COALESCE((m."rawPayload"->>'eskapViewerAttempts')::int,0) AS "attempts" FROM "emptyDraft" o
    JOIN "MyDataInboundDocument" m ON m."rawPayload"->>'mydataDraftOrderId'=o."id" AND m."companyId"=${companyId} AND m."storeId"=${storeId}
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE i."attachmentId" IS NULL AND i."status"='IN_REVIEW'
      AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'eskapViewerChecked' IS NULL
      AND m."rawPayload"->'printedEconomicsReview' IS NULL
      AND m."rawPayload"->>'xml' ~ 'https://www[.]eskap[.]gr/invoice/[A-Za-z0-9]{20,64}<'
    ORDER BY m."fetchedAt",m."id" LIMIT ${limit}`;
  let filled=0;
  for(const row of rows){
    let result={},transient=false;
    try{result=(await prefill(db,{companyId,storeId,orderId:row.orderId,actorId:req.user.id},async()=>{}))||{}}
    catch(cause){transient=!(Number(cause?.status)>=400&&Number(cause?.status)<500)}
    if(result.lineCount>0)filled++;
    if(transient)continue;
    const attempts=Number(row.attempts)+1,done=!result.transient||attempts>=3;
    await db.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('eskapViewerAttempts',${attempts}::int)
      ||CASE WHEN ${done} THEN jsonb_build_object('eskapViewerChecked','true') ELSE '{}'::jsonb END
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${row.inboxId}`;
  }
  return filled;
}
async function eskapViewerForStore(db,req,storeId){
  try{return await prefillEmptyDraftsFromEskapViewer(db,req,storeId)}catch{return 0}
}
async function supplierExpensesForStore(db,req,storeId){
  try{return await applySupplierExpenseRules(db,req,storeId)}catch{return 0}
}
function markXmlLinesChecked(db,companyId,storeId,inboxId){
  return db.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('xmlLinesPrefillChecked','true')
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "inboxId"=${inboxId}`;
}

// The receiving health lives with the connection, so a restart or deploy does not erase it.
// It never blocks or fails a receiving run.
// One failed check is retried in 15 minutes; only two hours without a success is an interruption.
export function myDataSyncState({watched,lastSyncAt,lastSyncError,failingSince},now=Date.now()){
  if(!watched)return "NOT_WATCHED";
  const since=lastSyncAt||failingSince;
  if(since&&now-Date.parse(since)>2*3600000)return "INTERRUPTED";
  return lastSyncError?"RETRYING":lastSyncAt?"OK":"UNKNOWN";
}
export async function recordSyncHealth(db,{companyId,storeId},error=null){
  const at=new Date().toISOString();
  const lastError=!error?null:String(error.code==='MYDATA_HTTP_ERROR'||error.status===409?error.message:"Ο τελευταίος έλεγχος δεν ολοκληρώθηκε.").slice(0,400);
  try{
    if(!error)await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"=COALESCE("metadataJson",'{}'::jsonb)||jsonb_build_object('myDataSyncHealth',jsonb_build_object('lastSyncAt',${at}::text,'lastTriedAt',${at}::text,'failures',0))
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "kind"='MYDATA'`;
    else await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"=COALESCE("metadataJson",'{}'::jsonb)||jsonb_build_object('myDataSyncHealth',COALESCE("metadataJson"->'myDataSyncHealth','{}'::jsonb)||jsonb_build_object('lastTriedAt',${at}::text,'lastError',${lastError}::text,
        'failures',COALESCE(("metadataJson"->'myDataSyncHealth'->>'failures')::int,0)+1,'failingSince',COALESCE("metadataJson"->'myDataSyncHealth'->>'failingSince',${at}::text)))
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "kind"='MYDATA'`;
  }catch{console.warn("myDATA receiving health was not recorded.")}
}
export function syncMyDataStore(req,{db=prisma}={}){
  assertCustomerDemoOutboundAllowed({companyId:req.user.companyId,storeId:req.body.storeId});
  const scope={companyId:req.user.companyId,storeId:req.body.storeId};
  if(typeof scope.companyId!=='string'||!scope.companyId||typeof scope.storeId!=='string'||!scope.storeId)throw syncError('Απαιτείται συγκεκριμένη εταιρεία και κατάστημα.',400);
  const generation=lifecycleContext()[scope.storeId]??'0',key=syncStatusKey(scope.companyId,scope.storeId,generation);
  const delegated=req.user.staffAccess===true,running=syncInFlight.get(key);
  if(running)return delegated||running.delegated
    ?Promise.reject(syncError("Υπάρχει ήδη λήψη myDATA σε εξέλιξη.",409)):running.promise;
  let admitted=false,attempted=false;
  const run=db.$transaction(async lock=>{
    const held=await lock.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtextextended(${lifecycleMyDataLockKey(scope)},0)) AS "held"`;
    if(!held[0]?.held)throw syncError("Υπάρχει ήδη λήψη myDATA σε εξέλιξη.",409);
    assertCustomerDemoOutboundAllowed({companyId:req.user.companyId,storeId:req.body.storeId});
    if(req.user.companyId!==scope.companyId||req.body.storeId!==scope.storeId)throw syncError('Η επιλογή καταστήματος άλλαξε πριν από τη λήψη.',409);
    await assertLifecycleMutation(lock,scope,generation);
    // A refused staff grant says nothing about the connection; a missing branch mapping does.
    attempted=!delegated;
    // Keep the live grant out of the long-lived advisory lock transaction:
    // revocations must be able to take effect between receiving pages.
    await ensureMyDataBranchSchema(db);
    const branch=delegated?await verifyDelegatedMyDataSync(db,req):await resolveMyDataRecipientBranch(db,scope.companyId,scope.storeId,false);
    admitted=attempted=true;
    return performSync(req,branch);
  },{timeout:3600000,maxWait:5000}).then(async result=>{syncStatus.set(key,{lastSyncAt:new Date().toISOString(),lastSyncError:null});await recordSyncHealth(db,scope);return result},async error=>{if(attempted&&![400,403,404].includes(error.status))await recordSyncHealth(db,scope,error);if(admitted)syncStatus.set(key,{...syncStatus.get(key),lastSyncError:error.code==='MYDATA_HTTP_ERROR'?error.message:"Ο τελευταίος έλεγχος δεν ολοκληρώθηκε."});throw error}).finally(()=>syncInFlight.delete(key));
  syncInFlight.set(key,{promise:run,delegated});return run;
}
// Historical recovery for verified provider URL formats. Panormou has a November-only rollout.
const originalRecoveryVersion = "verified-provider-formats-202611-v1";
const panormouStoreId = "cmwqvuxrx001is8g4uqlyzwg2";

export async function recoverHistoricalOriginals({
  db, companyId, storeId, userId, source, excludeInboxIds = [], originalsFromDate = null,
  storeIds = process.env.MYDATA_ORIGINAL_RECOVERY_STORE_IDS ?? "",
  reconcileExisting = false,
  acquire = acquireOriginal,
}) {
  const isPanormou = storeId === panormouStoreId;
  if (source !== "AADE_MYDATA_PRODUCTION" || (!isPanormou && !storeIds.split(",").map(id => id.trim()).includes(storeId))) {
    return {downloaded: 0, failed: 0};
  }
  const recoveryVersion = isPanormou ? "panormou-provider-formats-202611-v3" : originalRecoveryVersion;
  const candidates = await db.$queryRaw`
    SELECT m."inboxId" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${companyId} AND m."storeId"=${storeId}
      AND m."issueDate">=DATE '2026-11-01' AND m."issueDate"<DATE '2026-12-01'
      AND m."rawPayload"->>'source'=${source}
      AND i."attachmentId" IS NULL AND i."status"='RECEIVED'
      AND m."rawPayload"->>'originalDownloaded' IS DISTINCT FROM 'true'
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(${JSON.stringify(excludeInboxIds)}::jsonb) AS excluded("inboxId")
        WHERE excluded."inboxId"=m."inboxId"
      )
      AND m."rawPayload"->>'originalRecoveryVersion' IS DISTINCT FROM ${recoveryVersion}
      AND m."rawPayload"->>'xml' ~* CASE
        WHEN COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=0
        THEN ${providerOriginalRecoveryLinkPattern({includeExistingImpact:true,includePanormouNovemberEpsilon:isPanormou,storeId})}
        ELSE ${providerOriginalRecoveryLinkPattern({includePanormouNovemberEpsilon:isPanormou,storeId})}
      END
      AND (${originalsFromDate}::date IS NULL OR m."issueDate">=${originalsFromDate}::date)
    ORDER BY m."fetchedAt",m."id" LIMIT 2`;
  let downloaded = 0, failed = 0;
  for (const {inboxId} of candidates) {
    try {
      const result = await acquire(db, companyId, storeId, inboxId, userId, false, undefined, {reconcileExisting});
      if (result.downloaded) downloaded++;
    } catch {
      failed++;
      await db.$executeRaw`
        UPDATE "MyDataInboundDocument" m SET "rawPayload"=m."rawPayload"||jsonb_build_object(
          'originalRecoveryVersion',${recoveryVersion},'originalError',
          'Το πρωτότυπο δεν κατέβηκε κατά την επανάληψη. Δοκιμάστε από τη Θυρίδα.')
        WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."inboxId"=${inboxId}
          AND m."rawPayload"->>'originalDownloaded' IS DISTINCT FROM 'true'
          AND m."rawPayload"->>'originalRecoveryVersion' IS DISTINCT FROM ${recoveryVersion}
          AND EXISTS (
            SELECT 1 FROM "DocumentInbox" i
            WHERE i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
              AND i."attachmentId" IS NULL AND i."status"='RECEIVED'
          )`;
    }
  }
  return {downloaded, failed};
}

async function performSync(req,branch=null){
  assertCustomerDemoOutboundAllowed({companyId:req.user.companyId,storeId:req.body.storeId});
  const delegated=req.user.staffAccess===true;
  await Promise.all([ensureSchema(),ensureStoreIntegrationSchema()]);const storeId=String(req.body?.storeId||"");
  const store=await prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId},select:{id:true,name:true,createdAt:true,company:{select:{taxId:true,_count:{select:{stores:true}}}}}});
  if(!store)throw syncError("Δεν βρέθηκε το κατάστημα.",404);
  const companyVat=String(store.company?.taxId||"").replace(/\s/g,"");
  if(!/^\d{9}$/.test(companyVat))throw syncError("Πρέπει πρώτα να οριστεί το εννεαψήφιο ΑΦΜ της εταιρείας για ασφαλή λήψη myDATA.",409);
  const rows=await prisma.$queryRaw`SELECT "environment","credentialsEnc","enabled","metadataJson","receiveFromDate"::text AS "receiveFromDate" FROM "StoreIntegrationCredential" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "kind"='MYDATA' LIMIT 1`;
  const integration=rows[0];if(!integration?.enabled)throw syncError("Δεν έχει ενεργοποιηθεί σύνδεση myDATA για αυτό το κατάστημα.",409);
  if(!["SANDBOX","PRODUCTION"].includes(integration.environment))throw syncError("Μη έγκυρο περιβάλλον myDATA.",409);
  const xmlDraftScope=(integration.environment==="SANDBOX"
    && req.user.companyId===xmlDraftLabCompanyId && store.id===xmlDraftLabStoreId)
    || (integration.environment==="PRODUCTION"
      && (store.id===panormouStoreId || branch!==null || store.company?._count?.stores===1));
  const canPrepareXmlDraft=xmlDraftScope
    && Boolean(req.license?.superAdminBypass||req.license?.activeModules?.includes("INVENTORY"));
  if(canPrepareXmlDraft)await ensureInvoiceCommonDraftSchema(prisma);
  const credentials=decryptStoreIntegrationCredentials(integration.credentialsEnc);
  // The cursor belongs to this store AND environment. Never reuse a sandbox MARK in production.
  const source=`AADE_MYDATA_${integration.environment}`;
  const previous=branch===null?await prisma.$queryRaw`SELECT COALESCE(MAX(NULLIF("mark",'')::numeric),0)::text AS "lastMark" FROM "MyDataInboundDocument" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "rawPayload"->>'source'=${source}`
    :await prisma.$queryRaw`SELECT COALESCE(MAX(NULLIF("mark",'')::numeric),0)::text AS "lastMark" FROM "MyDataInboundDocument" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "rawPayload"->>'source'=${source} AND "rawPayload"->>'recipientBranch'=${String(branch)}`;
  const receiveFromDate=integration.environment==="PRODUCTION"?integration.receiveFromDate??null:null;
  const scope=branch===null?null:myDataReceivingScope(integration,{companyId:req.user.companyId,storeId:store.id,companyVat,branch});
  if(scope&&receiveFromDate)scope.receiveFromDate=receiveFromDate;
  const continuation=scope?readMyDataReceivingContinuation(integration,scope):null;
  const receiveThroughDate=receiveFromDate?(continuation?.receiveThroughDate??greeceDateInput()):null;
  const aadeDate=date=>date.split("-").reverse().join("/");
  const mark=continuation?.startMark||previous[0]?.lastMark||"0";
  const created=[];
  let duplicates=0,ignored=0,ignoredVat=0,ignoredBranch=0,missingMark=0,fetched=0;
  let page=continuation,processedPages=0,continuationPending=false;
  const pageKey=page=>scope?JSON.stringify([page.partition,page.row]):`${page.partition}:${page.row}`;
  const pages=new Set(page?[pageKey(page)]:[]);
  async function verifyPageWrites(tx){
    await tx.$queryRaw`SELECT 1 AS "locked" WHERE pg_advisory_xact_lock_shared(hashtextextended(${"mydata-branch-map:"+req.user.companyId},0)) IS NULL`;
    const currentBranch=delegated?await verifyDelegatedMyDataSync(tx,req):await resolveMyDataRecipientBranch(tx,req.user.companyId,store.id,false);
    if(currentBranch!==branch)throw syncError("Η αντιστοίχιση υποκαταστήματος myDATA άλλαξε. Ξεκίνα ξανά τη λήψη.",409);
    if(scope){
      const [current]=await tx.$queryRaw`
        SELECT "environment","credentialsEnc","enabled","metadataJson" FROM "StoreIntegrationCredential"
        WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "kind"='MYDATA'
        FOR UPDATE
      `;
      if(!current?.enabled||current.environment!==scope.environment||current.credentialsEnc!==integration.credentialsEnc||
         (current.metadataJson?.myDataBranchMappingRevision??null)!==scope.mappingRevision)
        throw syncError("Η σύνδεση myDATA άλλαξε. Ξεκίνα ξανά τη λήψη.",409);
    }
  }
  async function writeInvoice(tx,invoice,doc){
      const existing=await tx.$queryRaw`SELECT "inboxId" FROM "MyDataInboundDocument" WHERE "companyId"=${req.user.companyId} AND "mark"=${doc.mark} LIMIT 1`;
      if(existing[0])return null;
      const suppliers=doc.issuerVat?await tx.$queryRaw`SELECT "id","name" FROM "Supplier" WHERE "companyId"=${req.user.companyId} AND "taxId"=${doc.issuerVat} LIMIT 1`:[];
      const supplier=suppliers[0]||null;
      const inboxId=crypto.randomUUID(),recordId=crypto.randomUUID(),title=["myDATA",doc.series,doc.documentNumber].filter(Boolean).join(" ");
      const note=`${title} • MARK ${doc.mark} • ${doc.totalGross.toFixed(2)} € • Πρόχειρο — απαιτείται πρωτότυπο PDF/OCR και επιβεβαίωση πριν την αποθήκη`;
      await tx.$executeRaw`INSERT INTO "DocumentInbox" ("id","companyId","storeId","supplierId","status","note","responsibleName","createdByUserId") VALUES (${inboxId},${req.user.companyId},${store.id},${supplier?.id||null},'RECEIVED',${note},'Αυτόματη λήψη myDATA',${req.user.id})`;
      const provider=canPrepareXmlDraft?myDataXmlDraftProvider(invoice,doc.issuerVat):null;
      const issueDate=doc.issueDate?new Date(`${doc.issueDate}T00:00:00Z`):null;
      const rawPayload={source,xml:invoice,originalPending:!provider,...(provider?{mydataViewerProvider:provider}:{}),...(branch===null?{}:{recipientBranch:branch})};
      await tx.$executeRaw`INSERT INTO "MyDataInboundDocument" ("id","companyId","storeId","inboxId","mark","uid","issuerVat","counterpartVat","series","documentNumber","issueDate","invoiceType","currency","totalNet","totalVat","totalGross","rawPayload") VALUES (${recordId},${req.user.companyId},${store.id},${inboxId},${doc.mark},${doc.uid},${doc.issuerVat},${doc.counterpartVat},${doc.series},${doc.documentNumber},${issueDate},${doc.invoiceType},${doc.currency},${doc.totalNet},${doc.totalVat},${doc.totalGross},${JSON.stringify(rawPayload)}::jsonb)`;
      if(provider&&issueDate&&Number.isFinite(issueDate.getTime())&&doc.documentNumber&&doc.totalGross>0&&(!doc.currency||doc.currency==="EUR")
          && /^(?:1\.[1-6]|2\.[1-4]|5\.[12])$/.test(doc.invoiceType)){
        const result=await prepareMyDataXmlReviewDraft(tx,{...doc,id:recordId,companyId:req.user.companyId,
          storeId:store.id,inboxId,issueDate,rawPayload},req.user.id,provider);
        if(result.reconciliationRequired)await tx.$executeRaw`UPDATE "DocumentInbox"
          SET "note"=${title+" • Υπάρχει πιθανή αντίστοιχη αγορά — απαιτείται έλεγχος"}
          WHERE "id"=${inboxId} AND "companyId"=${req.user.companyId} AND "storeId"=${store.id}`;
      }
      return {id:inboxId,...doc,supplierName:supplier?.name||null};
  }
  function matchingInvoices(invoices){
    fetched+=invoices.length;
    const matching=[];
    for(const invoice of invoices){
      const doc=invoiceSummary(invoice);
      if(!doc.mark){ignored++;missingMark++;continue}
      if(doc.counterpartVat!==companyVat){ignored++;ignoredVat++;continue}
      if(branch!==null&&invoiceRecipientBranch(invoice)!==branch){ignored++;ignoredBranch++;continue}
      if(receiveFromDate&&(!doc.issueDate||doc.issueDate<receiveFromDate||doc.issueDate>receiveThroughDate)){ignored++;continue}
      matching.push({invoice,doc});
    }
    return matching;
  }
  function collect(result){if(result)created.push(result);else duplicates++}
  do{
    const url=new URL(endpoint(integration.environment));url.searchParams.set("mark",mark);
    // RequestDocs treats a single date parameter as an exact day.
    if(receiveFromDate){
      url.searchParams.set("dateFrom",aadeDate(receiveFromDate));
      url.searchParams.set("dateTo",aadeDate(receiveThroughDate));
    }
    if(page){url.searchParams.set("nextPartitionKey",page.partition);url.searchParams.set("nextRowKey",page.row)}
    assertCustomerDemoOutboundAllowed({companyId:req.user.companyId,storeId:store.id});
    if(delegated&&await verifyDelegatedMyDataSync(prisma,req)!==branch)
      throw syncError("Η αντιστοίχιση υποκαταστήματος myDATA άλλαξε. Ξεκίνα ξανά τη λήψη.",409);
    const response=await fetch(url,{headers:{"aade-user-id":credentials.accountId,"Ocp-Apim-Subscription-Key":credentials.secret,"Accept":"application/xml"},signal:AbortSignal.timeout(30000),...(delegated?{redirect:"error"}:{})});
    const responseXml=await response.text();if(!response.ok){
      const error=myDataHttpError({status:response.status,body:responseXml,environment:integration.environment});
      console.warn('myDATA receiving HTTP failure',error.diagnostic);
      throw error;
    }
    const xml=unwrapMyDataXml(responseXml);
    const remoteError=myDataError(xml);if(remoteError)throw syncError(`Το myDATA δεν ολοκλήρωσε τη λήψη: ${remoteError}`,409);
    const matching=matchingInvoices(invoiceNodes(xml));
    if(scope){
      const next=nextPage(xml);
      if(next&&pages.has(pageKey(next)))throw syncError("Η σελιδοποίηση myDATA επανέλαβε την ίδια σελίδα.",409);
      const results=await prisma.$transaction(async tx=>{
        await verifyPageWrites(tx);
        const written=[];
        for(const {invoice,doc} of matching)written.push(await writeInvoice(tx,invoice,doc));
        await saveMyDataReceivingContinuation(tx,receiveFromDate?{...scope,receiveThroughDate}:scope,mark,next);
        return written;
      },{timeout:30000});
      results.forEach(collect);
      page=next;
      if(page)pages.add(pageKey(page));
      if(++processedPages===100&&page){continuationPending=true;break}
    }else{
      for(const {invoice,doc} of matching){
        collect(await prisma.$transaction(async tx=>{
          await verifyPageWrites(tx);
          return writeInvoice(tx,invoice,doc);
        }));
      }
      page=nextPage(xml);
      if(page){const key=pageKey(page);if(pages.has(key))throw syncError("Η σελιδοποίηση myDATA επανέλαβε την ίδια σελίδα.");pages.add(key)}
      if(pages.size>=100)throw syncError("Η λήψη σταμάτησε στο όριο 100 σελίδων. Επαναλάβετε τον συγχρονισμό.");
    }
  }while(page);
  if(delegated||continuationPending){
    if(delegated)await verifyDelegatedMyDataSync(prisma,req);
    const message=continuationPending?"Η λήψη έφτασε τις 100 σελίδες. Θα συνεχιστεί από την επόμενη σελίδα στον επόμενο συγχρονισμό.":created.length?`${created.length} νέα παραστατικά μπήκαν στη θυρίδα.`:"Δεν βρέθηκαν νέα παραστατικά για τη θυρίδα.";
    return {ok:true,environment:integration.environment,fetched,created:created.length,duplicates,ignored,ignoredVat,ignoredBranch,missingMark,...(scope?{continuationPending}:{}),
      documents:created,originalsDownloaded:0,originalsFailed:0,existingPhotosLinked:0,stockUpdated:false,fiscalTransmission:false,message};
  }
  // Bounded retries only for records received after this feature; no historic mass ingestion.
  const panormouProduction=store.id===panormouStoreId && source==="AADE_MYDATA_PRODUCTION";
  const xmlDraftsReplayed=panormouProduction&&canPrepareXmlDraft?await prisma.$transaction(async tx=>{
    await verifyPageWrites(tx);
    return replayPanormouNovemberXmlDrafts(tx,{companyId:req.user.companyId,storeId:store.id,companyVat,branch,userId:req.user.id});
  }):0;
  const productionOriginals=source==="AADE_MYDATA_PRODUCTION";
  // Owner rule 19/12/2026: originals are downloaded only from the day the
  // program started for this store — the configured receive-from date, else
  // the store's creation day. Older history is never queued.
  const originalsFromDate=productionOriginals?(receiveFromDate||(store.createdAt?new Date(store.createdAt).toLocaleDateString("en-CA",{timeZone:"Europe/Athens"}):null)):null;
  const megasoftOriginalRecoveryPattern=productionOriginals ?providerOriginalRecoveryLinkPattern({megasoftOnly:true}):null;
  const centralProviderPattern=productionOriginals
    ?providerOriginalRecoveryLinkPattern({includeExistingImpact:true,includeOneSign:true,includeCentralFormats:true,storeId:store.id})
    :null;
  const panormouProviderPattern=panormouProduction?providerOriginalRecoveryLinkPattern({includeExistingImpact:true,includeOneSign:true,includeCentralFormats:true,storeId:store.id}):null;
  const lykovrysiProduction=source==="AADE_MYDATA_PRODUCTION"
    && req.user.companyId==="cmx7kprho0010szft3ug10fg1"
    && store.id==="cmx7kprhr0012szftv1dgiblv";
  const pending=await prisma.$queryRaw`SELECT m."inboxId" FROM "MyDataInboundDocument" m JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId" WHERE m."companyId"=${req.user.companyId} AND m."storeId"=${store.id} AND m."rawPayload"->>'originalPending'='true' AND i."attachmentId" IS NULL
    -- Same start-day limit as below, in a form the store/date index can use, so the XML
    -- of older history is never unpacked. Received documents always carry an issue date.
    AND m."issueDate">=COALESCE(${originalsFromDate}::date,DATE '1900-01-01')
    -- 21/12/2026: XML drafts (inbox IN_REVIEW) also get the one bounded Impact/SoftOne
    -- recheck below; acquireOriginal already attaches to the same stored XML draft.
    AND (i."status"='RECEIVED' OR (${productionOriginals} AND i."status"='IN_REVIEW'
      AND m."rawPayload"->>'mydataDraftOrderId' IS NOT NULL
      AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
      AND m."rawPayload"->>'originalFailureStage' IN ('transport','other','http','content_type')
      AND m."issueDate">=DATE '2026-11-01'
      AND (m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://einvoice[.](?:impact|s1ecos)[.]gr/p/'
        OR (m."rawPayload"->>'originalFailureStage'='other' AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:invoiceportal[.]gr/invoices/|www[.]iview[.]gr/el[0-9]{9}-|invoices[.]rapidsign[.]gr/invoices/preview/qr/)'))
      OR (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND COALESCE(m."rawPayload"->>'originalFailureStage','other')='other'
        AND m."issueDate">=DATE '2026-11-01'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://mydatapi[.]aade[.]gr/myDATA/TimologioQR/ViewTimologioAade[?]q=')
      OR (COALESCE((m."rawPayload"->>'originalAttempts')::int,0) IN (3,4)
        AND COALESCE(m."rawPayload"->>'originalFailureStage','other')='other'
        AND COALESCE((m."rawPayload"->>'epsilon232Recheck')::boolean,false)=false
        AND m."issueDate">=DATE '2026-11-01'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://epsilondigital29[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:232[[:space:]]*<')))
    AND (
      COALESCE((m."rawPayload"->>'originalAttempts')::int,0)<3
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND (COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
          OR (${lykovrysiProduction} AND m."mark"='400016227791772'
            AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0) IN (4,5)))
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* ${megasoftOriginalRecoveryPattern})
      -- One bounded recheck of Epsilon links recorded as transport/other failures
      -- before viewer redirects were classified; the attempt then becomes 4.
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND m."rawPayload"->>'originalFailureStage' IN ('transport','other')
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://[a-z0-9-]+[.]epsilonnet[.]gr/fd/')
      -- One bounded recheck of Impact links that failed before the SoftOne
      -- viewer fallback (TradeDoc.pdf on *.oncloud.gr) was central; attempt 4.
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND m."rawPayload"->>'originalFailureStage' IN ('transport','other','http','content_type')
        AND m."issueDate">=DATE '2026-11-01'
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://einvoice[.](?:impact|s1ecos)[.]gr/p/')
      -- 22/12/2026: invoiceportal / iview / rapidsign became central direct-PDF
      -- providers; links that failed as unsupported get one attempt (4).
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND m."rawPayload"->>'originalFailureStage'='other'
        AND m."issueDate">=DATE '2026-11-01'
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:invoiceportal[.]gr/invoices/|www[.]iview[.]gr/el[0-9]{9}-|invoices[.]rapidsign[.]gr/invoices/preview/qr/)')
      -- 30/12/2026: AADE «timologio» links (mydatapi.aade.gr) became a supported original;
      -- links that failed as unsupported get one attempt (4).
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND COALESCE(m."rawPayload"->>'originalFailureStage','other')='other'
        AND m."issueDate">=DATE '2026-11-01'
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://mydatapi[.]aade[.]gr/myDATA/TimologioQR/ViewTimologioAade[?]q=')
      -- 30/12/2026: Epsilon Digital format 232 (epsilondigital29) became a supported original;
      -- links that failed as unsupported get one more attempt (marked epsilon232Recheck).
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0) IN (3,4)
        AND COALESCE(m."rawPayload"->>'originalFailureStage','other')='other'
        AND COALESCE((m."rawPayload"->>'epsilon232Recheck')::boolean,false)=false
        AND m."issueDate">=DATE '2026-11-01'
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://epsilondigital29[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:232[[:space:]]*<')
      -- One bounded recheck of identity failures since 01/11/2026, now that
      -- the Epsilon Digital 8 / e-invoicing header read and the impact
      -- series-prefixed number are central; the attempt becomes 4.
      OR (${productionOriginals} AND m."rawPayload"->>'source'=${source}
        AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3
        AND m."rawPayload"->>'originalFailureStage'='identity'
        AND m."issueDate">=DATE '2026-11-01'
        AND m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12]|9[.]3)$'
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:epsilondigital[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:8|einvoice[.]impact[.]gr/p/|e-invoicing[.]gr/edocuments/ViewInvoice/)')
    )
    AND (${receiveFromDate}::date IS NULL OR (m."issueDate">=${receiveFromDate}::date AND m."rawPayload"->>'source'=${source}))
    AND (${originalsFromDate}::date IS NULL OR m."issueDate">=${originalsFromDate}::date)
    AND (NOT ${panormouProduction} OR (
      m."issueDate">=DATE '2026-11-01'
      AND m."rawPayload"->>'source'=${source}
      AND m."rawPayload"->>'xml' ~* ${panormouProviderPattern}
    ))
    AND (NOT ${lykovrysiProduction} OR (
      m."invoiceType" ~ '^(1[.][1-6]|2[.][1-4]|5[.][12])$'
      AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://'
    ))
    ORDER BY
      -- Recent documents first, so new invoices never wait behind older ones.
      CASE WHEN ${productionOriginals} AND m."issueDate">=CURRENT_DATE-60 THEN 0 ELSE 1 END,
      CASE WHEN ${productionOriginals} AND m."rawPayload"->>'xml' ~* ${centralProviderPattern} THEN 0
           WHEN ${productionOriginals} THEN 1 ELSE 0 END,
      CASE WHEN ${productionOriginals} THEN COALESCE((m."rawPayload"->>'originalAttempts')::int,0) ELSE 0 END,
      m."fetchedAt" ASC, m."id" ASC LIMIT 3`;
  let originalsDownloaded=0,originalsFailed=0;
  // 21/12/2026: ο Claude connector τρέχει τη λήψη χωρίς AI jobs (όπως χωρίς AI_READER).
  const noAiJobs=req.mydataNoAiJobs===true;
  const originalResults=[];
  for(const item of pending){try{
    const result=await acquireOriginal(prisma,req.user.companyId,store.id,item.inboxId,req.user.id,!noAiJobs&&Boolean(req.license?.superAdminBypass||(req.license?.activeModules?.includes("AI_READER")&&req.license?.activeModules?.includes("INVENTORY"))));
    if(result.downloaded)originalsDownloaded++;
    originalResults.push({inboxId:item.inboxId,downloaded:Boolean(result.downloaded)});
  }catch(cause){
    originalsFailed++;
    const originalStage=["transport","http","content_type","identity","redirect","viewer"].includes(cause?.originalStage)
      ? cause.originalStage : cause?.status===504 ? "timeout" : "other";
    const originalHttpStatus=Number.isInteger(cause?.originalHttpStatus)
      && cause.originalHttpStatus>=100 && cause.originalHttpStatus<=599 ? cause.originalHttpStatus : null;
    await prisma.$executeRaw`UPDATE "MyDataInboundDocument" SET "rawPayload"="rawPayload"||jsonb_build_object('originalAttempts',COALESCE(("rawPayload"->>'originalAttempts')::int,0)+1,'originalError',${originalStage==="viewer"?myDataViewerOnlyMessage:"Το πρωτότυπο δεν κατέβηκε. Ελέγξτε τη διαθεσιμότητα και τον πάροχο."}::text,'originalFailureStage',${originalStage}::text,'originalFailureHttpStatus',${originalHttpStatus}::int)
      -- 30/12/2026: the one Epsilon format 232 recheck is spent after a failure (see pending query).
      ||CASE WHEN "rawPayload"->>'xml' ~ 'https://epsilondigital29[.]epsilonnet[.]gr/fd/[a-f0-9]{32}:232' THEN jsonb_build_object('epsilon232Recheck',true) ELSE '{}'::jsonb END
      WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "inboxId"=${item.inboxId}`;
    originalResults.push({inboxId:item.inboxId,downloaded:false,originalFailureStage:originalStage,originalFailureHttpStatus:originalHttpStatus});
  }}
  const canPrepareDraft=!noAiJobs&&Boolean(req.license?.superAdminBypass||(req.license?.activeModules?.includes("AI_READER")&&req.license?.activeModules?.includes("INVENTORY")));
  const recovery = await recoverHistoricalOriginals({
    db: prisma, companyId: req.user.companyId, storeId: store.id, userId: req.user.id, source, originalsFromDate,
    reconcileExisting: canPrepareDraft,
    excludeInboxIds: [...pending.map(item => item.inboxId), ...created.map(item => item.id)],
  });
  originalsDownloaded += recovery.downloaded;
  originalsFailed += recovery.failed;
  const viewerDrafts=canPrepareDraft?await createViewerOnlyXmlDrafts(prisma,{companyId:req.user.companyId,storeId:store.id,source,actorId:req.user.id}):{created:0,failed:0};
  const existingPhotosLinked=canPrepareDraft?await prisma.$transaction(tx=>linkStoredPosInvoicePhotos(tx,{companyId:req.user.companyId,storeId:store.id})):0;
  if(canPrepareDraft){
    const emptyDrafts=await prisma.$queryRaw`
      SELECT m."inboxId" FROM "MyDataInboundDocument" m
      JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
      JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
      WHERE m."companyId"=${req.user.companyId} AND m."storeId"=${store.id}
        AND i."attachmentId" IS NOT NULL AND i."status"='IN_REVIEW' AND o."status"='NEW'
        AND (m."rawPayload"->>'automaticPrefillChecked' IS DISTINCT FROM 'true' OR m."rawPayload"->>'packagingPrefillChecked' IS DISTINCT FROM 'true'
          -- 19/12/2026: one more central pass for empty drafts whose provider
          -- original layout became readable (Impact credits, Epsilon airtime;
          -- V3 20/12/2026: issuer VAT proven by the download's header OCR;
          -- V5 20/12/2026: airtime XML split into one aggregate per VAT exemption,
          -- accepted by both the reader and its caller; V6: truncated 9-character
          -- unit price such as 100,00000).
          OR (m."rawPayload"->>'providerLinesPrefillV3' IS DISTINCT FROM 'true' AND m."invoiceType" IN ('5.1','5.2'))
          OR (m."rawPayload"->>'providerLinesPrefillV6' IS DISTINCT FROM 'true' AND m."invoiceType"='2.1')
          -- 20/12/2026: Entersoft originals through e-invoicing.gr (ΚΑΠΝΟΠΟΛΙΣ).
          OR (m."rawPayload"->>'entersoftLinesPrefillV1' IS DISTINCT FROM 'true' AND m."invoiceType"='1.1'
            AND m."rawPayload"->>'xml' LIKE '%://e-invoicing.gr/%'))
        AND NOT EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id")
      ORDER BY m."fetchedAt",m."id" LIMIT 10`;
    for(const item of emptyDrafts){
      try{
        await acquireOriginal(prisma,req.user.companyId,store.id,item.inboxId,req.user.id,true);
      }catch{
        // A transient failure leaves the draft eligible for the next sync.
        continue;
      }
    }
  }
  // 22/12/2026 (κεντρικά, όλα τα καταστήματα, και στην αυτόματη λήψη ανά 15′): πρόχειρα myDATA χωρίς
  // πρωτότυπο PDF και χωρίς γραμμές, που έχουν πλήρη είδη στο XML, παίρνουν γραμμές από το XML.
  // Χωρίς AI/wallet, χωρίς απόθεμα· το πρόχειρο μένει NEW και τα σύνολα ελέγχονται όπως στο PDF.
  // Κάθε πρόχειρο δοκιμάζεται μία φορά (xmlLinesPrefillChecked)· έως 20 ανά λήψη.
  const xmlLinesPrefilled=await prefillEmptyDraftsFromXml(prisma,req,store.id).catch(()=>0);
  const pdfLinesPrefilled=await prefillEmptyDraftsFromStoredPdf(prisma,req,store.id).catch(()=>0);
  // 26/12/2026: προμηθευτές με κανόνα «πάντα έξοδο» (π.χ. κάρτες PAYSAFE/χρόνος ομιλίας) — βλ. lib/supplier-expense-rule.js.
  const providerDetailPrefilled=await parochosDetailForStore(prisma,req,store.id);
  const eskapViewerPrefilled=await eskapViewerForStore(prisma,req,store.id);
  const supplierExpenses=await supplierExpensesForStore(prisma,req,store.id);
  const message=created.length?`${created.length} νέα παραστατικά μπήκαν στα Πρόχειρα.`:fetched===0?"Η ΑΑΔΕ δεν επέστρεψε εισερχόμενα παραστατικά για αυτή τη σύνδεση και αυτό το διάστημα ΜΑΡΚ.":`Η ΑΑΔΕ επέστρεψε ${fetched} παραστατικά: ${duplicates} υπήρχαν ήδη, ${ignoredVat} δεν ταίριαξαν με το ΑΦΜ εταιρείας, ${missingMark} δεν είχαν ΜΑΡΚ. Δεν δημιουργήθηκε πρόχειρο.`;
  return {ok:true,environment:integration.environment,fetched,created:created.length,duplicates,ignored,ignoredVat,ignoredBranch,missingMark,documents:created,originalsDownloaded,originalsFailed,...(noAiJobs?{originalResults}:{}),xmlDraftsReplayed,viewerXmlDrafts:viewerDrafts.created,xmlLinesPrefilled,pdfLinesPrefilled,supplierExpenses,providerDetailPrefilled,eskapViewerPrefilled,existingPhotosLinked,stockUpdated:false,fiscalTransmission:false,message:message+` Πρωτότυπα PDF: ${originalsDownloaded} λήψεις, ${originalsFailed} σε αναμονή/έλεγχο.`};
}

// 21/12/2026: Claude connector (Ιδιοκτήτης/Super Admin) — myDATA χωρίς χρέωση βοηθού.
// Ούτε AiReaderJob ούτε AI/wallet: τοπικοί αναγνώστες γραμμών και λήψη πρωτοτύπων όπως χωρίς AI_READER.
function connectorOwnerOnly(req){
  if(req.user?.staffAccess===true||req.user?.tokenType==="STORE_OPERATOR"||!canSync(req))
    throw syncError("Επιτρέπεται μόνο στον Ιδιοκτήτη ή στον Super Admin.",403);
}
async function connectorStore(req,storeId){
  if(typeof storeId!=="string"||!storeId||storeId.length>160)throw syncError("Επίλεξε κατάστημα.",400);
  const store=await prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId},select:{id:true}});
  if(!store)throw syncError("Δεν βρέθηκε το κατάστημα.",404);
  return store.id;
}
router.get("/documents/mydata/orders/:orderId/local-prefill",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  connectorOwnerOnly(req);
  const storeId=await connectorStore(req,String(req.query.storeId||"")),orderId=String(req.params.orderId||"").slice(0,180);
  await ensureSchema();
  const rows=await prisma.$queryRaw`
    SELECT o."id",o."status",o."sourceType",COALESCE(to_jsonb(o)->>'reopenVersion','0') AS "reopenVersion",o."invoiceNumber",
      s."name" AS "supplierName",m."mark",m."invoiceType",m."totalGross",i."status" AS "inboxStatus",(i."attachmentId" IS NOT NULL) AS "hasOriginalPdf",
      (i."attachmentId" IS NULL AND m."rawPayload"->>'xml' ~ 'https://www[.]eskap[.]gr/invoice/[A-Za-z0-9]{20,64}<'
        OR i."attachmentId" IS NULL AND COALESCE((m."rawPayload"->>'originalAttempts')::int,0)>=3
        AND m."rawPayload"->>'xml' ~* '<(?:[[:alnum:]_]+:)?downloadingInvoiceUrl[^>]*>[[:space:]]*https://(?:einvoice[.](?:impact|s1ecos)[.]gr/p/|alphapsifiaki[.]gr/invoices/[[:xdigit:]]{40})') AS "viewerFallback",
      (SELECT COUNT(*)::int FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "lineCount",m."rawPayload"->>'xml' AS "xml",m."rawPayload"->>'originalAttempts' AS "attempts"
    FROM "PurchaseOrder" o
    LEFT JOIN "Supplier" s ON s."id"=o."supplierId"
    LEFT JOIN "MyDataInboundDocument" m ON m."companyId"=o."companyId" AND m."storeId"=o."storeId" AND m."rawPayload"->>'mydataDraftOrderId'=o."id"
    LEFT JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE o."id"=${orderId} AND o."companyId"=${req.user.companyId} AND o."storeId"=${storeId} LIMIT 2`;
  if(!rows.length)return res.status(404).json({error:"Δεν βρέθηκε το πρόχειρο στο κατάστημα."});
  const r=rows[0],xmlItems=myDataXmlHasItemLines(r.xml),canDownload=originalCanBeDownloaded(r),why=rows.length>1?"Περισσότερα από ένα παραστατικά myDATA.":!r.mark?"Δεν προέρχεται από myDATA.":r.status!=="NEW"?`Κατάσταση ${r.status}.`
    :r.sourceType!=="POS_OCR_DRAFT"?"Δεν είναι πρόχειρο myDATA.":r.reopenVersion!=="0"?"Έχει ξανανοιχτεί.":r.lineCount?`Έχει ήδη ${r.lineCount} γραμμές.`
    :!r.hasOriginalPdf&&!r.viewerFallback&&!xmlItems&&!canDownload?"Δεν υπάρχει αποθηκευμένο πρωτότυπο PDF (πρώτα λήψη πρωτοτύπων).":r.inboxStatus!=="IN_REVIEW"?"Το παραστατικό δεν είναι σε έλεγχο.":null;
  res.json({orderId:r.id,invoiceNumber:r.invoiceNumber,supplierName:r.supplierName||null,mark:r.mark||null,invoiceType:r.invoiceType||null,
    totalGross:r.totalGross==null?null:Number(r.totalGross),lineCount:r.lineCount,hasOriginalPdf:Boolean(r.hasOriginalPdf),...(!r.hasOriginalPdf&&xmlItems?{source:"MYDATA_XML"}:r.viewerFallback?{source:"PROVIDER_VIEWER"}:canDownload?{source:"PROVIDER_ORIGINAL"}:{}),eligible:!why,...(why?{why}:{})});
}catch(error){next(error)}});
// 22/12/2026: κάλυψη γραμμών myDATA (Claude, μόνο ανάγνωση): ποια εισερχόμενα δεν έχουν γραμμές, ανά πάροχο, και γιατί.
router.get("/documents/mydata/coverage",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  connectorOwnerOnly(req);
  const q=z.object({storeId:z.string().min(1).max(160),from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),undrafted:z.literal("1").optional()}).parse(req.query||{});
  const storeId=await connectorStore(req,q.storeId);
  if(q.from>q.to||(Date.parse(q.to)-Date.parse(q.from))>93*86400000)throw syncError("Διάστημα έως 93 ημέρες.",400);
  await ensureSchema();
  const rows=await prisma.$queryRaw`
    SELECT m."inboxId",m."mark",m."series",m."documentNumber",m."issuerVat",m."issueDate",m."invoiceType",m."totalGross",
      i."status" AS "inboxStatus",(i."attachmentId" IS NOT NULL) AS "hasPdf",m."rawPayload"->>'xml' AS "xml",
      m."rawPayload"->>'mydataDraftOrderId' AS "orderId",COALESCE((m."rawPayload"->>'originalAttempts')::int,0) AS "attempts",
      m."rawPayload"->>'originalFailureStage' AS "failureStage",o."status" AS "orderStatus",s."name" AS "supplierName",
      (SELECT COUNT(*)::int FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "lineCount"
    FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    LEFT JOIN "PurchaseOrder" o ON o."id"=m."rawPayload"->>'mydataDraftOrderId' AND o."companyId"=m."companyId" AND o."storeId"=m."storeId"
    LEFT JOIN "Supplier" s ON s."id"=o."supplierId"
    WHERE m."companyId"=${req.user.companyId} AND m."storeId"=${storeId}
      AND m."issueDate">=${q.from}::date AND m."issueDate"<(${q.to}::date+1)
    ORDER BY m."issueDate",m."documentNumber" LIMIT 3000`;
  const undrafted=rows.filter(r=>!r.orderId&&!(r.lineCount>0)&&r.inboxStatus!=="ARCHIVED"&&!/^9\./.test(String(r.invoiceType||""))).map(r=>r.inboxId);
  const entered=await findEnteredPurchases(prisma,{companyId:req.user.companyId,storeId,inboxIds:undrafted});
  const hostOf=xml=>{const m=String(xml||"").match(/downloadingInvoiceUrl[^>]*>\s*https?:\/\/([^/<\s]+)/i);return m?m[1].toLowerCase():null};
  const byHost=new Map(),missing=[];let total=0,withLines=0,notNeeded=0,archived=0;
  for(const r of rows){
    total++;
    const host=hostOf(r.xml)||"(χωρίς σύνδεσμο πρωτοτύπου)",h=byHost.get(host)||{host,documents:0,withLines:0,missing:0};
    h.documents++;byHost.set(host,h);
    if(r.lineCount>0){withLines++;h.withLines++;continue}
    if(/^9\./.test(String(r.invoiceType||""))){notNeeded++;continue}
    if(r.inboxStatus==="ARCHIVED"||r.orderStatus==="ARCHIVED"){archived++;continue}
    h.missing++;
    const xmlItems=myDataXmlHasItemLines(r.xml),link=Boolean(hostOf(r.xml));
    let reason,action=null;
    const possible=entered.get(r.inboxId)||null;
    if(!r.orderId&&possible){reason=`Φαίνεται ήδη περασμένο: ${possible.invoiceNumber||"χωρίς αριθμό"} (${possible.status}).`}
    else if(!r.orderId&&r.hasPdf){reason="Το πρωτότυπο PDF έχει κατέβει αλλά δεν έχει δημιουργηθεί πρόχειρο.";action="Πρόχειρο από τα στοιχεία myDATA (mws_prepare_mydata_xml_drafts)."}
    else if(!r.orderId&&!myDataOriginalRetryPending({host,attempts:r.attempts,failureStage:r.failureStage,xml:r.xml})){
      reason=`Δεν έχει δημιουργηθεί πρόχειρο και το πρωτότυπο δεν κατεβαίνει (προσπάθειες ${r.attempts}).`;
      action="Πρόχειρο από τα στοιχεία myDATA (mws_prepare_mydata_xml_drafts)."}
    else if(!r.orderId){reason="Δεν έχει δημιουργηθεί πρόχειρο ακόμα.";action="Λήψη myDATA (mws_prepare_mydata_sync)."}
    else if(r.orderStatus!=="NEW"){reason=`Το πρόχειρο είναι ${r.orderStatus} χωρίς γραμμές.`}
    else if(r.hasPdf){reason="Υπάρχει πρωτότυπο PDF αλλά οι γραμμές δεν συμπληρώθηκαν (μορφή που δεν διαβάζεται τοπικά ή σύνολα που δεν συμφωνούν).";action="Συμπλήρωση γραμμών (mws_prepare_mydata_prefill)· αν αποτύχει, βοηθός τιμολογίων."}
    else if(xmlItems){reason="Δεν υπάρχει PDF, αλλά το XML έχει πλήρεις γραμμές.";action="Συμπλήρωση από το XML (mws_prepare_mydata_prefill)."}
    else if(link&&myDataOriginalRetryPending({host,attempts:r.attempts,failureStage:r.failureStage,xml:r.xml})){reason=`Το πρωτότυπο δεν έχει κατέβει ακόμα (προσπάθειες ${r.attempts}${r.failureStage?`, στάδιο ${r.failureStage}`:""}).`;action="Λήψη πρωτοτύπων (mws_prepare_mydata_sync)."}
    else if(link){reason=`Ο πάροχος δεν δίνει πρωτότυπο (προσπάθειες ${r.attempts}${r.failureStage?`, στάδιο ${r.failureStage}`:""}).`;action=/einvoice\.(impact|s1ecos)\.gr/.test(host)?"Γραμμές από τη σελίδα του παρόχου (mws_prepare_mydata_prefill).":"Φωτογραφία/PDF του τιμολογίου από το κατάστημα."}
    else{reason="Χωρίς σύνδεσμο πρωτοτύπου και χωρίς είδη στο XML.";action="Φωτογραφία/PDF του τιμολογίου από το κατάστημα."}
    missing.push({orderId:r.orderId||null,inboxId:r.inboxId,number:[r.series,r.documentNumber].filter(Boolean).join(" ")||null,mark:r.mark,
      issuerVat:r.issuerVat||null,supplier:r.supplierName||null,issueDate:r.issueDate,invoiceType:r.invoiceType,
      totalGross:r.totalGross==null?null:Number(r.totalGross),provider:host,xmlItemLines:xmlItems,...(possible?{possiblePurchase:possible}:{}),reason,...(action?{action}:{})});
  }
  res.json({storeId,from:q.from,to:q.to,total,withLines,missing:missing.length,notNeeded,archived,
    coveragePercent:total-notNeeded-archived>0?Math.round(withLines*1000/(total-notNeeded-archived))/10:null,
    byProvider:[...byHost.values()].sort((a,b)=>b.missing-a.missing||b.documents-a.documents),
    // undrafted=1: μόνο όσα δεν έχουν ακόμα πρόχειρο, χωρίς το όριο των 200 (μαζική δημιουργία προχείρων).
    documents:q.undrafted?missing.filter(d=>!d.orderId):missing.slice(0,200),truncated:(!q.undrafted&&missing.length>200)||rows.length>=3000});
}catch(error){next(error)}});

router.post("/documents/mydata/orders/:orderId/local-prefill",requireCompanyModule("DOCUMENTS"),requireCompanyModule("INVENTORY"),async(req,res,next)=>{try{
  connectorOwnerOnly(req);
  const storeId=await connectorStore(req,req.body?.storeId),orderId=String(req.params.orderId||"").slice(0,180);
  await ensureSchema();
  const readState=async()=>(await prisma.$queryRaw`SELECT (i."attachmentId" IS NOT NULL) AS "hasOriginalPdf",m."rawPayload"->>'xml' AS "xml",m."rawPayload"->>'originalAttempts' AS "attempts" FROM "MyDataInboundDocument" m
    JOIN "DocumentInbox" i ON i."id"=m."inboxId" AND i."companyId"=m."companyId" AND i."storeId"=m."storeId"
    WHERE m."companyId"=${req.user.companyId} AND m."storeId"=${storeId} AND m."rawPayload"->>'mydataDraftOrderId'=${orderId} LIMIT 1`)[0];
  const params={companyId:req.user.companyId,storeId,orderId,actorId:req.user.id};
  const state=await readState();
  // Without a stored PDF (provider original unavailable), read the impact viewer page.
  // 22/12/2026: χωρίς PDF αλλά με πλήρεις γραμμές στο XML → γραμμές από το XML (καμία λήψη, κανένα AI).
  // 30/12/2026: αλλιώς κατεβαίνει πρώτα το πρωτότυπο του παρόχου για αυτό το πρόχειρο και διαβάζεται τοπικά.
  let result=state&&!state.hasOriginalPdf&&myDataXmlHasItemLines(state.xml)?await prefillMyDataDraftFromXml(prisma,params,async()=>{}):null;
  if(!result?.lineCount){
    const canDownload=Boolean(state&&originalCanBeDownloaded(state)),original=canDownload?await downloadDraftOriginal(prisma,params,acquireOriginal):null;
    if(!state||state.hasOriginalPdf||original?.downloaded)result=await prefillStoredMyDataDraft(prisma,params,async()=>{});
    else if(!result&&!canDownload)result=await prefillMyDataDraftFromProviderViewer(prisma,params,async()=>{});
    else if(!result)result={lineCount:0,prefillReason:`Το πρωτότυπο δεν κατέβηκε από τον πάροχο${original.stage?` (στάδιο ${original.stage})`:""}.`};
  }
  res.json({lineCount:result.lineCount,...(result.prefillSource?{prefillSource:result.prefillSource}:{}),...(!result.lineCount&&result.prefillReason?{prefillReason:result.prefillReason}:{})});
}catch(error){next(error)}});
router.post("/documents/mydata/sync-originals",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  connectorOwnerOnly(req);
  const {storeId,rounds=1}=z.object({storeId:z.string().min(1).max(160),rounds:z.number().int().min(1).max(5).optional()}).strict().parse(req.body||{});
  await connectorStore(req,storeId);
  const results=new Map();let originalsDownloaded=0,originalsFailed=0,created=0,roundsRun=0;
  for(let round=0;round<rounds;round++){
    req.body={storeId};req.mydataNoAiJobs=true;
    const r=await syncMyDataStore(req);
    roundsRun++;originalsDownloaded+=r.originalsDownloaded||0;originalsFailed+=r.originalsFailed||0;created+=r.created||0;
    for(const item of r.originalResults||[])results.set(item.inboxId,item);
    if(!(r.originalResults||[]).length||!(r.originalsDownloaded>0))break;
  }
  const ids=[...results.keys()];
  const docs=ids.length?await prisma.$queryRaw`SELECT m."inboxId",m."mark",m."series",m."documentNumber",m."issuerVat",m."issueDate",m."totalGross",
      m."rawPayload"->>'originalAttempts' AS "attempts",m."rawPayload"->>'mydataDraftOrderId' AS "orderId"
    FROM "MyDataInboundDocument" m WHERE m."companyId"=${req.user.companyId} AND m."storeId"=${storeId} AND m."inboxId"=ANY(${ids})`:[];
  const byId=new Map(docs.map(d=>[d.inboxId,d]));
  await prisma.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${crypto.randomUUID()},${req.user.companyId},${storeId},${null},${req.user.id},'MYDATA_ORIGINALS_SYNC_NO_AI',${JSON.stringify({rounds:roundsRun,originalsDownloaded,originalsFailed})}::jsonb)`.catch(()=>{});
  res.json({ok:true,rounds:roundsRun,created,originalsDownloaded,originalsFailed,aiJobsCreated:0,
    documents:ids.map(id=>{const d=byId.get(id)||{},x=results.get(id);return {inboxId:id,orderId:d.orderId||null,mark:d.mark||null,
      number:[d.series,d.documentNumber].filter(Boolean).join(" ")||null,issuerVat:d.issuerVat||null,issueDate:d.issueDate||null,
      totalGross:d.totalGross==null?null:Number(d.totalGross),attempts:d.attempts==null?null:Number(d.attempts),downloaded:x.downloaded,
      ...(x.originalFailureStage?{originalFailureStage:x.originalFailureStage,originalFailureHttpStatus:x.originalFailureHttpStatus}:{})};})});
}catch(error){next(error)}});

router.post("/documents/mydata/sync",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  if(req.user.staffAccess===true){
    const {storeId}=z.object({storeId:z.string().min(1).max(160)}).strict().parse(req.body);
    if(req.user.storeId!==storeId||req.staffGrant?.capability!==delegatedSyncCapability)
      throw syncError("Δεν επιτρέπεται συγχρονισμός myDATA σε αυτό το κατάστημα.",403);
  }else if(!canSync(req))return res.status(403).json({error:"Ο συγχρονισμός myDATA επιτρέπεται μόνο σε εξουσιοδοτημένο χρήστη BackOffice."});
  res.json(await syncMyDataStore(req));
}catch(error){next(error)}});

// Uses the same receiving service and entitlement checks; never approves or pays.
let workerStarted=false,workerBusy=false;
export async function runMyDataReceivingSweep({minAgeMs=0}={}){
    if(backgroundDrain.stopping||workerBusy)return;workerBusy=true;
    try{
      await Promise.all([ensureSchema(),ensureStoreIntegrationSchema()]);
      const targets=await prisma.$queryRaw`SELECT c."companyId",c."storeId",c."metadataJson"->'myDataSyncHealth'->>'lastTriedAt' AS "lastTriedAt" FROM "StoreIntegrationCredential" c JOIN "Store" s ON s."id"=c."storeId" AND s."companyId"=c."companyId" WHERE c."kind"='MYDATA' AND c."enabled"=true AND (c."environment"='PRODUCTION' OR (c."environment"='SANDBOX' AND c."companyId"=${xmlDraftLabCompanyId} AND c."storeId"=${xmlDraftLabStoreId})) AND s."active"=true AND c."companyId" NOT ILIKE 'customer-demo-%' AND c."storeId" NOT ILIKE 'customer-demo-%' ORDER BY c."companyId",c."storeId"`;
      for(const target of targets){if(backgroundDrain.stopping)break;if(isCustomerDemoTenant(target))continue;if(minAgeMs&&target.lastTriedAt&&Date.now()-Date.parse(target.lastTriedAt)<minAgeMs)continue;try{
        const state=await companyModuleState(target.companyId);
        if(!state?.licenseAllowed||!state.activeModules.includes("DOCUMENTS"))continue;
        const owners=await prisma.$queryRaw`SELECT u."id" FROM "User" u WHERE u."role"='OWNER' AND (u."companyId"=${target.companyId} OR EXISTS (SELECT 1 FROM "OwnerCompanyAccess" a WHERE a."ownerId"=u."id" AND a."companyId"=${target.companyId})) ORDER BY u."id" LIMIT 1`;
        const owner=owners[0];
        if(!owner)continue;
        const lifecycle=await prisma.$transaction(tx=>readLifecycleGeneration(tx,target));
        if(lifecycle.maintenance||lifecycle.retired)continue;
        // No frozen browser payload is promoted: the service reloads current
        // credentials/cursor inside its existing locked receiving transaction.
        await withLifecycleContext({[target.storeId]:lifecycle.generation},()=>syncMyDataStore({user:{id:owner.id,companyId:target.companyId},body:{storeId:target.storeId},license:state}));
      }catch{console.warn("myDATA scheduled receiving failed; review the store integration status.")}}
    }catch{console.warn("myDATA scheduled receiving unavailable.")}finally{workerBusy=false}
}
export function startMyDataReceivingWorker(){
  if(backgroundDrain.stopping||workerStarted)return;workerStarted=true;
  const timer=setInterval(()=>backgroundDrain.track(runMyDataReceivingSweep()),15*60*1000);timer.unref?.();
  // Every restart used to start the 15 minutes again, so frequent deploys could keep postponing the receiving.
  const early=setTimeout(()=>backgroundDrain.track(runMyDataReceivingSweep({minAgeMs:12*60*1000})),2*60*1000);early.unref?.();
  backgroundDrain.onStop(()=>{clearInterval(timer);clearTimeout(early)});
}

router.get("/documents/mydata/status",requireCompanyModule("DOCUMENTS"),async(req,res,next)=>{try{
  await Promise.all([ensureSchema(),ensureStoreIntegrationSchema()]);const storeId=String(req.query.storeId||"");
  const store=await prisma.store.findFirst({where:{id:storeId,companyId:req.user.companyId},select:{id:true}});if(!store)return res.status(404).json({error:"Δεν βρέθηκε το κατάστημα."});
  const configured=await prisma.$queryRaw`SELECT "environment","enabled","metadataJson"->'myDataSyncHealth' AS "health" FROM "StoreIntegrationCredential" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id} AND "kind"='MYDATA' LIMIT 1`;
  const stats=await prisma.$queryRaw`SELECT COUNT(*)::int AS "documents",MAX("fetchedAt") AS "lastSyncAt" FROM "MyDataInboundDocument" WHERE "companyId"=${req.user.companyId} AND "storeId"=${store.id}`;
  const lifecycle=await prisma.$transaction(tx=>readLifecycleGeneration(tx,{companyId:req.user.companyId,storeId:store.id})),status=syncStatus.get(syncStatusKey(req.user.companyId,store.id,lifecycle.generation));
  const row=configured[0],health=row?.health||{},lastSyncAt=health.lastSyncAt||status?.lastSyncAt||null,lastSyncError=health.lastTriedAt?health.lastError||null:status?.lastSyncError||null;
  const watched=row?.environment==="PRODUCTION"&&row.enabled;
  res.json({configured:Boolean(row),enabled:Boolean(row?.enabled),environment:row?.environment||null,labLocked:!["SANDBOX","PRODUCTION"].includes(row?.environment),documents:stats[0]?.documents||0,lastSyncAt,lastReceivedAt:stats[0]?.lastSyncAt||null,lastSyncError,lastTriedAt:health.lastTriedAt||null,failingSince:health.failingSince||null,
    syncState:myDataSyncState({watched,lastSyncAt,lastSyncError,failingSince:health.failingSince}),serverAutomatic:row?.environment==="PRODUCTION",automaticIntervalMinutes:15,stockUpdated:false});
}catch(error){next(error)}});

export default router;

