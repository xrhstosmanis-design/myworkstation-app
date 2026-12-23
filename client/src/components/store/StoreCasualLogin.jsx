import React,{useState} from "react";

// One shift under the person's own name. The PIN ends when that shift closes.
export default function StoreCasualLogin({api,storeId,terminalToken,onLogin,onCancel}){
  const [form,setForm]=useState({fullName:"",phone:"",pin:"",repeat:""}),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const set=(key,value)=>setForm(current=>({...current,[key]:value}));
  const submit=async event=>{
    event.preventDefault();
    if(busy)return;
    if(form.pin!==form.repeat)return setError("Τα δύο PIN δεν είναι ίδια.");
    setBusy(true);setError("");
    try{onLogin(await api("/api/operators/login/casual",{method:"POST",body:JSON.stringify({storeId,terminalToken,fullName:form.fullName.trim(),phone:form.phone.trim(),pin:form.pin})}))}
    catch(failure){setError(failure.message);setBusy(false)}
  };
  return <><form onSubmit={submit} aria-label="Έκτακτη βάρδια">
    <p>Γράψε τα δικά σου στοιχεία. Αν έχεις ξανάρθει, βάλε το ίδιο όνομα και κινητό.</p>
    {error&&<div className="operator-login-error" role="alert">{error}</div>}
    <label>Όνομα και επώνυμο<input value={form.fullName} maxLength="80" autoComplete="off" onChange={event=>set("fullName",event.target.value)} required/></label>
    <label>Κινητό<input type="tel" inputMode="tel" value={form.phone} maxLength="20" autoComplete="off" onChange={event=>set("phone",event.target.value)} required/></label>
    <label>Διάλεξε PIN (4–8 αριθμοί)<input type="password" inputMode="numeric" autoComplete="off" maxLength="8" value={form.pin} onChange={event=>set("pin",event.target.value.replace(/\D/g,""))} required/></label>
    <label>Ξανά το PIN<input type="password" inputMode="numeric" autoComplete="off" maxLength="8" value={form.repeat} onChange={event=>set("repeat",event.target.value.replace(/\D/g,""))} required/></label>
    <button disabled={busy||form.fullName.trim().length<5||form.phone.trim().length<10||form.pin.length<4||form.repeat.length<4}>{busy?"Έλεγχος…":"Έναρξη έκτακτης βάρδιας"}</button>
    <small className="operator-login-note">Το PIN ισχύει μόνο για αυτή τη βάρδια. Ο ιδιοκτήτης ενημερώνεται με email.</small>
  </form><button type="button" className="shift-logout" onClick={onCancel} disabled={busy}>Επιστροφή</button></>;
}
