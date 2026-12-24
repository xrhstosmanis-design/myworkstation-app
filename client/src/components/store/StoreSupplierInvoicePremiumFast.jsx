import useCameraAcquisition from "./useCameraAcquisition.js";
import {captureCameraFrame} from "../../lib/camera-acquisition.js";
import DocumentScanButton from "./DocumentScanButton.jsx";
import DocumentPagePreview from "./DocumentPagePreview.jsx";
import InvoiceFilePageSummary from "./InvoiceFilePageSummary.jsx";
import StoreCreditPaymentOptions from "./StoreCreditPaymentOptions.jsx";
import StorePaymentDeductions from "./StorePaymentDeductions.jsx";
import {paymentSummary,settlePaymentCredits} from "../../lib/pos-payment-deductions.js";
import {settleUploadedCredit} from "../../lib/pos-uploaded-credit-cash.js";
import DocumentCameraFocus from "./DocumentCameraFocus.jsx";
import React,{useEffect,useMemo,useRef,useState} from "react";
import {Camera,FileUp,Wallet} from "lucide-react";
import useMobileDocumentPhotos from "./useMobileDocumentPhotos.js";
import MobileDocumentPhotosQr from "./MobileDocumentPhotosQr.jsx";
import {mergeFastInvoiceHeaders} from "../../lib/invoice-fast-header-merge.js";
import {fastInvoiceHeaderRequest} from "../../lib/invoice-fast-header-request.js";
import {hasConflictingFastSuppliers,hasUnresolvedFastRecipientVat,knownSupplierFromFastHeaders} from "../../lib/invoice-fast-supplier-match.js";
import {prepareDocumentFile} from "../../lib/document-image-quality.js";
import InvoiceQrCamera from "./InvoiceQrCamera.jsx";
import InvoiceQrScanner from "./InvoiceQrScanner.jsx";
import InvoiceVatInbox from "./InvoiceVatInbox.jsx";

const num=v=>Number(String(v??"0").replace(/\s/g,"").replace(/\.(?=\d{3}(?:\D|$))/g,"").replace(",",".").replace(/[^0-9.-]/g,""))||0;
const readFile=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error("Δεν διαβάστηκε το παραστατικό."));r.readAsDataURL(file)});
const paymentKey=()=>`pos-invoice-${Date.now()}-${Math.random().toString(36).slice(2,10)}`;

function monitorBackgroundV244({api,jobId,documentNumber,setMessage,onChanged}){
  const startedAt=Date.now(),poll=async()=>{
    try{
      const result=await api(`/api/commerce/ai-reader/fast-status/${encodeURIComponent(jobId)}`);
      if(result?.done){
        const review=Boolean(result.reconciliationRequired),difference=Number(result.reconciliationDifference||0),lineCount=Number(result.lineCount||0);
        if(lineCount<=0){setMessage?.(`❌ Τιμολόγιο ${documentNumber}: η ανάγνωση ολοκληρώθηκε χωρίς γραμμές. Δεν θεωρείται επιτυχής και χρειάζεται ασφαλές retry του ίδιου job.`);return}
        setMessage?.(review?`⚠️ Τιμολόγιο ${documentNumber}: πέρασε κανονικά στο BackOffice ως πρόχειρο με ${lineCount} γραμμές. Ο οικονομικός έλεγχος έχει διαφορά ${difference.toFixed(2)} € και χρειάζεται διόρθωση πριν από έγκριση ή αποθήκη.`:`✅ Τιμολόγιο ${documentNumber}: ολοκληρώθηκε σωστά στο BackOffice (${lineCount} γραμμές, οικονομικός έλεγχος ΟΚ).`);
        onChanged?.();return;
      }
      if(result?.reviewRequired){setMessage?.(`⚠️ Τιμολόγιο ${documentNumber}: η αυτόματη ανάγνωση χρειάζεται έλεγχο στο υπάρχον πρόχειρο${result.error?` — ${result.error}`:""}. Μην ανεβάσεις ξανά το αρχείο.`);onChanged?.();return}
      if(result?.failed){setMessage?.(`❌ Τιμολόγιο ${documentNumber}: η αυτόματη ανάγνωση απέτυχε${result.error?` — ${result.error}`:""}. Χρησιμοποίησε ασφαλές retry του ίδιου job· μην ανεβάσεις ξανά το αρχείο.`);return}
    }catch{}
    const elapsed=Date.now()-startedAt;
    if(elapsed>=30*1000&&elapsed<33*1000)setMessage?.(`⏳ Τιμολόγιο ${documentNumber}: η ανάγνωση συνεχίζεται πέρα από τον στόχο των 15 δευτερολέπτων. Δεν έχει δηλωθεί επιτυχία.`);
    if(elapsed<3*60*1000)setTimeout(poll,2000);else setMessage?.(`❌ Τιμολόγιο ${documentNumber}: δεν ολοκληρώθηκε εντός 3 λεπτών. Μην κάνεις δεύτερο upload· απαιτείται έλεγχος του ίδιου job.`);
  };
  setTimeout(poll,2000);
}

