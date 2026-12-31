import React,{useEffect,useRef,useState} from "react";
import {Save,X} from "lucide-react";
import ClaudeStoreControls from "./ClaudeStoreControls.jsx";
import {initialSetupFee} from "./store-module-pricing.js";
import "./store-paid-modules.css";

// Super Admin: χρεώσιμα modules ανά κατάστημα (ενεργοποίηση, μηνιαία τιμή, ημερομηνίες).
// Χρησιμοποιεί το υπάρχον PUT /api/platform/store-modules/companies/:companyId/stores/:storeId.
const isSellable=module=>module.commercialReady&&module.key!=="CORE"&&!module.requiresTechnicalActivation;
const dateInput=value=>value?String(value).slice(0,10):"";
const toIso=(value,endOfDay=false)=>value?new Date(`${value}T${endOfDay?"23:59:59":"00:00:00"}Z`).toISOString():null;
const eur=value=>Number(value||0).toLocaleString("el-GR",{style:"currency",currency:"EUR"});

export default function StorePaidModulesManager({company,store,request,onClose}){
  const [rows,setRows]=useState([]),[drafts,setDrafts]=useState({}),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(""),[loading,setLoading]=useState(true);
  const base=`/api/platform/store-modules/companies/${encodeURIComponent(company.id)}/stores/${encodeURIComponent(store.id)}`;
  const live=useRef(true);
  useEffect(()=>()=>{live.current=false},[]);

  const apply=result=>{
    const sellable=(result.modules||[]).filter(isSellable);
    setRows(sellable);
    setDrafts(Object.fromEntries(sellable.map(module=>[module.key,{
      active:Boolean(module.effectiveActive),
      monthlyPrice:String(module.monthlyPrice??0),
      startsAt:dateInput(module.startsAt),
      endsAt:dateInput(module.endsAt),
      notes:module.notes||"",
      setupFee:initialSetupFee(module),
      ...(module.pricingPlans&&!module.configured?{monthlyPrice:"0"}:{})
    }])));
  };
  useEffect(()=>{
    setLoading(true);setError("");
    request(base).then(result=>{if(live.current&&result.store?.id===store.id)apply(result)}).catch(e=>live.current&&setError(e.message)).finally(()=>live.current&&setLoading(false));
  },[base]);

  const update=(key,patch)=>setDrafts(current=>({...current,[key]:{...current[key],...patch}}));
  const save=async module=>{
    const draft=drafts[module.key];
    const price=Number(String(draft.monthlyPrice).replace(",","."));
    if(!Number.isFinite(price)||price<0){setError("Η μηνιαία τιμή πρέπει να είναι αριθμός ≥ 0.");return}
    const setupFee=module.setupFeeEur!==undefined&&!module.setupFeeCharged&&draft.active?Number(String(draft.setupFee).replace(",",".")):undefined;
    if(setupFee!==undefined&&(!Number.isFinite(setupFee)||setupFee<0)){setError("Το εφάπαξ πρέπει να είναι αριθμός ≥ 0.");return}
    if(module.pricingPlans&&draft.active&&(setupFee||0)>0&&price>0){setError(`Το «${module.name}» χρεώνεται είτε εφάπαξ είτε μηνιαία, όχι και τα δύο.`);return}
    if(draft.startsAt&&draft.endsAt&&draft.endsAt<draft.startsAt){setError("Η λήξη δεν μπορεί να είναι πριν από την έναρξη.");return}
    setBusy(module.key);setError("");setMessage("");
    try{
      const result=await request(base,{method:"PUT",body:JSON.stringify({moduleKey:module.key,active:draft.active,monthlyPrice:price,startsAt:toIso(draft.startsAt),endsAt:toIso(draft.endsAt,true),notes:draft.notes,...(setupFee!==undefined?{setupFee}:{})})});
      if(!live.current)return;
      apply(result);
      setMessage(`Αποθηκεύτηκε: ${module.name} — ${draft.active?"ενεργό":"ανενεργό"} για ${store.name}, ${eur(price)}/μήνα.`);
    }catch(e){if(live.current)setError(e.message)}finally{if(live.current)setBusy("")}
  };

  const cancelFee=async module=>{
    if(!window.confirm(`Ακύρωση του εφάπαξ ${eur(module.setupFeeCharged.amount)} για «${module.name}» στο ${store.name}; Το module μένει όπως είναι.`))return;
    setBusy(module.key);setError("");setMessage("");
    try{
      const result=await request(`${base}/setup-fee/cancel`,{method:"POST",body:JSON.stringify({moduleKey:module.key})});
      if(!live.current)return;
      apply(result);
      setMessage(`Ακυρώθηκε το εφάπαξ: ${module.name}, ${store.name}.`);
    }catch(e){if(live.current)setError(e.message)}finally{if(live.current)setBusy("")}
  };

  const activeTotal=rows.reduce((sum,module)=>sum+(module.configured&&module.active?Number(module.monthlyPrice||0):0),0);

  return <div className="platform-modal"><section className="platform-security-dialog store-paid-modules-dialog">
    <button type="button" className="modal-close" onClick={onClose}><X/></button>
    <h2>Χρεώσιμα modules καταστήματος</h2>
    <p>{company.name} · {store.name}</p>
    <div className="store-paid-modules-note">Η ρύθμιση εδώ ισχύει <b>μόνο για αυτό το κατάστημα</b> και υπερισχύει της ρύθμισης εταιρείας. Οι τιμές καταγράφουν τη συμφωνία· δεν γίνεται αυτόματη χρέωση. Σύνολο ενεργών ρυθμίσεων καταστήματος: <b>{eur(activeTotal)}/μήνα</b>.</div>
    {error&&<div className="platform-alert error">{error}</div>}
    {message&&<div className="platform-alert success">{message}</div>}
    {loading?<div className="security-loading">Φόρτωση…</div>:<div className="store-paid-modules-list">
      {rows.map(module=>{const draft=drafts[module.key]||{};const source=module.configured?"Ρύθμιση καταστήματος":module.inheritedFromCompany?"Από την εταιρεία":"Ανενεργό";return <article key={module.key} className={draft.active?"on":""}>
        <header>
          <label className="store-paid-toggle"><input type="checkbox" checked={Boolean(draft.active)} onChange={e=>update(module.key,{active:e.target.checked})}/><b>{module.name}</b></label>
          <span className={`store-paid-source ${module.configured?"store":module.inheritedFromCompany?"company":"off"}`}>{source}</span>
        </header>
        <small>{module.description}</small>
        <div className="store-paid-fields">
          {module.pricingPlans&&!module.setupFeeCharged&&<label className="wide">Χρέωση<span className="store-paid-plans">{module.pricingPlans.map(plan=>{const on=Number(String(draft.setupFee||0).replace(",","."))===plan.setupFeeEur&&Number(String(draft.monthlyPrice||0).replace(",","."))===plan.monthlyPriceEur;return <button type="button" key={plan.key} className={on?"on":""} aria-pressed={on} onClick={()=>update(module.key,{setupFee:String(plan.setupFeeEur),monthlyPrice:String(plan.monthlyPriceEur)})}>{plan.label}</button>})}</span></label>}
          {module.setupFeeEur!==undefined&&(module.setupFeeCharged
            ?<div className="store-paid-fee">Εφάπαξ ενεργοποίηση<span className="store-paid-charged">{eur(module.setupFeeCharged.amount)} · {new Date(module.setupFeeCharged.at).toLocaleDateString("el-GR")}</span><button type="button" className="secondary" disabled={busy===module.key} onClick={()=>cancelFee(module)}>Ακύρωση εφάπαξ</button></div>
            :<label>Εφάπαξ ενεργοποίηση €<input inputMode="decimal" value={draft.setupFee??""} onChange={e=>update(module.key,{setupFee:e.target.value})}/></label>)}
          <label>Μηνιαία τιμή €<input inputMode="decimal" value={draft.monthlyPrice??""} onChange={e=>update(module.key,{monthlyPrice:e.target.value})}/></label>
          <label>Έναρξη<input type="date" value={draft.startsAt||""} onChange={e=>update(module.key,{startsAt:e.target.value})}/></label>
          <label>Λήξη<input type="date" value={draft.endsAt||""} min={draft.startsAt||undefined} onChange={e=>update(module.key,{endsAt:e.target.value})}/></label>
          <label className="wide">Σημειώσεις<input maxLength={500} value={draft.notes||""} onChange={e=>update(module.key,{notes:e.target.value})}/></label>
          <button type="button" onClick={()=>save(module)} disabled={busy===module.key}><Save/>{busy===module.key?"Αποθήκευση…":"Αποθήκευση"}</button>
        </div>
        {module.key==="CLAUDE_CONNECTOR"&&<ClaudeStoreControls base={base} request={request} moduleActive={Boolean(module.effectiveActive)}/>}
      </article>})}
    </div>}
  </section></div>;
}
