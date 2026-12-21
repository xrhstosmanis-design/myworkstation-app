import {marginWarningText,confirmPackOverride} from "../../lib/invoice-margin-warnings.js";
import { recognizeLocalInvoice } from "../../lib/local-invoice-ocr.mjs";
import DocumentScanButton from "../store/DocumentScanButton.jsx";
import {prepareDocumentFile} from "../../lib/document-image-quality.js";
import {greeceDateInput} from "../../../../shared/greece-time.mjs";
import React,{useEffect,useRef,useState} from "react";
import {CheckCircle2,FileSearch,PackagePlus,Plus,RefreshCw,Trash2,Upload} from "lucide-react";
import "./ai-reader.css";
import "./ai-reader-new-product.css";

const readFile=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error("Δεν ήταν δυνατή η ανάγνωση του αρχείου."));reader.readAsDataURL(file)});
const normalize=value=>String(value||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleUpperCase("el-GR").replace(/[^A-ZΑ-Ω0-9]+/g," ").trim();
const tokens=value=>new Set(normalize(value).split(/\s+/).filter(word=>word.length>2));
const score=(text,name)=>{const a=tokens(text),b=tokens(name);if(!a.size||!b.size)return 0;let common=0;b.forEach(word=>{if(a.has(word))common++});return common/b.size};
const bestMatch=(text,rows)=>rows.reduce((best,row)=>{const value=score(text,`${row.name} ${row.sku||""} ${(row.barcodes||[]).join(" ")}`);return value>best.value?{id:row.id,value}:best},{id:"",value:0});
const blankLine=()=>({included:true,text:"",confidence:0,productId:"",supplierItemCode:"",supplierBarcode:"",quantity:1,unit:"PIECE",unitsPerPackage:1,unitCost:0,vatRate:24});

// The job list already contains the persisted OCR result. Expose only its
// extraction provenance to the owner, without fetching or rerunning the job.
function jobDiagnostics(job){
  const result=job.result||{},rows=Array.isArray(result.productLines)?result.productLines:[];
  const fields=["tableRecheckCalled","tableRecheckRecovered","tableRecheckError","azurePageRecoveryCalled","azurePageRecoveryRecovered","duplicateTableReplayCollapsed","duplicateTableReplayRemoved","unverifiedTrailingReplayDiscarded","unverifiedTrailingReplayRemoved","productLinesGrossBeforeRecovery","productLinesGrossAfterRecovery","invoiceTotalForCompleteness","productLinesTotalDifference","productLinesComplete","discountMathVerification"];
  const evidence=result.posReadingEvidence||{},compact=entry=>entry?{stage:entry.stage,lineCount:entry.lineCount,truncated:entry.truncated,lines:(entry.lines||[]).map(line=>({code:line.code,quantity:line.quantity,unitCost:line.unitCost,discount1:line.discount1,netAmount:line.netAmount,vatRate:line.vatRate,grossAmount:line.grossAmount,sourceColumnsVerified:line.sourceColumnsVerified,quantitySource:line.quantitySource}))}:null;
  return {jobId:job.id,stage:job.stage,status:job.status,filename:job.filename,documentNumber:result.posHandoff?.documentNumber,background:result.posBackground,productLineCount:rows.length,firstPassEvidence:{original:compact(evidence.original),provider:compact(evidence.provider),reread:compact(evidence.reread)},provenance:Object.fromEntries(fields.filter(key=>result[key]!==undefined).map(key=>[key,result[key]])),rows:rows.map((row,index)=>({index:index+1,code:row.code,description:row.description,quantity:row.quantity,netAmount:row.netAmount,grossAmount:row.grossAmount,vatRate:row.vatRate,sourcePage:row.sourcePage,sourceTable:row.sourceTable,sourceRow:row.sourceRow,sourceFileIndex:row.sourceFileIndex,sourceColumnsVerified:row.sourceColumnsVerified,quantitySource:row.quantitySource,discountSource:row.discountSource}))};
}

function collectLines(data){
  const found=[];const visit=node=>{if(!node)return;if(Array.isArray(node)){node.forEach(visit);return}if(node.text&&node.words&&node.text.trim())found.push({text:node.text.trim(),confidence:Math.max(0,Math.min(100,Math.round(Number(node.confidence)||0)))});for(const key of ["blocks","paragraphs","lines"])visit(node[key])};visit(data.blocks);
  if(found.length)return found;return String(data.text||"").split(/\r?\n/).map(text=>text.trim()).filter(Boolean).map(text=>({text,confidence:Math.round(Number(data.confidence)||0)}));
}

export default function AiReaderPanel({api:sendRequest,storeId,status={},onStatus,focusJobId="",companyId,readOnly=false}){
  const api=(path,options={})=>{
    if(readOnly&&String(options.method||'GET').toUpperCase()!=='GET')return Promise.reject(Error('Η πρόσβαση επιτρέπει μόνο προβολή.'));
    return sendRequest(path,options);
  };
  const [file,setFile]=useState(null),[storedJobs,setJobs]=useState([]),[products,setProducts]=useState([]),[suppliers,setSuppliers]=useState([]),[working,setWorking]=useState(false),[progress,setProgress]=useState(0),[error,setError]=useState(""),[message,setMessage]=useState(""),[selected,setSelected]=useState(null),[supplierId,setSupplierId]=useState(""),[documentNumber,setDocumentNumber]=useState(""),[documentDate,setDocumentDate]=useState(greeceDateInput(new Date())),[draftLines,setDraftLines]=useState([]);
  const sequence=useRef(0),currentScope=useRef(''),scope=JSON.stringify([companyId,storeId,readOnly]);currentScope.current=scope;
  const [loadedScope,setLoadedScope]=useState('');
  const jobs=!readOnly||loadedScope===scope?storedJobs:[];
  const load=async()=>{
    const current=++sequence.current,own=scope;setJobs([]);setLoadedScope('');setSelected(null);setError('');setWorking(true);
    if(!storeId){setWorking(false);return}
    try{
      if(readOnly){
        const result=await api(`/api/commerce/ai-reader/jobs?storeId=${encodeURIComponent(storeId)}`);
        if(current!==sequence.current||own!==currentScope.current)return;
        if(result?.companyId!==companyId||result.storeId!==storeId||!Array.isArray(result.items)||result.items.some(job=>job.companyId!==companyId||job.storeId!==storeId))throw Error('Δεν επιβεβαιώθηκε το κατάστημα των αναγνώσεων τιμολογίων.');
        setJobs(result.items);setProducts([]);setSuppliers([]);
      }else{
        const [jobRows,productRows,supplierRows]=await Promise.all([api(`/api/commerce/ai-reader/jobs?storeId=${encodeURIComponent(storeId)}`),api('/api/commerce/products'),api('/api/commerce/suppliers')]);
        if(current!==sequence.current||own!==currentScope.current)return;
        setJobs(jobRows);setProducts(productRows);setSuppliers(supplierRows);
      }
      setLoadedScope(own);
    }catch(e){if(current===sequence.current&&own===currentScope.current)setError(e.message)}
    finally{if(current===sequence.current&&own===currentScope.current)setWorking(false)}
  };
  useEffect(()=>{setSelected(null);load();return()=>{sequence.current++}},[storeId,companyId,readOnly,sendRequest]);
  const run = async () => {
    if (readOnly||!file || !storeId) return;
    setWorking(true);
    setError("");
    setMessage("");
    setProgress(1);
    try {
      const source = file.type === "application/pdf"
        ? file
        : (await prepareDocumentFile(file, { strict: true, maxSide: 3000, enhance: true })).file;
      const { confidence, ...result } = await recognizeLocalInvoice(source, collectLines, {
        pdfImageType: "image/png",
        onProgress: (progress) => setProgress(Math.max(1, Math.min(99, Math.round(progress * 100)))),
      });
      await api("/api/commerce/ai-reader/jobs", {
        method: "POST",
        body: JSON.stringify({
          storeId,
          filename: file.name,
          mimeType: file.type,
          dataUrl: await readFile(file),
          localConfidence: confidence,
          result,
        }),
      });
      setFile(null);
      setProgress(100);
      setMessage("Η πρόχειρη ανάγνωση αποθηκεύτηκε χωρίς χρήση AI.");
      await Promise.all([load(), onStatus?.()]);
    } catch (error) {
      setError(error.message || "Η τοπική αναγνώριση απέτυχε.");
    } finally {
      setWorking(false);
    }
  };
  const choose=job=>{if(readOnly)return;setSelected(job);const result=job.result||{},supplierText=[result.supplier?.name,result.supplier?.taxId,result.rawText].filter(Boolean).join(" "),supplier=bestMatch(supplierText,suppliers);setSupplierId(supplier.value>=.5?supplier.id:"");setDocumentNumber(String(result.documentNumber||""));if(/^\d{4}-\d{2}-\d{2}/.test(String(result.documentDate||"")))setDocumentDate(String(result.documentDate).slice(0,10));const structured=Array.isArray(result.productLines)?result.productLines:[];setDraftLines(structured.length?structured.map(line=>{const text=String(line.description||line.rawText||"").trim(),product=bestMatch(`${line.code||""} ${line.barcode||""} ${text}`,products);return {...blankLine(),included:true,text,confidence:Number(line.confidence||result.aiConfidence||0),productId:product.value>=.5?product.id:"",supplierItemCode:String(line.supplierItemCode||line.code||"").trim(),supplierBarcode:String(line.supplierBarcode||line.barcode||"").trim(),quantity:Number(line.quantity||0)||1,unit:String(line.unit||"").toLocaleUpperCase("el-GR").includes("PACK")?"PACKAGE":"PIECE",unitsPerPackage:Number(line.unitsPerPackage||1)||1,unitCost:Number(line.unitCost||0),vatRate:Number(line.vatRate||0)}}):(result.lines||[]).map(line=>{const product=bestMatch(line.text,products);return {...blankLine(),included:false,text:line.text,confidence:line.confidence,productId:product.value>=.5?product.id:""}}));setError("");setMessage("")};
  useEffect(()=>{if(readOnly||!focusJobId||selected?.id===focusJobId||!jobs.length||!products.length||!suppliers.length)return;const job=jobs.find(row=>row.id===focusJobId);if(job)choose(job)},[focusJobId,jobs,products,suppliers,selected?.id]);
  const changeLine=(index,field,value)=>setDraftLines(rows=>rows.map((row,i)=>i===index?{...row,[field]:value}:row));
  const removeLine=index=>setDraftLines(rows=>rows.filter((_,i)=>i!==index));
  const createProduct=async index=>{if(readOnly)return;const line=draftLines[index];if(!supplierId)return setError("Επίλεξε πρώτα τον προμηθευτή.");if(!String(line?.text||"").trim())return setError("Συμπλήρωσε περιγραφή προϊόντος πριν τη δημιουργία.");setWorking(true);setError("");try{const result=await api(`/api/commerce/ai-reader/jobs/${selected.id}/create-product`,{method:"POST",body:JSON.stringify({supplierId,description:line.text,supplierItemCode:line.supplierItemCode||null,supplierBarcode:line.supplierBarcode||null,unit:line.unit,unitCost:Number(line.unitCost||0),vatRate:Number(line.vatRate||0)})});const product={id:result.product.id,name:result.product.name,sku:result.product.sku||"",barcodes:result.product.barcode?[result.product.barcode]:[]};setProducts(rows=>rows.some(row=>row.id===product.id)?rows:[...rows,product]);changeLine(index,"productId",product.id);setMessage(`Δημιουργήθηκε το νέο προϊόν «${product.name}». Η ποσότητα παραμένει σε πρόχειρο μέχρι την έγκριση.`)}catch(e){setError(e.message)}finally{setWorking(false)}};
  const confirm=async()=>{if(readOnly)return;const included=draftLines.filter(line=>line.included);if(!supplierId)return setError("Επίλεξε προμηθευτή.");if(!included.length)return setError("Επίλεξε τουλάχιστον μία γραμμή προϊόντος.");if(included.some(line=>!line.productId))return setError("Αντιστοίχισε ή δημιούργησε προϊόν σε κάθε επιλεγμένη γραμμή.");const own=currentScope.current;setWorking(true);setError("");try{const saved=await api(`/api/commerce/ai-reader/jobs/${selected.id}/confirm`,{method:"POST",body:JSON.stringify({supplierId,documentNumber:documentNumber||null,documentDate,lines:included.map(line=>({productId:line.productId,supplierItemCode:line.supplierItemCode||null,supplierBarcode:line.supplierBarcode||null,description:line.text,quantity:Number(line.quantity),unit:line.unit,unitsPerPackage:Number(line.unitsPerPackage||1),unitCost:Number(line.unitCost||0),vatRate:Number(line.vatRate||0)}))})});if(currentScope.current!==own)return;let preview;try{preview=await api(`/api/commerce/purchases/${encodeURIComponent(saved.id)}/margin-warnings?storeId=${encodeURIComponent(storeId)}`)}catch{/* Saved draft is not a failed writer. Approval retries the read. */}if(currentScope.current!==own)return;if(preview?.documentId===saved.id&&preview.storeId===storeId&&preview.marginWarnings?.length)window.alert(marginWarningText(preview.marginWarnings));setMessage("Το παραστατικό στάλθηκε στα Πρόχειρα και περιμένει έγκριση. Η αποθήκη δεν ενημερώνεται πριν από την ξεχωριστή έγκριση.");setSelected(null);await Promise.all([load(),onStatus?.()])}catch(e){setError(e.message)}finally{setWorking(false)}};
  const approveDraft=async job=>{
    if(readOnly||!job.canApproveStandaloneDraft||job.status!=="AWAITING_APPROVAL"||!job.purchaseDocumentId||working)return;
    if(!window.confirm(`Έγκριση παραστατικού ${job.documentNumber||job.filename||""} και ενημέρωση αποθήκης;`))return;
    const own=currentScope.current;
    setWorking(true);setError("");setMessage("");
    try{
      const preview=await api(`/api/commerce/purchases/${encodeURIComponent(job.purchaseDocumentId)}/margin-warnings?storeId=${encodeURIComponent(storeId)}`);
      if(currentScope.current!==own)return;
      if(preview.documentId!==job.purchaseDocumentId||preview.storeId!==storeId||!Array.isArray(preview.marginWarnings))throw Error('Δεν επιβεβαιώθηκε ο έλεγχος margin.');
      if(preview.marginWarnings.length&&!window.confirm(marginWarningText(preview.marginWarnings)+'\n\nΣυνέχεια έγκρισης παρά την προειδοποίηση;'))return;
      if(!confirmPackOverride(preview.marginWarnings,window.prompt))return;
      if(currentScope.current!==own)return;
      await api(`/api/commerce/purchases/${encodeURIComponent(job.purchaseDocumentId)}/approve`,{method:"POST",body:JSON.stringify({expectedStoreId:storeId})});
      setSelected(null);
      setMessage("Το παραστατικό εγκρίθηκε και η αποθήκη ενημερώθηκε.");
      await load();
    }catch(e){setError(e.message)}finally{setWorking(false)}
  };
  const recheck=async id=>{if(readOnly)return;try{await api(`/api/commerce/ai-reader/jobs/${id}/ai-recheck`,{method:"POST",body:"{}"})}catch(e){setError(e.message)}};
  return <div className={`ai-reader-stack${readOnly?" read-only":""}`}>{error&&<div className="commerce-error" role="alert">{error}</div>}{message&&<div className="commerce-success">{message}</div>}<section className="ai-reader-layout">{!readOnly&&<div className="commerce-box"><h3>1ο στάδιο — Τοπική ανάγνωση χωρίς AI</h3><DocumentScanButton scopeKey={storeId} onFiles={files=>setFile(files[0])} disabled={working||!storeId} maxPages={1}/><p>Φωτογράφισε ή επίλεξε εικόνα/PDF. Διατηρούνται όλες οι γραμμές, ακόμη και όσες έχουν χαμηλή βεβαιότητα.</p><label className="ai-reader-upload"><Upload/><span>{file?.name||"Επιλογή παραστατικού"}</span><input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture="environment" onChange={e=>setFile(e.target.files?.[0]||null)}/></label><button className="commerce-primary" disabled={!file||working||!storeId} onClick={run}><FileSearch/>{working?`Ανάγνωση ${progress}%`:"Έναρξη τοπικού OCR"}</button><div className="commerce-notice"><b>Κανόνας ασφαλείας:</b> Καμία αυτόματη κλήση AI. Πάνω από {status.localConfidenceThreshold}% το αποτέλεσμα παραμένει τοπικό. Κάτω από το όριο, ο χρήστης αποφασίζει.</div></div>}<div className="commerce-box"><div className="ai-reader-title"><h3>Πρόχειρες αναγνώσεις</h3><button disabled={working} onClick={load}><RefreshCw/>Ανανέωση</button></div>{!jobs.length&&<p>Δεν υπάρχει ακόμη πρόχειρη ανάγνωση.</p>}<div className="ai-reader-jobs">{jobs.map(job=>{const handoff=job.result?.posHandoff||{},background=job.result?.posBackground||{},failed=job.status==="POS_FAILED"||background.status==="FAILED";return <article key={job.id}><header><b>{handoff.documentNumber?`Τιμολόγιο ${handoff.documentNumber}`:job.filename}</b><span className={Number(job.localConfidence)>=65?"good":"low"}>{Math.round(Number(job.localConfidence)||0)}%</span></header><small>{job.status}{job.result?.pdfNote?` · ${job.result.pdfNote}`:""}</small>{failed&&<div className="commerce-error" style={{marginTop:8}}><b>Η παραλαβή απέτυχε — δεν έγινε νέα πληρωμή ή κίνηση αποθήκης.</b><br/>{String(background.error||"Δεν δόθηκε αιτία από τον server.")}</div>}<details className="commerce-notice"><summary>Διαγνωστικά OCR (μόνο ανάγνωση)</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:320,overflow:"auto"}}>{JSON.stringify(jobDiagnostics(job),null,2)}</pre></details>{readOnly&&job.documentNumber&&<span>{job.documentNumber} · {job.totalGross} €</span>}{!readOnly&&<div className="ai-job-actions">{job.canApproveStandaloneDraft&&job.status==="AWAITING_APPROVAL"&&<><span>{job.documentNumber} · {job.totalGross} €</span><button disabled={working} onClick={()=>approveDraft(job)}>Έγκριση αποθήκης</button></>}<button onClick={()=>choose(job)} disabled={job.status==="CONFIRMED"}>Έλεγχος & αντιστοίχιση</button><button className="ai-recheck" onClick={()=>recheck(job.id)} disabled={job.status==="CONFIRMED"||failed}>Επανέλεγχος με AI (χειροκίνητα)</button></div>}</article>})}</div></div></section>{!readOnly&&selected&&<section className="commerce-box ai-confirm"><h3>2ο στάδιο — Έλεγχος πριν από αποστολή στα Πρόχειρα</h3><div className="ai-document-fields"><label>Προμηθευτής<select value={supplierId} onChange={e=>setSupplierId(e.target.value)}><option value="">Επιλογή</option>{suppliers.map(row=><option key={row.id} value={row.id}>{row.name}{row.taxId?` · ${row.taxId}`:""}</option>)}</select></label><label>Αριθμός παραστατικού<input value={documentNumber} onChange={e=>setDocumentNumber(e.target.value)}/></label><label>Ημερομηνία<input type="date" value={documentDate} onChange={e=>setDocumentDate(e.target.value)}/></label></div><p className="ai-help">Τσέκαρε μόνο τις πραγματικές γραμμές προϊόντων. Για άγνωστο είδος πάτησε «Νέο προϊόν» — θα δημιουργηθεί από τα στοιχεία της γραμμής και η ποσότητα θα μείνει πρόχειρη μέχρι την έγκριση.</p><div className="ai-match-table">{draftLines.map((line,index)=><article className={line.included?"included":""} key={index}><label className="ai-line-source"><input type="checkbox" checked={line.included} onChange={e=>changeLine(index,"included",e.target.checked)}/><span><input value={line.text} onChange={e=>changeLine(index,"text",e.target.value)} placeholder="Μη αναγνωρίσιμο"/><small>Βεβαιότητα OCR {Math.round(Number(line.confidence)||0)}%</small></span></label>{line.included&&<div className="ai-line-fields"><label>Προϊόν<select value={line.productId} onChange={e=>changeLine(index,"productId",e.target.value)}><option value="">Αντιστοίχιση</option>{products.map(product=><option key={product.id} value={product.id}>{product.name}{product.sku?` · ${product.sku}`:""}</option>)}</select>{!line.productId&&<button type="button" className="ai-create-product" disabled={working} onClick={()=>createProduct(index)}><PackagePlus/>Νέο προϊόν</button>}</label><label>Ποσότητα<input type="number" min="0.001" step="0.001" value={line.quantity} onChange={e=>changeLine(index,"quantity",e.target.value)}/></label><label>Μονάδα<select value={line.unit} onChange={e=>changeLine(index,"unit",e.target.value)}><option value="PIECE">Τεμάχια</option><option value="PACKAGE">Κιβώτια/συσκ.</option></select></label>{line.unit==="PACKAGE"&&<label>Τεμ./κιβώτιο<input type="number" min="1" step="1" value={line.unitsPerPackage} onChange={e=>changeLine(index,"unitsPerPackage",e.target.value)}/></label>}<label>Κόστος μονάδας<input type="number" min="0" step="0.01" value={line.unitCost} onChange={e=>changeLine(index,"unitCost",e.target.value)}/></label><label>ΦΠΑ %<input type="number" min="0" max="100" step="0.01" value={line.vatRate} onChange={e=>changeLine(index,"vatRate",e.target.value)}/></label><b className="ai-stock-preview">Μετά την έγκριση στην αποθήκη: {line.unit==="PACKAGE"?Number(line.quantity||0)*Number(line.unitsPerPackage||0):Number(line.quantity||0)} τεμ.</b></div>}<button className="ai-remove" onClick={()=>removeLine(index)} title="Αφαίρεση γραμμής"><Trash2/></button></article>)}</div><button className="ai-add" onClick={()=>setDraftLines(rows=>[...rows,blankLine()])}><Plus/>Προσθήκη γραμμής</button><div className="commerce-notice"><b>Αποστολή για έγκριση:</b> Το παρακάτω κουμπί δημιουργεί παραστατικό σε κατάσταση ΠΡΟΧΕΙΡΟ. Δεν ενημερώνεται απόθεμα μέχρι να γίνει ξεχωριστή έγκριση.</div><button className="commerce-primary ai-final" disabled={working} onClick={confirm}><CheckCircle2/>{working?"Αποστολή...":"Αποστολή στα Πρόχειρα για έλεγχο"}</button></section>}</div>;
}
