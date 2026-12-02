import React,{Suspense,useEffect,useRef,useState} from "react";
import {POS_MENU_PERMISSIONS,POS_PERMISSIONS,POS_SUPPLIER_COMPARISON_PERMISSION} from "../../../../shared/pos-operator-permissions.mjs";
import "./workforce-access-card.css";

const BackofficeStaffAdmin=React.lazy(()=>import("../BackofficeStaffAdmin.jsx"));
const posRights=[...POS_PERMISSIONS,POS_SUPPLIER_COMPARISON_PERMISSION];

function PosPermissions({request,employeeId,storeId}){
  const [profile,setProfile]=useState(null),[draft,setDraft]=useState(null);
  const [operatorId,setOperatorId]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
  const path=`/api/operator-management/stores/${encodeURIComponent(storeId)}/workforce-employees/${encodeURIComponent(employeeId)}/permissions`;
  useEffect(()=>{
    let active=true;
    request(path).then(result=>{
      if(active){setProfile(result);setDraft({posAccess:result.posAccess,permissions:{},backofficeMenu:{}});}
    }).catch(error=>{if(active)setError(error.message)});
    return ()=>{active=false};
  },[request,path]);
  function toggle(group,key,enabled){
    setSaved(false);
    setDraft(current=>({...current,[group]:{...current[group],[key]:enabled}}));
  }
  async function save(event){
    event.preventDefault();
    setBusy(true);setError("");setSaved(false);
    try {
      const current=await request(path,{method:"PATCH",body:JSON.stringify({revision:profile.revision,...draft})});
      setProfile(current);setDraft({posAccess:current.posAccess,permissions:{},backofficeMenu:{}});setSaved(true);
    }catch(error){setError(error.message)}finally{setBusy(false)}
  }
  async function link(event){
    event.preventDefault();
    setBusy(true);setError("");setSaved(false);
    try {
      const current=await request(`${path}/link`,{method:"PUT",body:JSON.stringify({operatorId})});
      if(!current?.linked)throw Error("Η σύνδεση του χειριστή δεν επιβεβαιώθηκε.");
      setProfile(current);setDraft({posAccess:current.posAccess,permissions:{},backofficeMenu:{}});
    }catch(error){setError(error.message)}finally{setBusy(false)}
  }
  async function activate(){
    setBusy(true);setError("");setSaved(false);
    try {
      const current=await request(`${path}/activate`,{method:"POST",body:"{}"});
      if(!current?.linked)throw Error("Η προσθήκη του καταστήματος δεν επιβεβαιώθηκε.");
      setProfile(current);setDraft({posAccess:current.posAccess,permissions:{},backofficeMenu:{}});
    }catch(error){setError(error.message)}finally{setBusy(false)}
  }
  if(!profile)return error?<p role="alert">{error}</p>:<p role="status">Φόρτωση δικαιωμάτων POS…</p>;
  if(!profile.linked)return <>
    <p>Δεν υπάρχει συνδεδεμένος χειριστής POS για το επιλεγμένο κατάστημα.</p>
    {error&&<p role="alert">{error}</p>}
    {profile.linkableOperators?.length>0&&<form onSubmit={link}>
      <label className="workforce-access-store">Υπάρχων χειριστής POS<select value={operatorId} disabled={busy} onChange={event=>setOperatorId(event.target.value)}>
        <option value="">Επίλεξε τον χειριστή του εργαζομένου</option>
        {profile.linkableOperators.map(operator=><option key={operator.id} value={operator.id}>
          {operator.displayName} · {operator.username|| (operator.role==="MANAGER"?"Υπεύθυνος":"Υπάλληλος")}
        </option>)}
      </select></label>
      <button type="submit" disabled={!operatorId||busy}>Σύνδεση υπάρχοντος χειριστή</button>
    </form>}
    {profile.canActivate&&<button type="button" disabled={busy} onClick={activate}>Προσθήκη POS για το κατάστημα</button>}
  </>;
  const changed=profile.posAccess!==draft.posAccess||Object.keys(draft.permissions).length||Object.keys(draft.backofficeMenu).length;
  const checkbox=([key,label],group)=>(
    <label key={key} className="workforce-access-check">
      <input type="checkbox" checked={draft[group][key]??profile[group][key]??false}
        onChange={event=>toggle(group,key,event.target.checked)}/>
      {label}
    </label>
  );
  return <form onSubmit={save}>
    {error&&<p role="alert">{error}</p>}
    {saved&&<p role="status">Τα δικαιώματα POS αποθηκεύτηκαν.</p>}
    <fieldset disabled={busy}>
      <legend>Πρόσβαση στο επιλεγμένο κατάστημα</legend>
      <p>Ρόλος POS · {profile.role==="MANAGER"?"Υπεύθυνος":"Υπάλληλος"} · {profile.operatorActive?"Ενεργός χειριστής":"Ανενεργός χειριστής"}</p>
      <label className="workforce-access-check"><input type="checkbox" checked={draft.posAccess}
        onChange={event=>{setDraft({...draft,posAccess:event.target.checked});setSaved(false);}}/> Πρόσβαση στις πωλήσεις POS</label>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>Λειτουργίες POS</legend>
      <div className="workforce-access-grid">
        {posRights.map(right=>checkbox(right,"permissions"))}
        {POS_MENU_PERMISSIONS.map(right=>checkbox(right,"backofficeMenu"))}
      </div>
    </fieldset>
    <button type="submit" disabled={busy||!changed}>{busy?"Αποθήκευση…":"Αποθήκευση δικαιωμάτων POS"}</button>
  </form>;
}

