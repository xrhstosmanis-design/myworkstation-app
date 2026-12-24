import {walletActivityFromRequest} from "../services/ai-wallet-activity.js";
import {withInvoiceWalletScope,throwIfWalletError,invoiceWalletResponsesFetch as fetch} from "../services/ai-wallet-invoice-metering.js";
import {loadInvoiceAssistantSource} from "../lib/invoice-assistant-source.js";
import {requireStaffGrant,staffError} from "../services/backoffice-staff-access.js";
import {Router} from "express";
import {z} from "zod";
import {prisma} from "../prisma.js";
import {requireCompanyModule} from "../middleware/module-access.js";
import {fillMissingPrintedGross,hasEquivalentPrintedEconomics,invoiceHumanQuantityReview,normalizedAssistantPages,parsePrintedPayable} from "./invoice-assistant-review.js";
import {invoiceAssistantPageCount,normalizePdfPageEvidence} from "../lib/invoice-assistant-page-count.js";
import {invoiceAssistantImageViews} from "../lib/invoice-assistant-image-views.js";
import {invoiceAssistantProviderError} from "../lib/invoice-assistant-provider-error.js";
import {alreadyDiscountedUnitCosts,freeLineDiscounts,invoiceAssistantDiscounts} from "../lib/invoice-assistant-discounts.js";
import {invoiceAssistantModel} from "../lib/openai-model-defaults.js";
import {verifiedSetUnit} from "../lib/invoice-assistant-set-units.js";

const router=Router();
const managers=new Set(["SUPER_ADMIN","OWNER","ADMIN","MANAGER"]);
const fields=new Set(["description","quantity","unitCost","discount1","discount2","discount3","exciseTotal","vatRate","invoiceUnit","stockUnitsPerInvoiceUnit"]);
const numericFields=new Set(["quantity","unitCost","discount1","discount2","discount3","exciseTotal","vatRate","stockUnitsPerInvoiceUnit"]);
const schema={
  type:"object",additionalProperties:false,required:["assistantMessage","corrections","printedLines","printedTotal","printedQuantityTotal","printedNetTotal","expectedPageCount","visiblePageNumbers","singlePageComplete","exciseColumnAbsent","unnumberedPageEvidence"],
  properties:{
    assistantMessage:{type:"string"},printedTotal:{type:"string"},printedQuantityTotal:{type:"string"},printedNetTotal:{type:"string"},expectedPageCount:{type:"integer"},visiblePageNumbers:{type:"array",items:{type:"integer"}},singlePageComplete:{type:"boolean"},exciseColumnAbsent:{type:"boolean"},unnumberedPageEvidence:{type:"array",items:{type:"object",additionalProperties:false,required:["imageIndex","documentNumber","fullPageVisible","printedTotalsVisible"],properties:{imageIndex:{type:"integer"},documentNumber:{type:"string"},fullPageVisible:{type:"boolean"},printedTotalsVisible:{type:"boolean"}}}},
    corrections:{type:"array",items:{type:"object",additionalProperties:false,required:["lineId","field","value","reason"],properties:{lineId:{type:"string"},field:{type:"string"},value:{type:"string"},reason:{type:"string"}}}},
    printedLines:{type:"array",items:{type:"object",additionalProperties:false,required:["sequence","supplierCode","description","quantity","invoiceUnit","stockUnitsPerInvoiceUnit","unitCost","unitDiscountAmount","lineDiscountAmount","discount1","discount2","discount3","exciseTotal","vatRate","netAmount","grossAmount","matchingLineId","confidence","reviewReason"],properties:Object.fromEntries(["sequence","supplierCode","description","quantity","invoiceUnit","stockUnitsPerInvoiceUnit","unitCost","unitDiscountAmount","lineDiscountAmount","discount1","discount2","discount3","exciseTotal","vatRate","netAmount","grossAmount","matchingLineId","confidence","reviewReason"].map(key=>[key,{type:"string"}]))}}
  }
};
const responseText=value=>typeof value?.output_text==="string"?value.output_text:(value?.output||[]).flatMap(item=>item.content||[]).find(part=>part.type==="output_text")?.text||"";
const number=value=>Number(String(value??"").replace(",","."));
const pageEvidenceSchema={type:"object",additionalProperties:false,required:["printedTotal","printedQuantityTotal","printedNetTotal","unnumberedPageEvidence"],properties:{printedTotal:{type:"string"},printedQuantityTotal:{type:"string"},printedNetTotal:{type:"string"},unnumberedPageEvidence:schema.properties.unnumberedPageEvidence}};

