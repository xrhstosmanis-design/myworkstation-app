import React,{useEffect,useState} from "react";
import {POS_SUPPLIER_COMPARISON_PERMISSION} from "../../../../shared/pos-operator-permissions.mjs";

export default function WorkforcePosSupplierComparison({employee,store,request,onClose}){
  const [enabled,setEnabled]=useState(null),[saved,setSaved]=useState(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const path=`/api/operator-management/stores/${encodeURIComponent(store.id)}/workforce-employees/${encodeURIComponent(employee.id)}/supplier-comparison`;
  useEffect(()=>{
    let active=true;
    request(path).then(result=>{
      if(active){setEnabled(result.enabled===true);setSaved(result.enabled===true);}
    }).catch(error=>{if(active)setError(error.message)});
    return ()=>{active=false};
  },[path,request]);
  const save=async event=>{
    event.preventDefault();
    setBusy(true);setError("");
    try{
      await request(path,{method:"PATCH",body:JSON.stringify({enabled})});
      onClose();
    }catch(error){setError(error.message)}finally{setBusy(false)}
  };
  return <div className="platform-modal" role="dialog" aria-modal="true" aria-labelledby="workforce-pos-comparison-title"
    onKeyDown={event=>{if(event.key==="Escape"&&!busy){event.stopPropagation();onClose();}}}>
    <form className="platform-security-dialog" onSubmit={save} style={{width:"min(540px,94vw)"}}>
      <h2 id="workforce-pos-comparison-title">Δικαιώματα POS</h2>
      <p>{employee.fullName} · {store.name}</p>
      {error&&<p role="alert">{error}</p>}
      {enabled===null&&!error&&<p role="status">Φόρτωση δικαιώματος…</p>}
      {enabled!==null&&<label><input type="checkbox" checked={enabled} disabled={busy}
        onChange={event=>setEnabled(event.target.checked)}/> {POS_SUPPLIER_COMPARISON_PERMISSION[1]}</label>}
      <div style={{display:"flex",gap:10,marginTop:16}}>
        <button type="button" className="secondary" autoFocus onClick={onClose} disabled={busy}>Κλείσιμο</button>
        <button type="submit" disabled={busy||enabled===null||enabled===saved}>{busy?"Αποθήκευση…":"Αποθήκευση"}</button>
      </div>
    </form>
  </div>;
}
