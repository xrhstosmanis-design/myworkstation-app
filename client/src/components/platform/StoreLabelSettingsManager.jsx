import DeviceSetupPanel from "../store/DeviceSetupPanel.jsx";
import React,{useState} from "react";
import {X} from "lucide-react";
import {createLabelDesign} from "../../../../shared/label-design.mjs";
import LabelDesigner from "./LabelDesigner.jsx";

export default function StoreLabelSettingsManager({company,store,initialSettings,otherStores=[],request,onClose,onSaved}){
  const [settings,setSettings]=useState(initialSettings||{widthMm:60,heightMm:38,printerName:""}),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const [copyTo,setCopyTo]=useState([]),[copied,setCopied]=useState("");
  const {design}=settings;
  const endpoint=(companyId,storeId)=>`/api/platform/companies/${companyId}/stores/${storeId}/label-settings`;
  const put=(companyId,storeId,body)=>request(endpoint(companyId,storeId),{method:"PUT",body:JSON.stringify(body)});
  const save=async(event)=>{
    event.preventDefault();setBusy(true);setError("");setCopied("");
    const done=[],failed=[];
    try{
      const result=await put(company.id,store.id,{widthMm:Number(settings.widthMm),heightMm:Number(settings.heightMm),printerName:settings.printerName.trim(),...(design!==undefined?{design}:{})});
      if(design)for(const target of otherStores.filter(row=>copyTo.includes(row.storeId))){
        // Κάθε κατάστημα κρατά το δικό του όνομα εκτυπωτή.
        try{const current=await request(endpoint(target.companyId,target.storeId));await put(target.companyId,target.storeId,{printerName:current.settings.printerName,design});done.push(target.name)}
        catch(err){failed.push(`${target.name}: ${err.message}`)}
      }
      onSaved(result.settings,done);
      if(failed.length){setCopyTo([]);setCopied(done.length?`Πέρασε σε: ${done.join(", ")}.`:"");setError(`Αποθηκεύτηκε στο ${store.name}, αλλά δεν πέρασε σε: ${failed.join(" · ")}`)}
      else onClose();
    }catch(err){setError(err.message)}finally{setBusy(false)}
  };
  const startDesign=()=>setSettings({...settings,design:createLabelDesign({widthMm:Number(settings.widthMm)||60,heightMm:Number(settings.heightMm)||38,storeName:store.name})});
  const backToPlain=()=>setSettings({...settings,design:null,widthMm:Math.min(100,Math.max(30,Math.round(settings.widthMm))),heightMm:Math.min(80,Math.max(25,Math.round(settings.heightMm)))});
  const toggleCopy=storeId=>setCopyTo(current=>current.includes(storeId)?current.filter(id=>id!==storeId):[...current,storeId]);
  return <div className="platform-modal"><form className={design?"label-design-form":"small"} onSubmit={save}><button type="button" className="modal-close" onClick={onClose}><X/></button><h2>Ετικέτες προϊόντων</h2><p>{store.name} · ρυθμίσεις μόνο Super Admin</p>
    <DeviceSetupPanel scopeKey={`${company.id}:${store.id}`} initialDevice="printer" label="Εγκατάσταση εκτυπωτή καρτελακίων" disabled={busy}/>
    {design?<LabelDesigner design={design} printerName={settings.printerName} onChange={next=>setSettings(current=>({...current,design:next,widthMm:next.paper.widthMm,heightMm:next.paper.heightMm}))}/>
      :<><p><button type="button" onClick={startDesign}>Σχεδίασε την ετικέτα</button></p>
      <label>Πλάτος ετικέτας (mm)<input type="number" min="30" max="100" step="1" required value={settings.widthMm} onChange={e=>setSettings({...settings,widthMm:e.target.value})}/></label><label>Ύψος ετικέτας (mm)<input type="number" min="25" max="80" step="1" required value={settings.heightMm} onChange={e=>setSettings({...settings,heightMm:e.target.value})}/></label></>}
    <label>Προτεινόμενος εκτυπωτής<input maxLength="120" value={settings.printerName} onChange={e=>setSettings({...settings,printerName:e.target.value})} placeholder="π.χ. Brother QL-800"/></label>
    <p>Το όνομα εκτυπωτή είναι υπενθύμιση: τον πραγματικό προορισμό επιλέγετε στο παράθυρο εκτύπωσης του browser. Ορίστε εκεί χαρτί ίδιων διαστάσεων, κλίμακα 100% και χωρίς περιθώρια.</p>
    {design&&otherStores.length>0&&<details><summary>Πέρασμα του σχεδίου και σε άλλα καταστήματα{copyTo.length?` (${copyTo.length})`:""}</summary><p>Αντικαθιστά το σχέδιο, το χαρτί και την ανάλυση εκτυπωτή που έχουν τώρα. Διάλεξε όσα έχουν ίδιο χαρτί και εκτυπωτή.</p><div className="label-copy-list">{otherStores.map(row=><label key={row.storeId} className="label-designer-check"><input type="checkbox" checked={copyTo.includes(row.storeId)} onChange={()=>toggleCopy(row.storeId)}/>{row.name}</label>)}</div></details>}
    {copied&&<p role="status">{copied}</p>}{error&&<div className="store-pos-alert error">{error}</div>}
    <div className="platform-form-actions"><button type="button" className="secondary" onClick={onClose}>Πίσω</button>{design&&<button type="button" className="secondary" disabled={busy} onClick={backToPlain}>Επιστροφή στην απλή ετικέτα</button>}<button disabled={busy}>{busy?"Αποθήκευση…":copyTo.length&&design?`Αποθήκευση και πέρασμα σε ${copyTo.length} ακόμη`:"Αποθήκευση"}</button></div></form></div>;
}