async function readUnnumberedPageEvidence(files,documentNumber,sourcePageCount){
  const pageViews=[];
  for(let index=0;index<files.length-1;index++)if(files[index]?.type==="input_text"&&(/Σελίδα \d+ από \d+: πλήρης φωτογραφία/.test(files[index].text)||/Σελίδα \d+, κάτω ζώνη/.test(files[index].text))&&files[index+1]?.type==="input_image")pageViews.push(files[index],files[index+1]);
  if(files.some(item=>item.type==="input_file"))pageViews.push(...files.filter(item=>item.type==="input_file"));
  if(!pageViews.length)throw new Error("Δεν υπάρχουν πλήρεις εικόνες για έλεγχο σελίδων.");
  const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,"Content-Type":"application/json"},signal:AbortSignal.timeout(120000),body:JSON.stringify({model:invoiceAssistantModel(),reasoning:{effort:"low"},max_output_tokens:5000,input:[{role:"user",content:[{type:"input_text",text:`Τα αρχεία περιέχουν ${sourcePageCount} φυσικές σελίδες συνολικά. Για PDF διάβασε κάθε εσωτερική σελίδα, όχι μόνο την πρώτη. Ο αριθμός του ίδιου δεμένου PDF είναι ${documentNumber}: αν μια σελίδα συνέχειας δεν τον επαναλαμβάνει, χρησιμοποίησέ τον μόνο εφόσον επαληθεύεις ότι ανήκει στο ίδιο παραστατικό. fullPageVisible για σελίδα συνέχειας σημαίνει ότι φαίνονται όλες οι γραμμές και ολόκληρο το φύλλο, ακόμη και αν δεν επαναλαμβάνει κεφαλίδα. Έλεγξε ΜΟΝΟ αν οι φωτογραφίες είναι αρίθμητα φύλλα του ίδιου παραστατικού με αριθμό ${documentNumber}. Κάθε φύλλο έχει πλήρη φωτογραφία και μεγέθυνση κάτω μέρους. Για ΚΑΘΕ φύλλο, βάλε imageIndex από 1, documentNumber ακριβώς όπως είναι τυπωμένο εκεί, fullPageVisible=true μόνο αν φαίνονται η κεφαλίδα με τον αριθμό, όλες οι γραμμές και το κάτω άκρο, printedTotalsVisible=true μόνο αν φαίνονται τα τελικά τυπωμένα σύνολα. Διάβασε από το τελευταίο φύλλο την ΤΕΛΙΚΗ ΑΞΙΑ ως printedTotal, τη ΣΥΝ. ΠΟΣ/ΤΑΣ ως printedQuantityTotal και την ΚΑΘΑΡΗ ΑΞΙΑ μετά την έκπτωση ως printedNetTotal. Το ΝΕΟ ΥΠΟΛΟΙΠΟ λογαριασμού δεν είναι printedTotal. Άφησε κενό string για κάθε δυσανάγνωστο σύνολο και false για αβέβαιη ορατότητα.`},...pageViews]}],text:{format:{type:"json_schema",name:"invoice_assistant_page_evidence",strict:true,schema:pageEvidenceSchema}}})});
  if(!response.ok)throw new Error(`HTTP ${response.status}`);
  const body=await response.json(),answer=responseText(body);
  if(!answer)throw new Error(`Απάντηση χωρίς δομημένα δεδομένα (${body.status||"άγνωστη κατάσταση"}, ${body.incomplete_details?.reason||"άγνωστη αιτία"}).`);
  return JSON.parse(answer);
}

function manager(req,res,next){
  if(req.user?.staffAccess===true){
    if(req.method==="POST"&&req.staffGrant?.capability==="invoice-ai.photo-preview"&&
      req.user.storeId&&req.body?.storeId===req.user.storeId&&Array.isArray(req.body.manualPhotos))return next();
    if(req.staffGrant?.capability==="invoice-ai.original-preview"&&req.user.storeId&&req.body?.manualPhotos===undefined)return next();
    return res.status(403).json({error:"Η ανάγνωση απαιτεί δικαίωμα στο επιλεγμένο κατάστημα."});
  }
  if(!req.posPurchaseOrderAccess&&(req.user?.tokenType==="STORE_OPERATOR"||!managers.has(req.user?.role)))return res.status(403).json({error:"Ο έλεγχος τιμολογίου είναι διαθέσιμος μόνο σε ιδιοκτήτη ή διαχειριστή."});
  next();
}

const source=(companyId,orderId,context)=>loadInvoiceAssistantSource(prisma,companyId,orderId,context);
const sourceContextSchema=z.object({inboxId:z.string().trim().min(1).max(200),storeId:z.string().trim().min(1).max(200)});
const manualPhotoSchema=z.object({
  storeId:sourceContextSchema.shape.storeId,
  manualPhotos:z.array(z.object({
    filename:z.string().trim().min(1).max(255),
    mimeType:z.enum(["image/jpeg","image/png","image/webp"]),
    contentData:z.string().max(10_000_000)
  }).refine(page=>page.contentData.startsWith(`data:${page.mimeType};base64,`)&&
    /^[A-Za-z0-9+/]+={0,2}$/.test(page.contentData.split(",")[1]))).min(1).max(5)
}).refine(input=>input.manualPhotos.reduce((total,page)=>total+page.contentData.length,0)<=10_000_000);