export default function StoreSupplierInvoicePremiumFast({api,store,suppliers=[],onChanged,onCompleted,setMessage}){
  const cameraSession=useCameraAcquisition(store.id);
  const [pages,setPages]=useState([]),[supplierId,setSupplierId]=useState(""),[amount,setAmount]=useState(""),[documentNumber,setDocumentNumber]=useState(""),[documentDate,setDocumentDate]=useState(""),[documentType,setDocumentType]=useState(""),[creditDetected,setCreditDetected]=useState(false),[mode,setMode]=useState(""),[paymentMethod,setPaymentMethod]=useState("CASH_SHIFT"),[busy,setBusy]=useState(false),[reading,setReading]=useState(false),[status,setStatus]=useState("Επίλεξε έως 5 αρχεία του ίδιου τιμολογίου (εικόνες ή PDF)."),[cameraOpen,setCameraOpen]=useState(false),[stream,setStream]=useState(null),[supplierCandidate,setSupplierCandidate]=useState({name:"",taxId:""}),[createdSupplier,setCreatedSupplier]=useState(null),[savingSupplier,setSavingSupplier]=useState(false),[vatLookup,setVatLookup]=useState({busy:false,verified:false,message:""});
  const [creditSelection,setCreditSelection]=useState(null);
  const creditAttempt=useRef(null),creditSubmitting=useRef(false),creditActive=useRef(true);
  useEffect(()=>{creditActive.current=true;return()=>{creditActive.current=false}},[]);
  const videoRef=useRef(null),canvasRef=useRef(null),manualAmount=useRef(false),manualDocumentNumber=useRef(false),manualSupplier=useRef(false);
  const [supplierNeedsReview,setSupplierNeedsReview]=useState(false);
  useEffect(()=>{if(!cameraOpen||!stream||!videoRef.current)return;const video=videoRef.current;video.srcObject=stream;const play=()=>video.play().catch(()=>{});if(video.readyState>=2)play();else video.addEventListener("loadedmetadata",play,{once:true});return()=>video.removeEventListener("loadedmetadata",play)},[cameraOpen,stream]);
  const [invoiceQrOpen,setInvoiceQrOpen]=useState(false);
  const [invoiceScannerOpen,setInvoiceScannerOpen]=useState(false);
  const [selectedInboxId,setSelectedInboxId]=useState(null);
  const supplierOptions=useMemo(()=>createdSupplier&&!suppliers.some(x=>String(x.id)===String(createdSupplier.id))?[createdSupplier,...suppliers]:suppliers,[suppliers,createdSupplier]);
  const supplier=useMemo(()=>supplierOptions.find(x=>String(x.id)===String(supplierId))||null,[supplierOptions,supplierId]);
  const [creditMark,setCreditMark]=useState("");
  const [lookingUpCredit,setLookingUpCredit]=useState(false);
  const creditLookupPending=useRef(false);
  const creditLookupScope=useRef(null);
  const lookupScope=useMemo(()=>({storeId:store.id,documentType,supplierId,documentDate,amount,documentNumber,pages}),[store.id,documentType,supplierId,documentDate,amount,documentNumber,pages]);
  creditLookupScope.current=lookupScope;
  const lookupCredit=async()=>{
    if(creditLookupPending.current||!pages.length||documentType!=="CREDIT_NOTE"||!supplier)return;
    const mark=creditMark.trim();
    creditLookupPending.current=true;setLookingUpCredit(true);
    try{
      const data=await api("/api/commerce/documents/pos-inbox",{method:"POST",body:JSON.stringify({storeId:store.id,creditMark:mark})});
      if(!creditActive.current||creditLookupScope.current!==lookupScope)return;
      const header=data?.header;
      if(header?.mark!==mark||header.documentType!=="CREDIT_NOTE"||
        header.supplierTaxId!==String(supplier.taxId||"").replace(/\D/g,"")||
        header.documentDate!==documentDate||Math.round(Number(header.totalGross)*100)!==Math.round(num(amount)*100)){
        throw Error("Το MARK δεν συμφωνεί με τον προμηθευτή, την ημερομηνία ή το ποσό. Έλεγξε το πρωτότυπο.");
      }
      manualDocumentNumber.current=true;
      setDocumentNumber(header.documentNumber);
      setStatus("Βρέθηκε το πιστωτικό στο myDATA. Έλεγξε το πρωτότυπο και επίλεξε πώς θα χρησιμοποιηθεί το πιστωτικό.");
    }catch(error){if(creditActive.current)setStatus(error.message||"Η αναζήτηση του πιστωτικού δεν ολοκληρώθηκε.")}
    finally{creditLookupPending.current=false;if(creditActive.current)setLookingUpCredit(false)}
  };
  const paymentSource=paymentMethod==="CASH_SHIFT"?"CASH_SHIFT":"EXTERNAL";
  const paymentMethodLabel={CASH_SHIFT:"Μετρητά από ενεργή βάρδια",CORPORATE_CARD:"Εταιρική κάρτα",BANK_TRANSFER:"Τραπεζική μεταφορά",EMPLOYEE_REIMBURSEMENT:"Πληρωμή υπαλλήλου προς επιστροφή"}[paymentMethod];
  const file=pages[0]?.originalFile||pages[0]?.file||null,fileDataUrl=pages[0]?.originalDataUrl||pages[0]?.dataUrl||"";
  useEffect(()=>()=>{stream?.getTracks?.().forEach(track=>track.stop())},[stream]);
  const stopCamera=()=>{cameraSession.cancel();stream?.getTracks?.().forEach(t=>t.stop());setStream(null);setCameraOpen(false)};
  const openInvoiceQr=()=>{stopCamera();setInvoiceQrOpen(true)};
  const readInvoiceQr=data=>{
    setSelectedInboxId(data.header.documentType==="CREDIT_NOTE"?null:data.inboxId||null);
    setInvoiceQrOpen(false);setInvoiceScannerOpen(false);
    const header=data.header,known=knownSupplierFromFastHeaders([header],supplierOptions),credit=header.documentType==="CREDIT_NOTE";
    setCreditMark(credit?String(header.mark||""):"");
    manualAmount.current=false;manualDocumentNumber.current=false;manualSupplier.current=false;setSupplierNeedsReview(false);
    setPages([{file:data.file,dataUrl:data.dataUrl,originalFile:data.file,originalDataUrl:data.dataUrl,fastDocumentType:header.documentType,fastProductLines:[],fastHeader:header}]);
    setSupplierId(known?.id||"");setCreatedSupplier(known&&!suppliers.some(s=>String(s.id)===String(known.id))?known:null);setSupplierCandidate({name:header.supplierName||"",taxId:header.supplierTaxId||""});setAmount(Number(header.totalGross).toFixed(2).replace(".",","));setDocumentNumber(header.documentNumber);setDocumentDate(header.documentDate);setDocumentType(header.documentType);setCreditDetected(credit);setMode("");
    setStatus(`${data.inboxId?"Πρωτότυπο PDF από τη θυρίδα myDATA":"Πρωτότυπο PDF μέσω QR"} · ${data.pageCount} φυσικές σελίδες. Έλεγξε κατάστημα, προμηθευτή, αριθμό και ποσό. ${known?"Επίλεξε εσύ πληρωμή ή πίστωση.":"Ο προμηθευτής χρειάζεται έλεγχο με το ΑΦΜ."} Τα προϊόντα θα διαβαστούν στο ίδιο πρόχειρο από τον βοηθό.`);
  };
  const selectFiles=async selected=>{
    const incoming=Array.from(selected||[]).filter(Boolean);
    setSelectedInboxId(null);
    if(!incoming.length||savingSupplier||vatLookup.busy||creditLookupPending.current)return;
    if(incoming.length>5-pages.length){setMessage?.(`⚠️ Μπορείς να ανεβάσεις μέχρι 5 αρχεία για το ίδιο τιμολόγιο. Έχεις ήδη επιλέξει ${pages.length}.`);return}
    const initial=pages.length===0;
    setReading(true);setStatus("Προετοιμασία αρχείων και γρήγορη ανάγνωση βασικών στοιχείων…");
    try{
      const prepared=[];
      for(const next of incoming){const result=await prepareDocumentFile(next,{strict:true,maxSide:3000,enhance:true}),clean=result.file;prepared.push({file:clean,dataUrl:await readFile(clean),originalFile:next,originalDataUrl:result.changed?await readFile(next):null,imageQuality:result.quality})}
      const nextPages=[...pages,...prepared];setPages(nextPages);
      if(initial){setPackagingOffsetInput("");manualAmount.current=false;manualDocumentNumber.current=false;manualSupplier.current=false;setSupplierNeedsReview(false);setSupplierId("");setAmount("");setDocumentNumber("");setDocumentDate("");setDocumentType("");setCreditDetected(false);setMode("");setCreatedSupplier(null);setSupplierCandidate({name:"",taxId:""})}
      const headerPages=initial&&nextPages.length>1?[nextPages[0],nextPages[nextPages.length-1]]:[nextPages[nextPages.length-1]];
      const headerResults=[],headerErrors=[];
      // Pages may be selected back-first and a continuation page may not carry
      // supplier/header fields. Read every candidate independently so one weak
      // page can never prevent the real first page from being processed.
      const processedPages=[...nextPages];
      // The LAB-proven path reads one page after the other. Concurrent FAST
      // requests exhausted the shared provider and made both pages fail.
      for(const sourcePage of headerPages){
        try{
          const result=await api("/api/commerce/ai-reader/fast-header",{method:"POST",timeoutMs:100000,body:JSON.stringify(fastInvoiceHeaderRequest({storeId:store.id,sourcePage}))});
          if(!result)continue;
          headerResults.push(result);
          const pageIndex=processedPages.indexOf(sourcePage);
          if(pageIndex>=0)processedPages[pageIndex]={...sourcePage,fastProductLines:Array.isArray(result.productLines)?result.productLines:[],fastDocumentType:result.documentType,fastHeader:result};
        }catch(error){headerErrors.push(error)}
      }
      setPages(processedPages);
      if(processedPages.some(page=>page.fastDocumentType==="CREDIT_NOTE")){setDocumentType("CREDIT_NOTE");setCreditDetected(true)}
      if(!headerResults.length)throw headerErrors.at(-1)||new Error("Δεν διαβάστηκαν βασικά στοιχεία από τα επιλεγμένα αρχεία.");
      const imageHeaders=processedPages.length>1&&processedPages.every(page=>page.file?.type?.startsWith("image/"))
        ?processedPages.map(page=>page.fastHeader).filter(Boolean):undefined;
      const {supplierHeader:supplierMeta,documentHeader:documentMeta,totalHeader:totalMeta,totalNeedsReview,documentNumberNeedsReview,confidence}=mergeFastInvoiceHeaders(headerResults,{imageHeaders});
      const supplierConflict=Boolean(imageHeaders&&hasConflictingFastSuppliers(imageHeaders,supplierOptions));
      const recipientVatConflict=hasUnresolvedFastRecipientVat(processedPages.map(page=>page.fastHeader),supplierOptions);
      const supplierReview=supplierConflict||recipientVatConflict;
      const knownSupplier=supplierReview?null:knownSupplierFromFastHeaders(imageHeaders||headerResults,supplierOptions);
      setSupplierNeedsReview(supplierReview);
      if(supplierReview){
        if(!manualSupplier.current)setSupplierId("");
        setSupplierCandidate({name:"",taxId:""});
      }else{
        if(knownSupplier&&!manualSupplier.current&&(initial||!supplierId))setSupplierId(knownSupplier.id);
        const candidate=imageHeaders?.find(header=>String(header.supplierTaxId||"").replace(/\D/g,"").length===9)||supplierMeta;
        if(candidate&&(initial||!supplierCandidate.name))setSupplierCandidate({name:String(candidate.supplierName||""),taxId:String(candidate.supplierTaxId||"")});
      }
      if(!manualDocumentNumber.current){
        if(documentNumberNeedsReview)setDocumentNumber("");
        else if(documentMeta?.documentNumber&&(imageHeaders||initial||!documentNumber))setDocumentNumber(documentMeta.documentNumber);
      }
      if(documentMeta?.documentDate&&(initial||!documentDate))setDocumentDate(documentMeta.documentDate);
      if(!manualAmount.current){
        if(totalNeedsReview)setAmount("");
        else if(totalMeta)setAmount(Number(totalMeta.totalGross).toFixed(2).replace(".",","));
      }
      const reviewMessages=[
        recipientVatConflict&&"Το ΑΦΜ που διαβάστηκε συμπίπτει με του παραλήπτη. Έλεγξε το ΑΦΜ του εκδότη στο πρωτότυπο και επίλεξε προμηθευτή.",
        supplierConflict&&"Διαβάστηκαν διαφορετικά στοιχεία προμηθευτή. Έλεγξε το ΑΦΜ του εκδότη στο πρωτότυπο και επίλεξε προμηθευτή.",
        documentNumberNeedsReview&&"Διαβάστηκαν διαφορετικοί αριθμοί. Έλεγξε τον αριθμό τιμολογίου στο πρωτότυπο πριν συνεχίσεις.",
        totalNeedsReview&&"Δεν επιβεβαιώθηκε το τελικό πληρωτέο από τις φωτογραφίες. Έλεγξε το ποσό στο πρωτότυπο πριν συνεχίσεις."
      ].filter(Boolean);
      if(reviewMessages.length){setStatus(reviewMessages.join(" "));return}
      const foundSupplier=Boolean(knownSupplier||(!initial&&supplierId)),baseComplete=Boolean((documentMeta?.documentNumber||documentNumber)&&(documentMeta?.documentDate||documentDate)&&Number(totalMeta?.totalGross||num(amount))>0);
      if(!foundSupplier){setStatus(`${nextPages.length} ${nextPages.length===1?"αρχείο επιλέχθηκε":"αρχεία επιλέχθηκαν"}. Ο προμηθευτής δεν υπάρχει στη βάση. Έλεγξε/συμπλήρωσε Επωνυμία και ΑΦΜ.`)}
      else{setStatus(baseComplete?`${nextPages.length} ${nextPages.length===1?"αρχείο έτοιμο":"αρχεία έτοιμα"} (${Math.round(confidence)}%). Έλεγξε τα 4 στοιχεία και συνέχισε.`:`${nextPages.length} ${nextPages.length===1?"αρχείο έτοιμο":"αρχεία έτοιμα"}. Συμπλήρωσε μόνο όποιο βασικό στοιχείο λείπει.`)}
    }catch(error){setStatus(`Δεν ολοκληρώθηκε η επιλογή/ανάγνωση των αρχείων. ${error?.message||""}`);setMessage?.(`⚠️ ${error?.message||"Δεν διαβάστηκαν τα αρχεία."}`)}finally{setReading(false)}
  };
  const removePage=index=>{if(busy||reading)return;const next=pages.filter((_,i)=>i!==index);setPages(next);if(pages.length>1&&pages.every(page=>page.file?.type?.startsWith("image/"))){
    if(!manualAmount.current)setAmount("");
    if(!manualSupplier.current)setSupplierId("");
    setSupplierCandidate({name:"",taxId:""});
    setSupplierNeedsReview(hasUnresolvedFastRecipientVat(next.map(page=>page.fastHeader),supplierOptions)||hasConflictingFastSuppliers(next.map(page=>page.fastHeader),supplierOptions));
  }const foundCredit=next.some(page=>page.fastDocumentType==="CREDIT_NOTE");setCreditDetected(foundCredit);if(foundCredit)setDocumentType("CREDIT_NOTE");else if(creditDetected)setDocumentType("");if(!next.length){setSupplierNeedsReview(false);setSupplierId("");setAmount("");setDocumentNumber("");setDocumentDate("");setDocumentType("");setMode("");setStatus("Επίλεξε έως 5 αρχεία του ίδιου τιμολογίου (εικόνες ή PDF).")}else setStatus("Η λίστα αρχείων άλλαξε. Έλεγξε τα 4 βασικά στοιχεία με τα εναπομείναντα πρωτότυπα.")};
  const movePage=(index,direction)=>{if(busy||reading)return;const target=index+direction;if(target<0||target>=pages.length)return;const next=[...pages];[next[index],next[target]]=[next[target],next[index]];setPages(next)};
  const saveNewSupplier=async()=>{
    const name=supplierCandidate.name.trim(),taxId=supplierCandidate.taxId.trim();
    if(name.length<2)return setMessage?.("❌ Συμπλήρωσε την επωνυμία του νέου προμηθευτή.");
    setSavingSupplier(true);
    try{
      const created=await api("/api/commerce/suppliers",{method:"POST",body:JSON.stringify({name,taxId:taxId||null})});
      const next={id:created.id,name:created.name||name,taxId};
      manualSupplier.current=true;setCreatedSupplier(next);setSupplierId(created.id);
      setStatus(`✅ Ο νέος προμηθευτής ${next.name} καταχωρίστηκε και επιλέχθηκε. Συνέχισε την ίδια πληρωμή.`);
      onChanged?.();
    }catch(error){setMessage?.(`❌ ${error?.message||"Δεν καταχωρίστηκε ο νέος προμηθευτής."}`)}finally{setSavingSupplier(false)}
  };
  const lookupVat=async()=>{
    const taxId=String(supplierCandidate.taxId||"").replace(/\D/g,"");
    if(taxId.length!==9)return setVatLookup({busy:false,verified:false,message:"Το ΑΦΜ πρέπει να έχει 9 ψηφία."});
    const knownSupplier=knownSupplierFromFastHeaders([{supplierTaxId:taxId}],supplierOptions);
    if(knownSupplier){manualSupplier.current=true;setSupplierId(knownSupplier.id);setVatLookup({busy:false,verified:true,message:`Υπάρχει ήδη: ${knownSupplier.name}`});return}
    setVatLookup({busy:true,verified:false,message:"Έλεγχος επίσημων στοιχείων…"});
    try{
      const data=await api(`/api/commerce/vat-lookup?storeId=${encodeURIComponent(store.id)}&taxId=${encodeURIComponent(taxId)}`);
      if(data.existingSupplier){manualSupplier.current=true;setCreatedSupplier(data.existingSupplier);setSupplierId(data.existingSupplier.id);setVatLookup({busy:false,verified:true,message:`Υπάρχει ήδη: ${data.existingSupplier.name}`});return}
      setSupplierCandidate(current=>({...current,taxId:data.taxId,name:data.name||current.name}));
      setVatLookup({busy:false,verified:true,message:`Πλήρης επωνυμία (${data.source==="AADE_BASIC_REGISTRY"?"από ΑΑΔΕ":"από VIES"}): ${data.name}`});
    }catch(error){setVatLookup({busy:false,verified:false,message:error?.message||"Δεν ολοκληρώθηκε η αναζήτηση ΑΦΜ."})}
  };
  const startCamera=async()=>{try{stopCamera();const next=await cameraSession.open();if(!next)return;setStream(next);setCameraOpen(true);setTimeout(()=>{if(videoRef.current&&cameraSession.current(epoch))videoRef.current.srcObject=next},0);const epoch=cameraSession.checkpoint()}catch(error){setMessage?.(`❌ ${error.message}`)}};
  const capture=async()=>{const epoch=cameraSession.checkpoint();try{const file=await captureCameraFrame(videoRef.current,{name:`parastatiko-${Date.now()}.jpg`,isCurrent:()=>cameraSession.current(epoch)});if(!file)return;stopCamera();selectFiles([file])}catch(error){setMessage?.(`❌ ${error.message}`)}};
  const mobile=useMobileDocumentPhotos({api,storeId:store.id,count:pages.length,onFiles:selectFiles,setMessage});
  const creditOriginal=useMemo(()=>({storeId:store.id,supplierId,documentNumber,documentDate,amount,pages}),[store.id,supplierId,documentNumber,documentDate,amount,pages]);
  const [packagingOffsetInput,setPackagingOffsetInput]=useState("");
  const canApplyPackagingOffset=mode==="PAID"&&documentType==="INVOICE";
  const offsetText=canApplyPackagingOffset?packagingOffsetInput.trim():"";
  const offsetCents=Math.round(num(offsetText)*100);
  const grossCents=Math.round(num(amount)*100);
  const validOffset=!offsetText||(/^\d+(?:[,.]\d{1,2})?$/.test(offsetText)&&offsetCents>0&&offsetCents<grossCents);
  const paymentAmount=offsetCents?(grossCents-offsetCents)/100:num(amount);
  const [deductedCredits,setDeductedCredits]=useState([]),[creditRetry,setCreditRetry]=useState(null);
  const creditAttempts=useRef({});
  const deductCredits=canApplyPackagingOffset&&paymentSource==="CASH_SHIFT"?deductedCredits:[];
  const summary=paymentSummary({grossCents,emptiesCents:offsetText?offsetCents:0,credits:deductCredits});
  const validDeductions=!canApplyPackagingOffset||summary.valid;
  const applyCredits=async paymentId=>{
    const settled=[];
    for(const credit of deductCredits){
      if(!credit.isNew){settled.push(credit);continue}
      const attempt=creditAttempts.current[credit.id]||={};
      if(!attempt.handoff){
        const {page,header}=credit,original=page.originalFile||page.file;
        const saved=await api("/api/commerce/ai-reader/fast-handoff",{method:"POST",body:JSON.stringify({storeId:store.id,supplierId,documentNumber:credit.documentNumber,documentDate:credit.documentDate,totalGross:credit.totalGross,documentType:"CREDIT_NOTE",settlementMode:"CREDIT",paymentTransactionId:null,pages:[{filename:original.name||"pistotiko.jpg",mimeType:original.type||"image/jpeg",dataUrl:page.originalDataUrl||page.dataUrl,documentType:"CREDIT_NOTE",productLines:Array.isArray(header?.productLines)?header.productLines:[]}]})});
        attempt.handoff={id:saved?.purchaseDocumentId||saved?.documentId};
        if(!attempt.handoff.id){attempt.handoff=null;throw new Error("Το πιστωτικό δεν αποθηκεύτηκε.")}
      }
      settled.push({...credit,id:attempt.handoff.id});
    }
    await settlePaymentCredits({api,storeId:store.id,supplierId,paymentId,credits:settled,attempts:creditAttempts.current});
  };
  const creditsFailed=(paymentId,error)=>{
    setCreditRetry({paymentId});setBusy(false);
    const text=`Η πληρωμή του τιμολογίου ${documentNumber.trim()} γράφτηκε, αλλά το πιστωτικό δεν αφαιρέθηκε ακόμη. Πάτησε «ΞΑΝΑ ΤΟ ΠΙΣΤΩΤΙΚΟ». Μην ξανακάνεις πληρωμή. (${error?.message||"Δεν ολοκληρώθηκε."})`;
    setStatus(text);setMessage?.(`⚠️ ${text}`);
  };
  const retryCredits=async()=>{
    if(busy||!creditRetry)return;setBusy(true);
    try{await applyCredits(creditRetry.paymentId);setMessage?.(`✅ Το πιστωτικό αφαιρέθηκε. Έδωσες στον πωλητή ${(summary.netCents/100).toFixed(2).replace(".",",")} €.`);onChanged?.();onCompleted?.()}
    catch(error){creditsFailed(creditRetry.paymentId,error)}
  };
  const ready=!creditRetry&&validDeductions&&!lookingUpCredit&&Boolean((pages.length?pages.every(page=>page.dataUrl):documentType==="INVOICE"&&mode==="PAID")&&supplierId&&documentNumber.trim()&&documentDate&&num(amount)>0&&documentType&&validOffset&&(documentType==="CREDIT_NOTE"?creditSelection?.valid&&creditSelection.original===creditOriginal:mode)&&!busy&&!reading&&!savingSupplier&&!mobile.pending);
  const submit=async()=>{
    if(!ready)return;
    if(documentType==="CREDIT_NOTE"&&creditSubmitting.current)return;
    if(documentType==="CREDIT_NOTE")creditSubmitting.current=true;
    setBusy(true);
    let stage="DUPLICATE CHECK";
    let recordedPaymentId=null;
    try{
      setStatus("Έλεγχος duplicate τιμολογίου…");
      let duplicateCheck=documentType==="CREDIT_NOTE"?null:await api("/api/commerce/ai-reader/fast-duplicate-check",{method:"POST",body:JSON.stringify({storeId:store.id,supplierId,documentNumber:documentNumber.trim(),documentDate,totalGross:num(amount),myDataInboxId:selectedInboxId,dataUrl:fileDataUrl})});
      if(documentType==="CREDIT_NOTE"&&creditSelection.mode==="TURNOVER"){
        stage="ΠΙΣΤΩΤΙΚΟ ΤΖΙΡΟΥ";
        const result=await api(`/api/transactions/stores/${encodeURIComponent(store.id)}/supplier-turnover-credit`,{method:"POST",body:JSON.stringify({
          supplierId,invoiceId:creditSelection.invoiceId,documentNumber:documentNumber.trim(),documentDate,
          grossCents,netCents:creditSelection.netCents,
          pages:pages.map(page=>({filename:(page.originalFile||page.file).name,dataUrl:page.originalDataUrl||page.dataUrl}))
        })});
        setMessage?.(`Πιστωτικό ${documentNumber.trim()} · Συμψηφίστηκαν ${result.appliedAmount.toFixed(2)} €. Υπόλοιπο πίστωσης ${result.remainingCredit.toFixed(2)} €.`);
        onChanged?.();onCompleted?.();return;
      }
      const directCredit=documentType==="CREDIT_NOTE"&&creditSelection?.mode!=="BALANCE";
      let attempt=null;
      if(directCredit){
        const identity=JSON.stringify([store.id,supplierId,documentNumber.trim(),documentDate,num(amount),pages.map(p=>p.originalDataUrl||p.dataUrl),creditSelection.mode,creditSelection.payment?.id,creditSelection.reason]);
        if(creditAttempt.current?.identity!==identity)creditAttempt.current={identity};
        attempt=creditAttempt.current;
      }
      let submittedDocumentDate=documentDate;
      if(duplicateCheck?.myDataHeaderReviewRequired){
        const proposal=duplicateCheck;
        const confirmed=window.confirm(`Βρέθηκε ΑΠΛΗΡΩΤΟ παραστατικό myDATA. Η λήψη του δεν αποτελεί πληρωμή.\n\nΑριθμός από φωτογραφία: ${documentNumber.trim()}\nΑριθμός myDATA: ${proposal.canonicalDocumentNumber}\nΗμερομηνία POS: ${documentDate.split("-").reverse().join("/")}\nΗμερομηνία myDATA: ${proposal.canonicalDocumentDate.split("-").reverse().join("/")}\nΠοσό myDATA: ${num(proposal.myDataTotalGross).toFixed(2)} €\nΠοσό POS: ${num(amount).toFixed(2)} €\nMARK: ${proposal.myDataMark}\n\nΕπιβεβαιώνεις από το πρωτότυπο ότι είναι το ίδιο τιμολόγιο και ότι ο αριθμός και η ημερομηνία myDATA είναι σωστά; Θα συνεχίσει η επιλεγμένη πληρωμή ή πίστωση σε ${proposal.myDataUnlinked?"ένα κοινό πρόχειρο POS/myDATA":"το ΙΔΙΟ υπάρχον πρόχειρο"}. Δεν δημιουργείται δεύτερο.`);
        if(!confirmed){setStatus("Η πληρωμή δεν ξεκίνησε. Έλεγξε τον αριθμό στο πρωτότυπο ή επίλεξε το σωστό παραστατικό με ΑΦΜ.");return;}
        submittedDocumentDate=proposal.canonicalDocumentDate;
        duplicateCheck=await api("/api/commerce/ai-reader/fast-duplicate-check",{method:"POST",body:JSON.stringify({storeId:store.id,supplierId,documentNumber:proposal.canonicalDocumentNumber,documentDate:submittedDocumentDate,totalGross:num(amount),dataUrl:fileDataUrl})});
        if(duplicateCheck?.myDataHeaderReviewRequired||!(duplicateCheck?.myDataMatched||duplicateCheck?.myDataHeaderMatched)||duplicateCheck?.myDataHeaderMatched&&duplicateCheck.myDataMark!==proposal.myDataMark)throw new Error("Η αντιστοίχιση άλλαξε. Δεν ξεκίνησε νέα πληρωμή· έλεγξε ξανά το πρωτότυπο.");
      }
      const hasSourceUpload = pages.length > 0 && !selectedInboxId;
      const useExistingMyData = mode === "PAID" && Boolean(duplicateCheck?.myDataMatched && duplicateCheck.hasProductLines) && !hasSourceUpload;
      if ((!pages.length && !useExistingMyData) || (mode === "PAID" && selectedInboxId && (duplicateCheck?.myDataMatched || duplicateCheck?.myDataHeaderMatched) && !useExistingMyData)) {
        setStatus("Ανέβασε φωτογραφία ή PDF του τιμολογίου για να συνεχίσεις.");
        return;
      }
      if (useExistingMyData) {
        if (!duplicateCheck.paymentReused && !window.confirm(`Χρήση του τιμολογίου myDATA ${duplicateCheck.canonicalDocumentNumber} ως παραστατικό για την πληρωμή ${paymentAmount.toFixed(2)} €;`)) return;
      }
      const recordedOffset=Number(duplicateCheck?.recordedPackagingOffset||0);
      const recordedAmount=duplicateCheck?.recordedPaymentAmount??num(amount);
      const recordedOffsetText=recordedOffset>0?` και συμψηφισμός τελάρων ${recordedOffset.toFixed(2)} €`:"";
      if(duplicateCheck?.paymentReused&&!window.confirm(`Το τιμολόγιο ${documentNumber.trim()} έχει ήδη πληρωθεί (${recordedAmount.toFixed(2)} €${recordedOffsetText}). Δεν θα καταχωριστεί ξανά πληρωμή ή πίστωση.\n\nΝα συνεχίσουμε με σύνδεση της υπάρχουσας πληρωμής;`)){
        setStatus("Η επανεισαγωγή ακυρώθηκε. Η υπάρχουσα πληρωμή διατηρείται.");setBusy(false);return;
      }
      const key=paymentKey(),totalGross=num(amount),submittedDocumentNumber=duplicateCheck?.canonicalDocumentNumber||documentNumber.trim();
      let paymentTransactionId=duplicateCheck?.paymentTransactionId||null;
      const effectiveMode=documentType==="CREDIT_NOTE"?"CREDIT":paymentTransactionId?"PAID":mode;
      if(effectiveMode==="PAID"){
        if(!paymentTransactionId){
          stage="ΠΛΗΡΩΜΗ ΒΑΡΔΙΑΣ";
          setStatus("Καταχώριση πληρωμής στη βάρδια…");
          const payment=await api(`/api/transactions/stores/${encodeURIComponent(store.id)}`,{method:"POST",body:JSON.stringify({type:"SUPPLIER_PAYMENT",amount:paymentAmount,returnablePackagingOffset:offsetCents?offsetCents/100:undefined,supplierId,supplierName:supplier?.name||null,invoiceDocumentNumber:submittedDocumentNumber,description:`Τιμολόγιο ${documentNumber.trim()} — Γρήγορη καταχώριση POS`,evidenceMode:useExistingMyData?"DOCUMENT":"NO_DOCUMENT",purchaseDocumentId:useExistingMyData?duplicateCheck.purchaseDocumentId:undefined,existingMyDataDate:useExistingMyData?submittedDocumentDate:undefined,paymentSource,paymentMethod,idempotencyKey:key,attachment:!useExistingMyData&&file?{dataUrl:fileDataUrl,filename:file.name||"timologio.jpg"}:null})});
          paymentTransactionId=payment?.id||null;if(!paymentTransactionId)throw new Error("Η πληρωμή γράφτηκε χωρίς αναγνωριστικό συναλλαγής.");
          if(paymentSource==="CASH_SHIFT")try{window.dispatchEvent(new CustomEvent("myworkstation:cash-drawer-request",{detail:{reason:"SUPPLIER_PAYMENT",amount:summary.netCents/100,storeId:store.id,transactionId:paymentTransactionId}}))}catch{}
        }
      }
      recordedPaymentId=effectiveMode==="PAID"?paymentTransactionId:null;
      stage="ΑΣΦΑΛΗΣ ΠΑΡΑΛΑΒΗ SERVER";
      setStatus("Ασφαλής αποθήκευση τιμολογίου στον server…");
      const handoff=attempt?.handoff||await api("/api/commerce/ai-reader/fast-handoff",{method:"POST",body:JSON.stringify({storeId:store.id,supplierId,documentNumber:submittedDocumentNumber,documentDate:submittedDocumentDate,totalGross,documentType,myDataInboxId:useExistingMyData?undefined:selectedInboxId,existingMyDataDocumentId:useExistingMyData?duplicateCheck.purchaseDocumentId:undefined,settlementMode:effectiveMode,paymentTransactionId:effectiveMode==="PAID"?paymentTransactionId:null,pages:useExistingMyData?[]:pages.map(page=>({filename:(page.originalFile||page.file).name||"timologio.jpg",mimeType:(page.originalFile||page.file).type||"image/jpeg",dataUrl:page.originalDataUrl||page.dataUrl,documentType:page.fastDocumentType,productLines:Array.isArray(page.fastProductLines)?page.fastProductLines:[]}))})});
      if(directCredit){
        attempt.handoff=handoff;
        stage="ΑΡΝΗΤΙΚΗ ΠΛΗΡΩΜΗ ΠΙΣΤΩΤΙΚΟΥ";
        setStatus("Το ίδιο πρόχειρο αποθηκεύτηκε. Καταχώριση αρνητικής πληρωμής…");
        const result=await settleUploadedCredit({api,storeId:store.id,supplierId,documentNumber:submittedDocumentNumber,documentDate:submittedDocumentDate,totalGross,documentId:handoff.purchaseDocumentId||handoff.documentId,selection:creditSelection,attempt});
        if(!creditActive.current)return;
        if(creditSelection.mode==="CASH_RETURN"&&!result.duplicate)try{window.dispatchEvent(new CustomEvent("myworkstation:cash-drawer-request",{detail:{reason:"SUPPLIER_CREDIT_RETURN",amount:result.creditAmount,storeId:store.id,transactionId:result.transactionId}}))}catch{}
        setMessage?.(`✅ Πιστωτικό ${documentNumber.trim()}: αρνητική πληρωμή ${result.negativePaymentAmount.toFixed(2)} € καταχωρίστηκε μία φορά.${result.netCashAmount!==null?` Καθαρά προς προμηθευτή: ${result.netCashAmount.toFixed(2)} €.`:""} Το ίδιο πρόχειρο διαβάζεται στο BackOffice. Η αποθήκη δεν άλλαξε.`);
        onChanged?.();onCompleted?.();return;
      }
      if(effectiveMode==="PAID"&&deductCredits.length){
        stage="ΑΦΑΙΡΕΣΗ ΠΙΣΤΩΤΙΚΟΥ";
        setStatus("Αφαιρώ το πιστωτικό από την πληρωμή…");
        try{await applyCredits(paymentTransactionId)}catch(error){onChanged?.();creditsFailed(paymentTransactionId,error);return}
        onChanged?.();
      }
      try{window.dispatchEvent(new CustomEvent("mws:invoice-handoff",{detail:{jobId:handoff?.jobId||null,documentNumber:documentNumber.trim()}}))}catch{}
      if(handoff?.receiptLinked&&!handoff?.backgroundQueued){setStatus("Συνδέθηκε με την υπάρχουσα αγορά myDATA.");setMessage?.(`✅ Το κανονικό τιμολόγιο ${documentNumber.trim()} συνδέθηκε με την υπάρχουσα αγορά. ${effectiveMode==="PAID"?"Η πληρωμή POS καταγράφηκε μία φορά.":"Η επιλογή πίστωσης αποθηκεύτηκε."} Οι γραμμές και η αποθήκη δεν άλλαξαν.`);onChanged?.();onCompleted?.();return;}
      setStatus(documentType==="CREDIT_NOTE"?"Το πιστωτικό αποθηκεύτηκε ως πρόχειρο. Οι γραμμές ελέγχονται στο BackOffice πριν από κίνηση αποθήκης και συμψηφισμό.":handoff?.myDataMatched?"Το τιμολόγιο συνδέθηκε με υπάρχον παραστατικό myDATA. Η πλήρης ανάγνωση συνεχίζεται στο BackOffice…":"Το τιμολόγιο αποθηκεύτηκε ως πρόχειρο. Η πλήρης ανάγνωση συνεχίζεται στο BackOffice…");
      const accepted=documentType==="CREDIT_NOTE"?`⏳ Το πιστωτικό ${documentNumber.trim()} παραλήφθηκε για έλεγχο στο BackOffice. Δεν έγινε πληρωμή ή αλλαγή αποθήκης.`:duplicateCheck?.paymentReused?`⏳ Η υπάρχουσα πληρωμή διατηρήθηκε. Το τιμολόγιο ${documentNumber.trim()} επανελέγχεται χωρίς νέα χρέωση· αναμονή τελικού αποτελέσματος.`:effectiveMode==="PAID"?`⏳ Η πληρωμή ${paymentAmount.toFixed(2)} € με ${paymentMethodLabel} καταχωρίστηκε. Η OCR ανάγνωση συνεχίζεται· δεν έχει δηλωθεί ακόμη επιτυχία.`:`⏳ Το τιμολόγιο ${documentNumber.trim()} παραλήφθηκε μία φορά. Η OCR ανάγνωση συνεχίζεται· δεν έχει δηλωθεί ακόμη επιτυχία.`;
      setMessage?.(accepted);onChanged?.();
      monitorBackgroundV244({api,jobId:handoff.jobId,documentNumber:documentNumber.trim(),setMessage,onChanged});
      onCompleted?.();
    }catch(error){
      const detail=error?.message||"Η καταχώριση απέτυχε.";
      if(recordedPaymentId&&stage==="ΑΣΦΑΛΗΣ ΠΑΡΑΛΑΒΗ SERVER"){
        setMessage?.(`Η πληρωμή του τιμολογίου ${documentNumber.trim()} έχει καταχωριστεί. Δεν επιβεβαιώθηκε συνδεδεμένο πρόχειρο. Μην καταχωρίσεις νέα πληρωμή.`);
        onChanged?.();
        onCompleted?.();
        return;
      }
      setStatus(`❌ ΑΠΟΤΥΧΙΑ ΣΤΟ: ${stage}. ${detail}`);
      setMessage?.(`❌ ΑΠΟΤΥΧΙΑ ΣΤΟ ${stage}: ${detail}`);
      setBusy(false);
    }finally{if(documentType==="CREDIT_NOTE")creditSubmitting.current=false}
  };
  return <div className="pos-payment-form-v3-root pos-new-invoice-form">
    <div className="pos-invoice-document-area">
    <InvoiceVatInbox key={store.id} api={api} store={store} suppliers={supplierOptions} disabled={busy||reading||savingSupplier||mobile.pending} onSupplier={next=>{manualSupplier.current=true;setCreatedSupplier(next);setSupplierId(next.id);setSupplierCandidate({name:next.name,taxId:next.taxId||""})}} onRead={readInvoiceQr}/>
    <div style={{padding:"10px 12px",borderRadius:10,background:"#e9f8f1",fontWeight:900,color:"#0b6249",marginBottom:10}}>Γρήγορη καταχώριση — AI μόνο για τα 4 βασικά στοιχεία. Η πλήρης V2.4.4 ανάγνωση προϊόντων συνεχίζεται μετά στην Κεντρική Διαχείριση.</div>
    <div style={{padding:"9px 11px",borderRadius:9,background:"#fff",fontWeight:800,marginBottom:10}}>{status}</div>
    <DocumentScanButton scopeKey={store.id} onFiles={selectFiles} disabled={busy||reading||mobile.pending||pages.length>=5} maxPages={5-pages.length}/><div className="pos-photo-actions"><button type="button" disabled={busy||reading||mobile.pending||pages.length>0} onClick={()=>{stopCamera();setInvoiceQrOpen(false);setInvoiceScannerOpen(true)}}>Σάρωση QR με scanner</button><button type="button" onClick={startCamera} disabled={busy||reading||mobile.pending||pages.length>=5}><Camera/> Λήψη σελίδας από κάμερα</button><label><FileUp/> Επιλογή έως 5 αρχείων (εικόνες / PDF)<input type="file" multiple accept="image/*,application/pdf" disabled={busy||reading||mobile.pending||pages.length>=5} onChange={e=>{const selected=Array.from(e.target.files||[]);e.target.value="";selectFiles(selected)}}/></label><button type="button" onClick={mobile.createQr} disabled={busy||reading||mobile.pending||pages.length>=5}>QR από κινητό</button><b>{pages.length?`${pages.length}/5 ${pages.length===1?"αρχείο":"αρχεία"}`:"Δεν επιλέχθηκε τιμολόγιο"}</b></div>{pages.length>0&&<div style={{display:"grid",gap:6,margin:"8px 0 10px"}}>{pages.map((page,index)=><div key={`${page.file.name}-${page.file.lastModified}-${index}`} style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:6,padding:"7px 9px",border:"1px solid #b7d8cc",borderRadius:8,background:"#f5fbf8"}}><b style={{minWidth:72}}>Αρχείο {index+1}</b><span style={{flex:1,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{page.file.name}</span><button type="button" title="Μετακίνηση πάνω" disabled={busy||reading||mobile.pending||index===0} onClick={()=>movePage(index,-1)}>↑</button><button type="button" title="Μετακίνηση κάτω" disabled={busy||reading||mobile.pending||index===pages.length-1} onClick={()=>movePage(index,1)}>↓</button><button type="button" title="Αφαίρεση αρχείου" disabled={busy||reading||mobile.pending} onClick={()=>removePage(index)}>×</button><DocumentPagePreview page={page} index={index} scopeKey={store.id}/></div>)}</div>}<InvoiceFilePageSummary pages={pages} scopeKey={store.id}/><MobileDocumentPhotosQr mobile={mobile}/>
    {cameraOpen&&<div className="pos-camera-live"><video ref={videoRef} autoPlay playsInline/><canvas ref={canvasRef} hidden/><DocumentCameraFocus track={stream?.getVideoTracks?.()[0]} videoRef={videoRef}/><div><button type="button" onClick={capture}><Camera/> Φωτογράφιση</button><button type="button" disabled={pages.length>0} onClick={openInvoiceQr}>Σάρωση QR τιμολογίου</button><button type="button" onClick={stopCamera}>Κλείσιμο</button></div></div>}
    {invoiceScannerOpen&&<InvoiceQrScanner key={store.id} api={api} store={store} onRead={readInvoiceQr} onClose={()=>setInvoiceScannerOpen(false)}/>}
    {invoiceQrOpen&&<InvoiceQrCamera key={store.id} api={api} store={store} onRead={readInvoiceQr} onClose={()=>setInvoiceQrOpen(false)}/>}
    </div>
    <div className="pos-invoice-fields-area">
    <label>Προμηθευτής<select value={supplierId} disabled={busy||savingSupplier} onChange={e=>{manualSupplier.current=true;setSupplierId(e.target.value)}}><option value="">Επίλεξε προμηθευτή</option>{supplierOptions.map(s=><option key={s.id} value={s.id}>{s.name}{s.taxId?` · ${s.taxId}`:""}</option>)}</select></label>
    {!supplierId&&fileDataUrl&&!supplierNeedsReview&&<div className="pos-invoice-new-supplier" style={{padding:"10px 12px",border:"1px solid #c9a227",borderRadius:10,background:"#fff8dc",margin:"8px 0"}}>
      <div style={{fontWeight:900,marginBottom:6}}>Νέος προμηθευτής</div>
      <div style={{display:"grid",gridTemplateColumns:"2fr 1fr",gap:8}}>
        <label>Επωνυμία<input value={supplierCandidate.name} disabled={savingSupplier||busy} onChange={e=>setSupplierCandidate(c=>({...c,name:e.target.value}))} placeholder="Επωνυμία προμηθευτή"/></label>
        <label>ΑΦΜ<input value={supplierCandidate.taxId} disabled={savingSupplier||busy} onChange={e=>setSupplierCandidate(c=>({...c,taxId:e.target.value}))} placeholder="ΑΦΜ"/></label>
      </div>
      <button type="button" onClick={lookupVat} disabled={savingSupplier||busy||reading||vatLookup.busy||String(supplierCandidate.taxId||"").replace(/\D/g,"").length!==9} style={{marginTop:8,fontWeight:900}}>{vatLookup.busy?"ΕΛΕΓΧΟΣ ΑΦΜ…":"ΕΛΕΓΧΟΣ ΕΠΙΣΗΜΗΣ ΕΠΩΝΥΜΙΑΣ ΑΠΟ ΑΦΜ"}</button>
      {vatLookup.message&&<div style={{marginTop:7,padding:8,borderRadius:7,background:vatLookup.verified?"#dcfce7":"#fee2e2",fontWeight:900}}>{vatLookup.message}</div>}
      <button type="button" onClick={saveNewSupplier} disabled={savingSupplier||busy||reading||supplierCandidate.name.trim().length<2} style={{marginTop:8,fontWeight:900}}>{savingSupplier?"Καταχώριση…":"ΚΑΤΑΧΩΡΙΣΗ ΝΕΟΥ ΠΡΟΜΗΘΕΥΤΗ"}</button>
    </div>}
    <div className="pos-invoice-reference-fields"><label>Συνολικό ποσό<input inputMode="decimal" value={amount} disabled={busy} onChange={e=>{manualAmount.current=true;setAmount(e.target.value)}} placeholder="0,00"/></label><label>Αριθμός τιμολογίου<input value={documentNumber} disabled={busy} onChange={e=>{manualDocumentNumber.current=true;setDocumentNumber(e.target.value)}}/></label><label>Ημερομηνία<input type="date" value={documentDate} disabled={busy} onChange={e=>setDocumentDate(e.target.value)}/></label></div>
    <label className="pos-invoice-document-type">Τύπος παραστατικού<select value={documentType} disabled={busy||lookingUpCredit||creditDetected} onChange={e=>setDocumentType(e.target.value)}><option value="">Έλεγξε το έντυπο και επίλεξε</option><option value="INVOICE">Τιμολόγιο αγοράς</option><option value="CREDIT_NOTE">Πιστωτικό / επιστροφή</option></select></label>
    {documentType==="CREDIT_NOTE"&&pages.length>0&&<div className="pos-vat-inbox">
      <label>MARK πιστωτικού<input inputMode="numeric" maxLength={20} value={creditMark} disabled={busy||reading||lookingUpCredit} onChange={e=>setCreditMark(e.target.value)}/></label>
      <button type="button" disabled={busy||reading||lookingUpCredit||mobile.pending||!supplier||!/^\d{1,20}$/.test(creditMark.trim())} onClick={lookupCredit}>{lookingUpCredit?"Αναζήτηση…":"Εύρεση πιστωτικού στο myDATA"}</button>
    </div>}
    {documentType==="CREDIT_NOTE"&&<StoreCreditPaymentOptions key={`${store.id}:${supplierId}`} api={api} storeId={store.id} supplierId={supplierId} amount={num(amount)} original={creditOriginal} busy={busy||reading||savingSupplier} onChange={setCreditSelection}/>}
    {documentType!=="CREDIT_NOTE"&&<div className="pos-payment-types"><button type="button" aria-pressed={mode==="PAID"} className={mode==="PAID"?"active":""} disabled={busy||reading||savingSupplier} onClick={()=>setMode("PAID")}>ΠΛΗΡΩΜΕΝΟ</button><button type="button" aria-pressed={mode==="CREDIT"} className={mode==="CREDIT"?"active":""} disabled={busy||reading||savingSupplier} onClick={()=>setMode("CREDIT")}>ΜΕ ΠΙΣΤΩΣΗ</button></div>}
    {mode==="PAID"&&documentType!=="CREDIT_NOTE"&&<div className="pos-expense-payment-sources"><b>Τρόπος πληρωμής προμηθευτή</b><div>{[["CASH_SHIFT","Μετρητά από ενεργή βάρδια"],["CORPORATE_CARD","Εταιρική κάρτα"],["BANK_TRANSFER","Τραπεζική μεταφορά"],["EMPLOYEE_REIMBURSEMENT","Πληρωμή υπαλλήλου προς επιστροφή"]].map(([value,label])=><button key={value} type="button" className={paymentMethod===value?"active":""} disabled={busy||reading||savingSupplier} onClick={()=>setPaymentMethod(value)}>{label}</button>)}</div><small>{paymentSource==="CASH_SHIFT"?"Το ποσό αφαιρείται από το ταμείο της ενεργής βάρδιας.":"Η πληρωμή καταχωρίζεται εξωτερικά και δεν αφαιρείται από τη βάρδια."}</small></div>}
    {canApplyPackagingOffset&&grossCents>0&&<StorePaymentDeductions key={`${store.id}:${supplierId}`} api={api} storeId={store.id} supplierId={supplierId} invoiceDate={documentDate} grossCents={grossCents} emptiesInput={packagingOffsetInput} onEmptiesInput={setPackagingOffsetInput} emptiesError={validOffset?"":"Βάλε ποσό μικρότερο από το τιμολόγιο, με έως δύο δεκαδικά."} cash={paymentSource==="CASH_SHIFT"} summary={summary} credits={deductedCredits} onCredits={setDeductedCredits} busy={busy||reading||Boolean(creditRetry)}/>}
    {creditRetry&&<button type="button" className="pos-primary-action" disabled={busy} onClick={retryCredits}>{busy?"Αφαιρώ το πιστωτικό…":"ΞΑΝΑ ΤΟ ΠΙΣΤΩΤΙΚΟ"}</button>}
    <button className="pos-primary-action" disabled={!ready} onClick={submit}><Wallet/> {reading?"FAST AI ανάγνωση…":savingSupplier?"Καταχώριση προμηθευτή…":busy?"Καταχώριση…":documentType==="CREDIT_NOTE"?(creditSelection?.mode==="TURNOVER"?"ΚΑΤΑΧΩΡΙΣΗ ΠΙΣΤΩΤΙΚΟΥ ΤΖΙΡΟΥ":creditSelection?.mode==="BALANCE"?"ΠΙΣΤΩΤΙΚΟ ΧΩΡΙΣ ΚΙΝΗΣΗ ΤΑΜΕΙΟΥ":"ΚΑΤΑΧΩΡΙΣΗ ΑΡΝΗΤΙΚΗΣ ΠΛΗΡΩΜΗΣ"):mode==="PAID"?"ΠΛΗΡΩΜΗ & ΕΠΙΣΤΡΟΦΗ ΣΤΟ POS":"ΚΑΤΑΧΩΡΙΣΗ ΜΕ ΠΙΣΤΩΣΗ"}</button>
    </div>
  </div>;
}


