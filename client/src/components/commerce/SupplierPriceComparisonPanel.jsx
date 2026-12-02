import React,{useEffect,useMemo,useRef,useState} from "react";
import "./supplier-price-comparison.css";

const PAGE_SIZE=20;
const validCost = value => value !== null && value !== undefined && Number.isFinite(Number(value)) && Number(value) > 0;
const money = value => validCost(value) ? Number(value).toLocaleString("el-GR",{style:"currency",currency:"EUR",minimumFractionDigits:3,maximumFractionDigits:6}) : "—";
const date = value => value && !Number.isNaN(new Date(value).getTime()) ? new Date(value).toLocaleDateString("el-GR",{timeZone:"Europe/Athens"}) : "—";
const searchText = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("el-GR");
const amount = new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR",maximumFractionDigits:4});
const units = new Intl.NumberFormat("el-GR",{maximumFractionDigits:4});
const formatInvoiceValue = (value, formatter) => value==null||value===""||!Number.isFinite(Number(value)) ? "—" : formatter.format(Number(value));


const PRICE_TOLERANCE = 1e-8;

function compareSuppliers(rows, basis){
  const suppliers = [...rows].sort((a,b)=>{
    const aValid = validCost(a[basis]), bValid = validCost(b[basis]);
    if(aValid && bValid) return Number(a[basis])-Number(b[basis]);
    if(aValid !== bValid) return aValid ? -1 : 1;
    return String(a.supplierName).localeCompare(String(b.supplierName),"el");
  });
  const comparable = suppliers.filter(row=>validCost(row[basis]));
  const minimum = comparable.length ? Number(comparable[0][basis]) : null;
  const winners = comparable.filter(row=>Number(row[basis])-minimum<PRICE_TOLERANCE);
  return {suppliers,comparable,minimum,winners,canCompare:comparable.length>=2};
}

function comparePrice(supplier, basis, minimum, canCompare){
  const delta = canCompare && validCost(supplier[basis]) ? Number(supplier[basis])-minimum : null;
  if(delta===null) return {difference:"—",percentage:null};
  if(delta<PRICE_TOLERANCE) return {difference:"0,000 €",percentage:null};
  return {
    difference:`+${money(delta)}`,
    percentage:`+${(delta/minimum*100).toLocaleString("el-GR",{maximumFractionDigits:2})}%`,
  };
}

function ComparisonInvoice({api,storeId,documentId,onClose}){
  const dialog=useRef(null);
  const [result,setResult]=useState(null);
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{if(node.open)node.close();};
  },[]);
  useEffect(()=>{
    let active=true;
    const params=new URLSearchParams({storeId});
    async function load(){
      try{
        const invoice=await api(`/api/commerce/supplier-price-comparison/invoices/${encodeURIComponent(documentId)}?${params}`);
        if(invoice?.id!==documentId||invoice.storeId!==storeId||!Array.isArray(invoice.lines)){
          throw new Error("Δεν επιβεβαιώθηκε το παραστατικό του επιλεγμένου καταστήματος.");
        }
        if(active)setResult({invoice});
      }catch(error){
        if(active)setResult({error:error.message||"Δεν μπόρεσε να ανοίξει το παραστατικό."});
      }
    }
    load();
    return ()=>{active=false;};
  },[api,storeId,documentId]);
  const invoice=result?.invoice;
  return <dialog ref={dialog} className="supplier-comparison-invoice" aria-label="Προβολή παραστατικού" onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <h3>Τιμολόγιο {invoice?.documentNumber||""}</h3>
      <button type="button" onClick={onClose}>Κλείσιμο</button>
    </header>
    {!result&&<p role="status">Φόρτωση τιμολογίου…</p>}
    {result?.error&&<p role="alert">{result.error}</p>}
    {invoice&&<>
      <p>{invoice.supplierName} · {date(invoice.documentDate)}</p>
      <div className="supplier-comparison-scroll">
        <table>
          <thead><tr><th>Περιγραφή</th><th>Ποσότητα</th><th>Μονάδα</th><th>Καθαρή αξία</th><th>ΦΠΑ</th><th>Σύνολο</th></tr></thead>
          <tbody>{invoice.lines.map(line=><tr key={line.id}>
            <td>{line.description}</td><td>{formatInvoiceValue(line.quantity,units)}</td>
            <td>{line.unit==="PACKAGE"?"Συσκευασία":line.unit==="PIECE"?"τεμ.":line.unit||"—"}
              {line.unit==="PACKAGE"&&Number(line.unitsPerPackage)>0&&` · ${units.format(Number(line.unitsPerPackage))} τεμ.`}
            </td>
            <td>{formatInvoiceValue(line.netAmount,amount)}</td><td>{formatInvoiceValue(line.vatAmount,amount)}</td><td>{formatInvoiceValue(line.grossAmount,amount)}</td>
          </tr>)}</tbody>
        </table>
      </div>
      {!invoice.lines.length&&<p>Δεν υπάρχουν αποθηκευμένες γραμμές στο τιμολόγιο.</p>}
      <p><strong>Σύνολο τιμολογίου {formatInvoiceValue(invoice.totalGross,amount)}</strong></p>
    </>}
  </dialog>;
}