function assistantSourceContext(req,res,next){
  const input=req.method==="GET"?req.query:req.body;
  if(req.method==="POST"&&input?.manualPhotos!==undefined){
    if((req.posPurchaseOrderAccess&&req.user?.staffAccess!==true)||req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Οι φωτογραφίες παραγγελίας επιτρέπονται μόνο στο BackOffice."});
    const parsed=manualPhotoSchema.safeParse(input);
    if(!parsed.success||input.inboxId!==undefined)return res.status(400).json({error:"Επίλεξε 1–5 φωτογραφίες JPEG, PNG ή WebP, έως 7 MB συνολικά."});
    req.invoiceAssistantSource=parsed.data;
    return requireCompanyModule("DOCUMENTS")(req,res,error=>error?next(error):requireCompanyModule("INVENTORY")(req,res,next));
  }
  if(input?.inboxId===undefined){req.invoiceAssistantSource=req.user.staffAccess===true?{storeId:req.user.storeId}:{};return next()}
  try{req.invoiceAssistantSource=sourceContextSchema.parse(input)}catch(error){return res.status(400).json({error:"Απαιτείται συγκεκριμένη εγγραφή myDATA και επιλεγμένο κατάστημα."})}
  if(req.user.staffAccess===true&&req.invoiceAssistantSource.storeId!==req.user.storeId)throw staffError();
  if(req.posPurchaseOrderAccess&&req.user.staffAccess!==true||req.user?.tokenType==="STORE_OPERATOR")return res.status(403).json({error:"Ο έλεγχος από myDATA επιτρέπεται μόνο στο BackOffice."});
  return requireCompanyModule("DOCUMENTS")(req,res,error=>error?next(error):requireCompanyModule("INVENTORY")(req,res,next));
}

router.get("/purchase-orders/:orderId/invoice-assistant/source",requireCompanyModule("AI_READER"),manager,assistantSourceContext,async(req,res,next)=>{
  try{
    const result=await source(req.user.companyId,req.params.orderId,req.invoiceAssistantSource);
    if(!result)return res.status(404).json({error:"Δεν υπάρχει ενεργό πρόχειρο POS για αυτό το τιμολόγιο."});
    if(!result.pages.length)return res.status(409).json({error:req.invoiceAssistantSource.inboxId?"Δεν βρέθηκε το πρωτότυπο PDF της συγκεκριμένης εγγραφής myDATA στο ίδιο πρόχειρο και κατάστημα.":"Δεν βρέθηκαν όλες οι φωτογραφίες του τιμολογίου."});
    const supplier=await prisma.$queryRaw`SELECT "taxId" FROM "Supplier" WHERE "id"=${result.document.supplierId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if(req.user.staffAccess===true){
      if(result.document.storeId!==req.user.storeId)throw staffError();
      await requireStaffGrant(prisma,req.user,req.user.storeId,"invoice-ai.original-preview");
    }
    res.json({document:{id:result.document.id,documentNumber:result.document.documentNumber,totalGross:Number(result.document.totalGross||0),supplierTaxId:String(supplier[0]?.taxId||"")},pages:result.pages.map((page,index)=>({index:index+1,filename:page.filename,mimeType:page.mimeType,dataUrl:page.contentData}))});
  }catch(error){next(error)}
});

router.post("/purchase-orders/:orderId/invoice-assistant/preview",requireCompanyModule("AI_READER"),manager,assistantSourceContext,async(req,res,next)=>{
  try{
    const {message,history}=z.object({message:z.string().trim().min(1).max(1500),history:z.array(z.object({role:z.enum(["user","assistant"]),text:z.string().max(2000)})).max(12).default([])}).parse(req.body||{});
    if(!process.env.OPENAI_API_KEY)return res.status(503).json({error:"Δεν έχει ρυθμιστεί το κλειδί AI στον server."});
    const result=await source(req.user.companyId,req.params.orderId,req.invoiceAssistantSource);
    if(!result)return res.status(404).json({error:"Δεν υπάρχει ενεργό πρόχειρο POS για αυτό το τιμολόγιο."});
    if(!result.pages.length)return res.status(409).json({error:req.invoiceAssistantSource.inboxId?"Δεν βρέθηκε το πρωτότυπο PDF της συγκεκριμένης εγγραφής myDATA στο ίδιο πρόχειρο και κατάστημα.":"Δεν βρέθηκαν όλες οι φωτογραφίες του τιμολογίου."});
    if(req.user?.staffAccess===true){
      if(result.document.storeId!==req.user.storeId)throw staffError();
      await requireStaffGrant(prisma,req.user,req.user.storeId,req.invoiceAssistantSource.manualPhotos?'invoice-ai.photo-preview':'invoice-ai.original-preview');
    }
    return await withInvoiceWalletScope({companyId:req.user.companyId,storeId:result.document.storeId,invoiceDocumentId:req.invoiceAssistantSource.manualPhotos?undefined:result.document.id,activity:walletActivityFromRequest(req,{storeId:result.document.storeId,purpose:"INVOICE_ASSISTANT",documentId:req.invoiceAssistantSource.manualPhotos?null:result.document.id,documentNumber:result.document.documentNumber})},async()=>{
    const rows=await prisma.$queryRaw`SELECT "id","ocrSequence","supplierCode","description","quantity","unitCost","invoiceUnit","stockUnitsPerInvoiceUnit","discount1","discount2","discount3","exciseTotal","vatRate","netAmount","grossAmount","ocrRawText"
      FROM "PurchaseOrderLine" WHERE "orderId"=${req.params.orderId} ORDER BY COALESCE("ocrSequence",2147483647),"createdAt","id"`;
    const current=rows.map(row=>({...row,quantity:Number(row.quantity||0),unitCost:Number(row.unitCost||0),stockUnitsPerInvoiceUnit:Number(row.stockUnitsPerInvoiceUnit||1),discount1:Number(row.discount1||0),discount2:Number(row.discount2||0),discount3:Number(row.discount3||0),exciseTotal:Number(row.exciseTotal||0),vatRate:Number(row.vatRate||0),netAmount:Number(row.netAmount||0),grossAmount:Number(row.grossAmount||0)}));
    const supplierProfiles=await prisma.$queryRaw`SELECT p."profile" FROM "Supplier" s JOIN "InvoiceSupplierReadingProfile" p ON p."supplierTaxId"=s."taxId" AND p."isActive"=TRUE WHERE s."id"=${result.document.supplierId} AND s."companyId"=${req.user.companyId} LIMIT 1`;
    const learnedStockRules=Object.values(supplierProfiles[0]?.profile?.mappings||{}).filter(rule=>rule?.source==="SUPER_ADMIN_STOCK_RULE"&&rule.verified===true&&rule.invoiceUnit==="PACKAGE"&&rule.stockUnit==="PIECE"&&Number.isInteger(Number(rule.unitsPerPackage))&&Number(rule.unitsPerPackage)>0&&String(rule.supplierItemCode||"").trim()).map(rule=>({supplierCode:String(rule.supplierItemCode).trim(),piecesPerPackage:Number(rule.unitsPerPackage)})).slice(0,150);
    const sourcePageCount=await invoiceAssistantPageCount(result.pages);
    const instruction=`Πηγές: ${result.pages.length} αρχεία με ${sourcePageCount} φυσικές σελίδες συνολικά. Κάθε PDF περιέχει τις εσωτερικές του σελίδες: διάβασε ΟΛΕΣ, όχι μία σελίδα ανά αρχείο. Για αρίθμητο ενιαίο PDF, unnumberedPageEvidence έχει μία εγγραφή ανά φυσική σελίδα. Σε σελίδα συνέχειας χωρίς επανάληψη κεφαλίδας, δήλωσε fullPageVisible μόνο αν ολόκληρο το φύλλο και οι σειρές του φαίνονται, και documentNumber="${result.document.documentNumber}" μόνο αν επαληθεύεις ότι είναι το ίδιο παραστατικό από τη συνέχεια του ενιαίου PDF. Το τέλος χρειάζεται τυπωμένα σύνολα. Μην υποθέτεις πληρότητα από το πλήθος σελίδων του αρχείου. Αν οι πολλές φωτογραφίες είναι αρίθμητα φύλλα του ίδιου παραστατικού, κράτησε expectedPageCount=0 και visiblePageNumbers=[], αλλά συμπλήρωσε unnumberedPageEvidence με μία εγγραφή ΑΝΑ φωτογραφία στην ίδια σειρά: imageIndex από 1, documentNumber όπως τυπώνεται στο συγκεκριμένο φύλλο, fullPageVisible=true μόνο αν φαίνονται ο αριθμός παραστατικού, όλες οι σειρές του φύλλου και το κάτω άκρο (με ή χωρίς σύνολα), printedTotalsVisible=true μόνο στο φύλλο όπου φαίνεται πράγματι το τυπωμένο τελικό πληρωτέο και τα αθροίσματα. Αν λείπει ενδιάμεσο φύλλο ή τμήμα, άφησε fullPageVisible=false. Για αριθμημένα φύλλα βάλε unnumberedPageEvidence=[]. Αντέγραψε τα printedTotal, printedQuantityTotal και printedNetTotal από τα τυπωμένα σύνολα του τελευταίου φύλλου στα αντίστοιχα δομημένα πεδία, ανεξάρτητα από το assistantMessage· μην χρησιμοποιήσεις νέο υπόλοιπο λογαριασμού και μην τα συμπληρώσεις μόνο από την εντολή του χρήστη. Πρώτα έλεγξε την τυπωμένη ένδειξη αρίθμησης σελίδων σε κάθε φωτογραφία: expectedPageCount είναι ο συνολικός αριθμός φυσικών σελίδων του παραστατικού και visiblePageNumbers οι φυσικοί αριθμοί σελίδων που ΠΡΑΓΜΑΤΙΚΑ δόθηκαν. Αν δεν μπορείς να το επιβεβαιώσεις, expectedPageCount=0 και visiblePageNumbers=[]. Για μία φωτογραφία χωρίς τυπωμένο συνολικό πλήθος σελίδων (αρίθμητη ή με μόνο «Σελίδα: 1»), βάλε expectedPageCount=0, visiblePageNumbers=[] ή [1] αντίστοιχα και singlePageComplete=true ΜΟΝΟ όταν φαίνονται ολόκληρα η κεφαλίδα, όλες οι σειρές και το τελικό πληρωτέο στο ίδιο φύλλο χωρίς ένδειξη συνέχειας. Για ελλιπείς σελίδες ή αρίθμηση με γνωστό πλήθος singlePageComplete=false. Η ένδειξη «Σελίδα 2/2» σε μία μόνο φωτογραφία σημαίνει expectedPageCount=2, visiblePageNumbers=[2] και απαγορεύεται να θεωρήσεις το τιμολόγιο πλήρες. Μην αντιγράφεις το σύνολο κεφαλίδας ως απόδειξη πληρότητας γραμμών. Διάβασε ΟΛΕΣ τις φυσικές γραμμές στις φωτογραφίες με τη σειρά. Όταν η στήλη κωδικού τυπώνει σύντομο κωδικό και αμέσως μετά μακρύ αριθμό στην ίδια φυσική σειρά, κράτησε ΚΑΙ ΤΑ ΔΥΟ στο supplierCode με τη σειρά του εντύπου, π.χ. "633 1004931"· ο μακρύς μόνος του ή ο σύντομος μόνος του είναι ελλιπής. Μη μεταφέρεις αριθμό από τη διπλανή σειρά. Αν η μονάδα είναι ΣΕΤ και η περιγραφή γράφει καθαρά 3X250ML, πρότεινε 3 τεμάχια αποθήκης ανά ΣΕΤ, διατηρώντας την τυπωμένη ποσότητα ΣΕΤ. Η καθαρή αξία ανά γραμμή και το τυπωμένο συνολικό ΦΠΑ αρκούν για οικονομικό έλεγχο όταν δεν υπάρχει στήλη μικτού ποσού ανά σειρά· μην χαρακτηρίζεις όλες τις σειρές αβέβαιες μόνο γι’ αυτό. Κάθε πλήρης σελίδα ακολουθείται από τρεις επικαλυπτόμενες μεγεθύνσεις του ίδιου φύλλου (επάνω, μέση, κάτω)· χρησιμοποίησέ τες για ακριβή κωδικό, ονομασία, ποσότητα και αριθμητικές στήλες, αλλά κράτησε κάθε φυσική γραμμή μόνο μία φορά. Αν ο κωδικός ή η ονομασία δεν διαβάζεται καθαρά ούτε στη μεγέθυνση, άφησε το συγκεκριμένο πεδίο κενό, χαρακτήρισε τη γραμμή uncertain και μην συμπληρώσεις από μνήμη, άλλο προϊόν ή προηγούμενη συνομιλία. Πριν απαντήσεις, σύγκρινε το άθροισμα ποσοτήτων και καθαρών αξιών με τα τυπωμένα σύνολα και γράψε printedQuantityTotal και printedNetTotal (κενό string αν δεν υπάρχουν): μία γραμμή διαγραμμένη με στυλό μπορεί παρ’ όλα αυτά να περιλαμβάνεται στο σύνολο και πρέπει να επιστραφεί αν συμμετέχει. Δήλωσε exciseColumnAbsent=true μόνο αν ολόκληρος ο πίνακας και το τυπωμένο κάτω μέρος δείχνουν ότι δεν υπάρχει στήλη ΕΦΚ. Αν υπάρχει ΕΦΚ ή δεν φαίνεται καθαρά, βάλε false. Επέστρεψε μία printedLines εγγραφή ανά τυπωμένη γραμμή ακόμη και αν ΔΕΝ υπάρχει στο πρόχειρο· matchingLineId είναι το id της αντίστοιχης υπάρχουσας γραμμής ή κενό string. Διάβασε κάθε στήλη ανεξάρτητα: αν ένα πεδίο δεν φαίνεται, άφησε ΜΟΝΟ εκείνο κενό και διατήρησε όλους τους ευκρινείς κωδικούς, ποσότητες, τιμές, εκπτώσεις και ΦΠΑ της ίδιας γραμμής. confidence="certain" μόνο όταν όλα τα πεδία διακρίνονται, αλλιώς "uncertain" χωρίς να σβήσεις τα πεδία που φαίνονται· μην εφευρίσκεις αριθμούς. Για κάθε printedLines γράψε reviewReason: κενό string όταν είναι certain, αλλιώς συγκεκριμένα ποιο πεδίο και γιατί δεν επαληθεύεται από τη φωτογραφία. Μην αποκαλείς μια σειρά certain αν στην απάντησή σου περιγράφεις αβεβαιότητα γι’ αυτή. Η τυπωμένη «ΜΙΚΤΗ ΑΞΙΑ» ενδέχεται να είναι πριν από έκπτωση και ΦΠΑ, ενώ το grossAmount εδώ σημαίνει τελικό ποσό γραμμής μετά έκπτωση και ΦΠΑ. Αν η στήλη γράφει «ΑΞΙΑ ΕΚΠΤΩΣΗΣ» ανά φυσική γραμμή, το ποσό αφαιρείται ΜΙΑ φορά από την αρχική μικτή αξία της γραμμής και μπαίνει στο lineDiscountAmount, ποτέ στο unitDiscountAmount ή σε ποσοστό. Παράδειγμα: 3 × 1,59 € = 4,77 €, έκπτωση γραμμής 1,91 €, καθαρό 2,86 €: lineDiscountAmount=1.91, unitDiscountAmount=0, discount1/2/3=0. Αν δεν υπάρχει τέτοια στήλη, lineDiscountAmount=0. Έλεγξε κάθε γραμμή και το τυπωμένο άθροισμα εκπτώσεων. Αν το έντυπο έχει δύο επίπεδα έκπτωσης (ποσό ανά μονάδα και ποσοστό), διάβασε την αρχική τιμή unitCost, το σταθερό ποσό ανά μονάδα unitDiscountAmount και τις ρητές ποσοστιαίες εκπτώσεις χωριστά (0 αν δεν υπάρχουν), και χρησιμοποίησε την τυπωμένη καθαρή αξία για επαλήθευση. Οι τιμές των αριθμητικών πεδίων είναι δεκαδικά strings χωρίς σύμβολα. Το printedTotal είναι το πληρωτέο όπως φαίνεται τυπωμένο στο έντυπο, ή κενό string αν δεν διαβάζεται· το αποθηκευμένο ποσό εγγράφου μπορεί να είναι λανθασμένο. Σύγκρινε χωριστά κωδικό, περιγραφή, ποσότητα, αρχική τιμή, εκπτώσεις, καθαρό, ΕΦΚ, ΦΠΑ, μικτό και πλήθος γραμμών. Στη MERENDA και ανάλογες γραμμές, σταθερή έκπτωση 0,26 € ανά τεμάχιο μπορεί να αποθηκεύεται ως ισοδύναμο 11,50442% στην Έκπτωση 1, ακολουθούμενο από τυπωμένο 18% στην Έκπτωση 2. Αν ποσότητα × αρχική τιμή × διαδοχικές εκπτώσεις δίνει την ίδια τυπωμένη καθαρή αξία και ΦΠΑ/μικτό, ΜΗΝ δηλώνεις λάθος μόνο επειδή το πρώτο πεδίο είναι ποσοστό αντί για σταθερό ποσό. Οι corrections αφορούν μόνο πραγματικές διαφορές σε υπαρκτά lineId, ποτέ ίδια τιμή ή ίδιο ΦΠΑ, και περιέχουν την τεκμηρίωση από το έντυπο. Οι ελλείπουσες γραμμές εμφανίζονται στο printedLines χωρίς matchingLineId. Για αβέβαιη ανάγνωση περιέγραψε τι χρειάζεται έλεγχο, χωρίς αριθμητική πρόταση. Ποσότητα τιμολογίου και μονάδα αποθήκης είναι διαφορετικά πεδία: 48 πακέτα × 100 τεμάχια σημαίνει quantity=48, invoiceUnit=PACKAGE, stockUnitsPerInvoiceUnit=100. Στο printedLines.invoiceUnit γράψε KG για τυπωμένα κιλά, GR για γραμμάρια, LITER για λίτρα ή ML για χιλιοστόλιτρα. Κράτησε ακριβώς την τυπωμένη ποσότητα και τιμή. Για αυτές τις μετρικές μονάδες άφησε το stockUnitsPerInvoiceUnit κενό ώστε να επιβεβαιωθεί η μονάδα αποθήκης από τον χειριστή. ΕΦΚ είναι ποσό ανά γραμμή και προστίθεται στην καθαρή φορολογητέα αξία πριν από ΦΠΑ. Μην τον συγχέεις με εγγυοδοσία. Επιτρεπτά πεδία διορθώσεων: ${[...fields].join(", ")}. Δώσε σύντομο assistantMessage στα ελληνικά και επισήμανε τυχόν ασυμφωνία συνόλου ακόμη και αν η διαφορά είναι έως 0,05 €, όταν υπάρχουν λάθη σε γραμμές. Πρόταση μόνο· δεν εκτελείς πληρωμή, εκμάθηση, οριστικοποίηση ή απόθεμα. Αποθηκευμένο ποσό από προηγούμενη ανάγνωση (όχι απαραίτητα σωστό) ${Number(result.document.totalGross||0)} €. Υπάρχουσες γραμμές: ${JSON.stringify(current).slice(0,45000)}. Ρητά αποθηκευμένοι κανόνες συσκευασίας μόνο του ίδιου ΑΦΜ και κωδικού: ${JSON.stringify(learnedStockRules).slice(0,12000)}. Χρησιμοποίησέ τους μόνο για stockUnitsPerInvoiceUnit σε τυπωμένη μονάδα PACKAGE με ακριβώς ίδιο supplierCode. Ο συντελεστής αποθήκης δεν απαιτείται να αναγράφεται στο έντυπο όταν έχει επιβεβαιωθεί από αυτόν τον κανόνα· διατήρησε την τυπωμένη ποσότητα και καθαρή αξία ανεξάρτητες. Αν λείπει κανόνας, ο κωδικός δεν ταυτίζεται, ή άλλο πεδίο είναι δυσδιάκριτο, δήλωσε συγκεκριμένα ΠΡΟΣ ΕΛΕΓΧΟ. Ιστορικό συζήτησης: ${JSON.stringify(history).slice(0,16000)}. Νέα οδηγία: ${message}`;
    const files=await invoiceAssistantImageViews(result.pages);
    const response=await fetch("https://api.openai.com/v1/responses",{method:"POST",headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,"Content-Type":"application/json"},signal:AbortSignal.timeout(120000),body:JSON.stringify({model:invoiceAssistantModel(),reasoning:{effort:"medium"},max_output_tokens:30000,input:[{role:"user",content:[{type:"input_text",text:instruction},...files]}],text:{format:{type:"json_schema",name:"invoice_assistant_preview",strict:true,schema}}})});
    if(!response.ok){const failure=await invoiceAssistantProviderError(response);return res.status(failure.status).json({error:failure.message})}
    const parsed=JSON.parse(responseText(await response.json()));
    let pageVerificationIssue="";
    if(!req.invoiceAssistantSource.manualPhotos&&sourcePageCount>1&&parsed.expectedPageCount===0&&Array.isArray(parsed.visiblePageNumbers)&&parsed.visiblePageNumbers.length===0){
      const missingEvidence=!Array.isArray(parsed.unnumberedPageEvidence)||parsed.unnumberedPageEvidence.length!==sourcePageCount;
      const missingTotals=![parsed.printedTotal,parsed.printedQuantityTotal,parsed.printedNetTotal].every(value=>String(value??"").trim());
      if(missingEvidence||missingTotals){
        try{
          const verification=await readUnnumberedPageEvidence(files,result.document.documentNumber,sourcePageCount);
          if(missingEvidence||missingTotals)parsed.unnumberedPageEvidence=verification.unnumberedPageEvidence;
          for(const field of ["printedTotal","printedQuantityTotal","printedNetTotal"])if(!String(parsed[field]??"").trim())parsed[field]=verification[field];
        }catch(error){throwIfWalletError(error);pageVerificationIssue=`Ανεξάρτητος έλεγχος σελίδων: ${String(error.message||error).slice(0,180)}.`;}
      }
    }
    const ids=new Set(current.map(row=>row.id));
    const corrections=(Array.isArray(parsed.corrections)?parsed.corrections:[]).filter(item=>ids.has(item.lineId)&&fields.has(item.field)).filter(item=>{
      if(item.field==="invoiceUnit")return ["PIECE","PACKAGE"].includes(item.value);
      if(item.field==="description")return typeof item.value==="string"&&item.value.trim().length>0&&item.value.length<=250;
      if(!numericFields.has(item.field))return false;
      const n=number(item.value);
      return Number.isFinite(n)&&n>=0&&n<=1000000&&(item.field!=="quantity"||n>0)&&(item.field!=="vatRate"||n<=100)&&(item.field!=="stockUnitsPerInvoiceUnit"||n>=1)&&(item.field!=="stockUnitsPerInvoiceUnit"||Number.isInteger(n))&&(!item.field.startsWith("discount")||n<=100);
    }).filter(item=>{const before=current.find(row=>row.id===item.lineId)?.[item.field];return numericFields.has(item.field)?Math.abs(number(before)-number(item.value))>0.000001:String(before??"").trim()!==String(item.value).trim()}).slice(0,100).map(item=>({lineId:item.lineId,field:item.field,value:String(item.value).slice(0,250),reason:String(item.reason||"").slice(0,400)}));
    const netUnitCosts=alreadyDiscountedUnitCosts((Array.isArray(parsed.printedLines)?parsed.printedLines:[]).slice(0,150).map(line=>({quantity:number(line.quantity),unitCost:number(line.unitCost),unitDiscountAmount:number(line.unitDiscountAmount),lineDiscountAmount:number(line.lineDiscountAmount),printedDiscounts:[line.discount1,line.discount2,line.discount3].map(number),netAmount:String(line.netAmount??"").trim()===""?NaN:number(line.netAmount)})));
    const used=new Set(),netPriceLineIds=new Set();const mappedLines=(Array.isArray(parsed.printedLines)?parsed.printedLines:[]).slice(0,150).map((line,index)=>{const matchingLineId=ids.has(line.matchingLineId)&&!used.has(line.matchingLineId)?line.matchingLineId:"";if(matchingLineId)used.add(matchingLineId);const unitCost=number(line.unitCost),quantity=number(line.quantity),basket=number(line.unitDiscountAmount),lineDiscount=number(line.lineDiscountAmount);
      const printedPercentages=[line.discount1,line.discount2,line.discount3].map(number);
      const netUnitCost=netUnitCosts[index];
      if(netUnitCost!==null){
        if(matchingLineId)netPriceLineIds.add(matchingLineId);
        return verifiedSetUnit({...line,unitCost:String(netUnitCost),unitDiscountAmount:"0",lineDiscountAmount:"0",discount1:"0",discount2:"0",discount3:"0",reviewReason:String(line.reviewReason||"").slice(0,300),sequence:String(index+1),matchingLineId},learnedStockRules);
      }
      const hasLineDiscount=Number.isFinite(lineDiscount)&&lineDiscount>0&&Number.isFinite(quantity)&&quantity>0&&Number.isFinite(unitCost)&&unitCost>0&&lineDiscount<quantity*unitCost&&!(basket>0)&&Math.abs((quantity*unitCost-lineDiscount)*printedPercentages.reduce((factor,discount)=>factor*(1-discount/100),1)-number(line.netAmount))<=0.05;
      const hasBasket=Number.isFinite(unitCost)&&unitCost>0&&Number.isFinite(basket)&&basket>0&&basket<unitCost;
      const freeDiscounts=freeLineDiscounts({quantity,unitCost,unitDiscountAmount:basket,lineDiscountAmount:lineDiscount,printedDiscounts:printedPercentages,netAmount:String(line.netAmount??"").trim()===""?NaN:number(line.netAmount)});
      const [discount1,discount2,discount3]=freeDiscounts||invoiceAssistantDiscounts({quantity:number(line.quantity),unitCost,unitDiscountAmount:hasLineDiscount?lineDiscount/quantity:hasBasket?basket:0,printedDiscounts:printedPercentages,netAmount:number(line.netAmount)});
      const percentageNet=quantity*unitCost*printedPercentages.reduce((factor,discount)=>factor*(1-discount/100),1);
      const percentageExplainsNet=Number.isFinite(percentageNet)&&Number.isFinite(number(line.netAmount))&&Math.abs(percentageNet-number(line.netAmount))<=0.05;
      const invalidDiscount=!freeDiscounts&&lineDiscount>0&&!hasLineDiscount&&!percentageExplainsNet;
      const reviewReason=invalidDiscount?"Η τυπωμένη έκπτωση γραμμής δεν συμφωνεί με την καθαρή αξία.":String(line.reviewReason||"").slice(0,300);
      return verifiedSetUnit({...line,discount1:String(discount1),discount2:String(discount2),discount3:String(discount3),confidence:invalidDiscount||reviewReason.trim()?"uncertain":line.confidence,reviewReason,sequence:String(index+1),matchingLineId},learnedStockRules)});
    const printedTotal=parsePrintedPayable(parsed.printedTotal);
    const printedLines=fillMissingPrintedGross(mappedLines,{printedTotal,exciseColumnAbsent:parsed.exciseColumnAbsent===true});
    const matchedIds=new Set(printedLines.map(line=>line.matchingLineId).filter(Boolean));
    const equivalentDiscountLines=new Set(printedLines.filter(line=>hasEquivalentPrintedEconomics(current.find(row=>row.id===line.matchingLineId),line)).map(line=>line.matchingLineId));
    const safeCorrections=corrections.filter(change=>!change.field.startsWith("discount")||!equivalentDiscountLines.has(change.lineId)).filter(change=>!netPriceLineIds.has(change.lineId)||change.field!=="unitCost"&&!change.field.startsWith("discount"));
    parsed.unnumberedPageEvidence=normalizePdfPageEvidence(parsed.unnumberedPageEvidence,result.pages,result.document.documentNumber);
    const {checks,reviewReady,quantityReviewRequired}=invoiceHumanQuantityReview({...normalizedAssistantPages({...parsed,sourcePageCount}),sourcePageCount,printedLines,printedTotal,printedQuantityTotal:parsed.printedQuantityTotal,printedNetTotal:parsed.printedNetTotal,unnumberedPageEvidence:parsed.unnumberedPageEvidence,documentNumber:result.document.documentNumber});
    const issues=[pageVerificationIssue||null,!checks.pagesComplete?`Σελίδες: το μοντέλο δήλωσε ${parsed.expectedPageCount} / ${JSON.stringify(parsed.visiblePageNumbers)}, φυσικές σελίδες ${sourcePageCount}, τεκμήρια ${JSON.stringify(parsed.unnumberedPageEvidence||[]).slice(0,500)}, πλήρες μονόφυλλο ${parsed.singlePageComplete}.`:null,!checks.grossAgrees?`Πληρωτέο γραμμών ${Number(checks.grossSum).toFixed(2)} € αντί τυπωμένου ${printedTotal??"άγνωστο"} €.`:null,!checks.quantityAgrees?`Ποσότητα γραμμών ${checks.quantitySum} αντί τυπωμένης ${parsed.printedQuantityTotal||"άγνωστης"}.`:null,!checks.netAgrees?`Καθαρό γραμμών ${Number(checks.netSum).toFixed(2)} € αντί τυπωμένου ${parsed.printedNetTotal||"άγνωστου"} €.`:null].filter(Boolean);
    res.json({assistantMessage:String(parsed.assistantMessage||"").slice(0,5000),corrections:reviewReady?safeCorrections.filter(change=>matchedIds.has(change.lineId)):[],printedLines,printedTotal,printedQuantityTotal:parsed.printedQuantityTotal,printedNetTotal:parsed.printedNetTotal,quantityReviewRequired,reviewOnly:true,pagesComplete:reviewReady,pageWarning:reviewReady?"":`${issues.join(" ")} Οι προτάσεις δεν εφαρμόζονται.`});
  });
  }catch(error){next(error)}
});

export default router;