export default function WorkforceAccessCard({employee,stores,currentStoreId,request,capabilities,onClose}){
  const dialog=useRef(null);
  const canPOS=capabilities.posSupplierComparisonManagement===true;
  const canBackoffice=capabilities.backofficeStaffManagement===true;
  const activeStoreIds=new Set([employee.baseStoreId,...employee.storeAccess.filter(access=>access.active).map(access=>access.storeId)]);
  const allowedStores=stores.filter(store=>activeStoreIds.has(store.id));
  const [area,setArea]=useState(canPOS?"POS":"Backoffice");
  const [storeId,setStoreId]=useState(()=>allowedStores.find(s=>s.id===currentStoreId)?.id??allowedStores.find(s=>s.id===employee.baseStoreId)?.id??allowedStores[0]?.id??"");
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{if(node.open)node.close();};
  },[]);
  return <dialog ref={dialog} className="workforce-access-card" aria-labelledby="workforce-access-title"
    onCancel={event=>{event.preventDefault();onClose();}}>
    <header>
      <div><h2 id="workforce-access-title">Δικαιώματα εργαζομένου</h2><p>{employee.fullName}</p></div>
      <button type="button" className="secondary" autoFocus onClick={onClose}>Κλείσιμο</button>
    </header>
    {canPOS&&canBackoffice&&<nav aria-label="Δικαιώματα ανά εφαρμογή">
      {["POS","Backoffice"].map(tab=><button type="button" key={tab} aria-pressed={area===tab} onClick={()=>setArea(tab)}>{tab}</button>)}
    </nav>}
    {canPOS&&<section aria-label="Δικαιώματα POS" hidden={area!=="POS"}>
      <label className="workforce-access-store">Κατάστημα POS<select value={storeId} onChange={event=>setStoreId(event.target.value)}>
        {!allowedStores.length&&<option value="">Κανένα κατάστημα</option>}
        {allowedStores.map(store=><option key={store.id} value={store.id}>{store.name}</option>)}
      </select></label>
      {storeId&&allowedStores.some(store=>store.id===storeId)&&<PosPermissions key={storeId} request={request} employeeId={employee.id} storeId={storeId}/>}
    </section>}
    <div hidden={area!=="Backoffice"}>
      {canBackoffice&&<Suspense fallback={<p role="status">Φόρτωση δικαιωμάτων Backoffice…</p>}>
        <BackofficeStaffAdmin api={request} workforceEmployeeId={employee.id}/>
      </Suspense>}
    </div>
  </dialog>;
}