export default function SupplierPriceComparisonPanel({api,storeId,canViewInvoices=false,pos=false}){
  const [rows,setRows]=useState([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
  const [query,setQuery]=useState(""),[basis,setBasis]=useState("lastCost");
  const [page,setPage]=useState(1);
  const request=useRef(0);
  const [exportError,setExportError]=useState("");
  const [emailFile,setEmailFile]=useState(null);
  const [preparingEmail,setPreparingEmail]=useState(false);
  const [selectedInvoice,setSelectedInvoice]=useState(null);
  async function comparisonFile(){
    const params=new URLSearchParams({storeId,comparableOnly:"1",format:"xlsx",basis,search:query.trim()});
    const result=await api(`/api/commerce/supplier-price-comparison?${params}`);
    const bytes=Uint8Array.from(atob(result.data),c=>c.charCodeAt(0));
    return new File([bytes],"supplier-comparison.xlsx",{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  function downloadComparison(file){
    const url=URL.createObjectURL(file);
    const link=document.createElement("a");
    link.href=url;
    link.download=file.name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function exportExcel(){
    setExportError("");
    try{downloadComparison(await comparisonFile());}
    catch(e){setExportError(e.message);}
  }
  async function prepareEmail(){
    setExportError("");
    setEmailFile(null);
    setPreparingEmail(true);
    try{setEmailFile({file:await comparisonFile(),storeId,query,basis,rows});}
    catch(e){setExportError(e.message);}
    finally{setPreparingEmail(false);}
  }
  const preparedFile=emailFile&&emailFile.storeId===storeId&&emailFile.query===query&&emailFile.basis===basis&&emailFile.rows===rows
    ?emailFile.file:null;
  const subject="MyWorkStation · Σύγκριση Προμηθευτών";
  const draftLink=`mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent("Σας στέλνω τη σύγκριση προμηθευτών από το MyWorkStation.")}`;
  const canShareFile=preparedFile&&navigator.share&&navigator.canShare?.({files:[preparedFile]});
  async function shareComparison(){
    try{await navigator.share({files:[preparedFile],title:subject});}
    catch(e){if(e.name!=="AbortError")setExportError("Η κοινοποίηση απέτυχε. Μπορείς να κατεβάσεις το Excel και να το επισυνάψεις στο email.");}
  }
  const load=async()=>{
    const current=++request.current;
    setRows([]);setPage(1);setError("");setLoading(true);setSelectedInvoice(null);
    if(!storeId){setLoading(false);return;}
    try{
      const path=pos
        ?`/api/store-pos/stores/${encodeURIComponent(storeId)}/supplier-comparison`
        :`/api/commerce/supplier-price-comparison?${new URLSearchParams({storeId,comparableOnly:"1"})}`;
      const result=await api(path);
      if(!Array.isArray(result))throw new Error("Η απάντηση της σύγκρισης δεν ήταν έγκυρη.");
      if(request.current===current)setRows(result);
    }catch(e){if(request.current===current)setError(e.message || "Δεν μπόρεσε να φορτωθεί η σύγκριση.");}
    finally{if(request.current===current)setLoading(false);}
  };
  useEffect(()=>{load();return()=>{request.current++;};},[storeId,pos]);
  const products=useMemo(()=>{
    const groups=new Map();
    rows.forEach(row=>{
      if(!groups.has(row.productId))groups.set(row.productId,{id:row.productId,name:row.productName,sku:row.sku,unitLabel:row.unitLabel,suppliers:[]});
      groups.get(row.productId).suppliers.push(row);
    });
    return [...groups.values()].filter(product=>new Set(product.suppliers.map(row=>row.supplierId)).size>=2&&product.suppliers.some(row=>validCost(row[basis])||row.reason))
      .filter(product=>searchText([product.name,product.sku,...product.suppliers.map(row=>row.supplierName)].join(" ")).includes(searchText(query.trim())));
  },[rows,query,basis]);
  function printComparison(){
    setExportError("");
    const printWindow=window.open("","_blank");
    if(!printWindow){setExportError("Το παράθυρο εκτύπωσης αποκλείστηκε.");return;}
    printWindow.opener=null;
    const doc=printWindow.document;
    doc.title="Σύγκριση Προμηθευτών";
    const style=doc.createElement("style");
    style.textContent=`
      body{font:12px system-ui;margin:24px;color:#172535}
      h1{font-size:20px;margin:0 0 6px}
      .print-basis{margin:0 0 18px}
      .print-product{margin:0 0 16px;break-inside:avoid}
      .print-product h2{font-size:14px;margin:0 0 5px;padding:0 0 4px;border-bottom:2px solid #536e84;break-after:avoid}
      .print-product h2 span{font-size:11px;font-weight:normal}
      table{border-collapse:collapse;table-layout:fixed;width:100%}
      th:first-child{width:26%}
      th:nth-child(2),th:nth-child(3){width:15%}
      th:nth-child(4){width:21%}
      th:last-child{width:23%}
      td,th{border:1px solid #aaa;padding:5px;text-align:left;overflow-wrap:break-word}
      thead{display:table-header-group}
      tr{break-inside:avoid}
      .print-winner td:first-child,.print-winner td:last-child{font-weight:bold}
      .print-difference{white-space:nowrap}
    `;
    doc.head.append(style);
    const heading=doc.createElement("h1");heading.textContent=doc.title;doc.body.append(heading);
    const basisNote=doc.createElement("p");
    basisNote.className="print-basis";
    const basisLabel=basis==="lastCost"?"Τελευταίες αγορές":"Χαμηλότερες ιστορικές τιμές";
    basisNote.textContent=`${basisLabel} · Κόστος χωρίς ΦΠΑ · Διαφορά από τη χαμηλότερη συγκρίσιμη τιμή του ίδιου είδους.`;
    doc.body.append(basisNote);

    for(const product of products){
      const section=doc.createElement("section");
      section.className="print-product";
      const title=doc.createElement("h2");
      title.textContent=product.name;
      const details=doc.createElement("span");
      details.textContent=` · ${product.sku||"—"} · ${product.unitLabel}`;
      title.append(details);
      section.append(title);

      const table=doc.createElement("table");
      const headers=table.createTHead().insertRow();
      for(const label of ["Προμηθευτής","Τελευταίο κόστος","Ιστορικό ελάχιστο","Παραστατικό σύγκρισης",`Διαφορά ανά ${product.unitLabel}`]){
        const cell=doc.createElement("th");
        cell.scope="col";
        cell.textContent=label;
        headers.append(cell);
      }
      const body=table.createTBody();
      const {suppliers,minimum,winners,canCompare}=compareSuppliers(product.suppliers,basis);
      for(const supplier of suppliers){
        const row=body.insertRow();
        if(canCompare && winners.includes(supplier)) row.className="print-winner";
        const documentNumber=basis==="bestCost"?supplier.bestDocumentNumber:supplier.lastDocumentNumber;
        for(const value of [supplier.supplierName,money(supplier.lastCost),money(supplier.bestCost),documentNumber]){
          row.insertCell().textContent=value??"—";
        }
        const {difference,percentage}=comparePrice(supplier,basis,minimum,canCompare);
        const differenceCell=row.insertCell();
        differenceCell.className="print-difference";
        differenceCell.textContent=percentage?`${difference} (${percentage})`:difference;
      }
      section.append(table);
      doc.body.append(section);
    }
    printWindow.focus();printWindow.print();
  }
  const pages=Math.max(1,Math.ceil(products.length/PAGE_SIZE));
  const currentPage=Math.min(page,pages);
  const visible=products.slice((currentPage-1)*PAGE_SIZE,currentPage*PAGE_SIZE);
  return <section className="commerce-box supplier-comparison" aria-label="Σύγκριση Προμηθευτών">
    <div className="supplier-comparison-head"><div><h3>Σύγκριση Προμηθευτών</h3><p>Κόστος ανά κοινή μονάδα από εγκεκριμένες αγορές του επιλεγμένου καταστήματος.</p></div><div className="supplier-comparison-actions"><button className="commerce-primary" disabled={loading||!storeId} onClick={load}>Ανανέωση σύγκρισης</button>{!pos&&<button type="button" disabled={!products.length} onClick={exportExcel}>Excel</button>}<button type="button" disabled={!products.length} onClick={printComparison}>PDF / Εκτύπωση</button>{!pos&&<button type="button" disabled={!products.length||preparingEmail} onClick={prepareEmail}>{preparingEmail?"Ετοιμάζεται το Excel…":"Προετοιμασία email"}</button>}</div></div>
    {preparedFile&&<div className="supplier-comparison-actions" role="group" aria-label="Προετοιμασία email σύγκρισης">
      {canShareFile&&<button type="button" onClick={shareComparison}>Κοινοποίηση Excel</button>}
      <button type="button" onClick={()=>downloadComparison(preparedFile)}>Λήψη Excel για επισύναψη</button>
      <a href={draftLink}>Άνοιγμα προσχεδίου email</a>
    </div>}
    <div className="supplier-comparison-filters">
      <label>Προϊόν, κωδικός ή προμηθευτής<input value={query} maxLength={250} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="Αναζήτηση στη σύγκριση"/></label>
      <label>Βάση σύγκρισης<select value={basis} onChange={e=>{setBasis(e.target.value);setPage(1)}}><option value="lastCost">Τελευταία αγορά ανά προμηθευτή</option><option value="bestCost">Χαμηλότερη ιστορική τιμή</option></select></label>
    </div>
    <div className="supplier-comparison-body" aria-busy={loading}>
      {exportError&&<p role="alert">{exportError}</p>}
      {error?<div className="commerce-error" role="alert">{error} Πάτησε «Ανανέωση σύγκρισης» για νέα προσπάθεια.</div>
        :loading?<div role="status">Φόρτωση εγκεκριμένων αγορών…</div>
        :!storeId?<div className="supplier-comparison-empty">Επίλεξε κατάστημα για σύγκριση.</div>
        :rows.length===0?<div className="supplier-comparison-empty">Δεν βρέθηκαν είδη με συγκρίσιμες αγορές από τουλάχιστον δύο προμηθευτές.</div>
        :products.length===0?<div className="supplier-comparison-empty">Δεν βρέθηκαν συγκρίσιμα είδη με τα επιλεγμένα κριτήρια.</div>
        :<><p className="supplier-comparison-status" role="status">{products.length} {products.length===1?"προϊόν":"προϊόντα"} · {basis==="lastCost"?"Σύγκριση τελευταίων αγορών":"Σύγκριση ιστορικών ελαχίστων"} · χωρίς ΦΠΑ</p><div className="supplier-comparison-products">{visible.map(product=>{
          const {suppliers,comparable,minimum,winners,canCompare}=compareSuppliers(product.suppliers,basis);
          return <article className="supplier-comparison-product" key={product.id}>
            <header><div><h4>{product.name}</h4><p>Κωδικός: {product.sku||"—"} · Μονάδα σύγκρισης: {product.unitLabel}</p></div><span className="supplier-comparison-count">{suppliers.length} {suppliers.length===1?"προμηθευτής":"προμηθευτές"} · {comparable.length} {comparable.length===1?"έγκυρη τιμή":"έγκυρες τιμές"}</span></header>
            <div className="supplier-comparison-scroll"><table><thead><tr><th>Προμηθευτής</th><th>Τελευταίο κόστος / {product.unitLabel}</th><th>Ιστορικό ελάχιστο / {product.unitLabel}</th><th>Παραστατικό σύγκρισης</th><th>Διαφορά ανά {product.unitLabel}</th></tr></thead><tbody>{suppliers.map(supplier=>{
              const winner=canCompare&&winners.includes(supplier);
              const {difference,percentage}=comparePrice(supplier,basis,minimum,canCompare);
              const documentNumber=basis==="lastCost"?supplier.lastDocumentNumber:supplier.bestDocumentNumber;
              const documentId=basis==="lastCost"?supplier.lastDocumentId:supplier.bestDocumentId;
              const documentDate=basis==="lastCost"?supplier.lastPurchaseAt:supplier.bestPurchaseAt;
              const documentLabel=documentNumber||documentId||"—";
              return <tr className={winner?"cheapest":""} key={supplier.supplierId}><td><b>{supplier.supplierName}</b>{winner&&<span className="supplier-comparison-badge">{winners.length>1?"ΙΔΙΑ ΧΑΜΗΛΟΤΕΡΗ ΤΙΜΗ":"ΧΑΜΗΛΟΤΕΡΗ ΤΙΜΗ"}</span>}<p>{supplier.comparablePurchaseCount} {supplier.comparablePurchaseCount===1?"συγκρίσιμο παραστατικό":"συγκρίσιμα παραστατικά"}</p>{supplier.excludedPurchaseCount>0&&<p className="supplier-comparison-warning">{supplier.excludedPurchaseCount} {supplier.excludedPurchaseCount===1?"παραστατικό":"παραστατικά"} εκτός σύγκρισης</p>}</td><td><span className="supplier-comparison-price">{money(supplier.lastCost)}</span>{supplier.reason&&<p className="supplier-comparison-warning">{supplier.reason}</p>}{supplier.normalizationNote&&<p>{supplier.normalizationNote}</p>}</td><td className="supplier-comparison-price">{money(supplier.bestCost)}</td><td>
                {!pos&&canViewInvoices&&documentId
                  ? <button type="button" onClick={()=>setSelectedInvoice({documentId,storeId})}>{documentLabel}</button>
                  : <b>{documentLabel}</b>}
                <p>{date(documentDate)}</p>
              </td><td><span className="supplier-comparison-price">{difference}</span>{percentage&&<p>{percentage} από τη χαμηλότερη</p>}</td></tr>;
            })}</tbody></table></div>
            <p className="supplier-comparison-summary">{canCompare?winners.length>1?"Υπάρχει ισοτιμία στη χαμηλότερη καταγεγραμμένη τιμή.":"Οι διαφορές υπολογίζονται αυτόματα από τη χαμηλότερη καταγεγραμμένη τιμή.":comparable.length===1?"Μία έγκυρη τιμή μόνο — χρειάζεται δεύτερος προμηθευτής για σύγκριση.":"Δεν υπάρχουν τιμές με επιβεβαιωμένη κοινή μονάδα."}</p>
          </article>;
        })}</div>{pages>1&&<nav className="supplier-comparison-pages" aria-label="Σελίδες σύγκρισης"><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>Προηγούμενη</button><span>Σελίδα {currentPage} / {pages}</span><button disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>Επόμενη</button></nav>}</>}
    </div>
    <div className="supplier-comparison-footer">Η τελευταία αγορά μπορεί να έχει διαφορετική ημερομηνία ανά προμηθευτή. Η ιστορική τιμή δεν αποτελεί σημερινή προσφορά. Το κόστος προκύπτει από τις καταγεγραμμένες καθαρές αξίες μετά τις εκπτώσεις και τις καταγεγραμμένες μετατροπές συσκευασίας. Ελλιπή στοιχεία μένουν εκτός σύγκρισης.</div>
    {!pos&&canViewInvoices&&selectedInvoice?.storeId===storeId&&<ComparisonInvoice
      key={selectedInvoice.documentId} api={api} storeId={storeId} documentId={selectedInvoice.documentId} onClose={()=>setSelectedInvoice(null)}
    />}
  </section>;
}
