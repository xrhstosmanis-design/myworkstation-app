import React from "react";
import ChatStaffInvitation from "./ChatStaffInvitation.jsx";
import {Activity,AlertTriangle,Eye,Pencil,Power,Printer,Send,ShieldCheck} from "lucide-react";
import WorkforceV2EmployeePerformance from "./WorkforceV2EmployeePerformance.jsx";
import WorkforceAccessCard from "./WorkforceAccessCard.jsx";
import {formatWorkforceMoney} from "./workforce-v2-ui-utils.js";
import {openWorkforceCardPrint} from "./workforce-card-print.js";

export default function WorkforceV2EmployeeTab({manager,store,readOnly=false,onSelectEmployee,selectedEmployee,onPrintEmployee,printing}){
  const [performanceEmployee,setPerformanceEmployee]=React.useState(null);
  const [accessEmployeeId,setAccessEmployeeId]=React.useState(null);
  const [cardBusy,setCardBusy]=React.useState(""),[cardError,setCardError]=React.useState(""),[invite,setInvite]=React.useState(null),[copyDone,setCopyDone]=React.useState(false);
  const {data,form,setForm,editingId,busy,activeRoles,roleMap,resetEmployee,setField,chooseBaseStore,toggleStore,toggleRole,editEmployee,previewEmployee,changeEmployeeStatus}=manager;
  const canManageAccess=data.capabilities?.posSupplierComparisonManagement||data.capabilities?.backofficeStaffManagement;
  const accessEmployee=canManageAccess&&data.employees.find(employee=>employee.id===accessEmployeeId&&employee.active);
  const selectedStoreIds=new Set(readOnly?[]:form.storeIds);
  const printableEmployees=data.employees.filter(employee=>employee.active&&employee.baseStoreId===store.id);
  const printCards=async (employees,busyKey)=>{
    if(readOnly)return;
    setCardBusy(busyKey);setCardError("");
    try{await openWorkforceCardPrint({request:manager.request,base:`/api/platform/store-modules/companies/${data.company.id}/stores/${store.id}/workforce-v2`,employees})}
    catch(error){setCardError(error.message)}finally{setCardBusy("")}
  };
  const shareApp=async employee=>{
    if(readOnly)return;
    setCardBusy(employee.id);setCardError("");
    try{
      const payload=await manager.request(`/api/platform/store-modules/companies/${data.company.id}/stores/${store.id}/workforce-v2/employees/${employee.id}/work-card`,{method:"POST"});
      const url=new URL(payload.mobileUrl,window.location.origin).href;
      const text=`${employee.fullName} — άνοιξε το MyWorkStation και συνδέσου με το προσωπικό σου PIN.`;
      setCopyDone(false);setInvite({employee,text,url,message:`${text} ${url}`});
    }catch(error){if(error?.name!=="AbortError")setCardError(error.message)}finally{setCardBusy("")}
  };
  const copyInvite=async()=>{if(!invite)return;try{await navigator.clipboard.writeText(invite.message);setCopyDone(true)}catch{setCardError("Δεν μπόρεσα να αντιγράψω τον σύνδεσμο. Επίλεξέ τον χειροκίνητα.")}};
  const encodedMessage=invite?encodeURIComponent(invite.message):"";
  const nativeShare=async()=>{if(!invite||!navigator.share)return;try{await navigator.share({title:"MyWorkStation · Η κάρτα μου",text:invite.text,url:invite.url})}catch(error){if(error?.name!=="AbortError")setCardError(error.message)}};
  if(!readOnly&&performanceEmployee)return <WorkforceV2EmployeePerformance employee={performanceEmployee} base={`/api/platform/store-modules/companies/${manager.data.company.id}/stores/${store.id}/workforce-v2`} request={manager.request} onClose={()=>setPerformanceEmployee(null)}/>;
  return <>
    {!readOnly&&accessEmployee&&<WorkforceAccessCard key={accessEmployee.id} employee={accessEmployee} stores={data.stores}
      currentStoreId={store.id} request={manager.request} capabilities={data.capabilities} onClose={()=>setAccessEmployeeId(null)}/>}
    {!readOnly&&invite&&<div className="platform-modal" role="dialog" aria-modal="true"><section className="platform-security-dialog" style={{width:"min(620px,94vw)"}}><h2>Αποστολή εφαρμογής</h2><p><b>{invite.employee.fullName}</b></p><p>Στείλε αυτόν τον προσωπικό σύνδεσμο στον εργαζόμενο. Θα συνδεθεί με το δικό του PIN και θα βλέπει μόνο «Η κάρτα μου».</p><input readOnly value={invite.url} onFocus={e=>e.currentTarget.select()} style={{width:"100%"}}/><div style={{display:"flex",gap:10,flexWrap:"wrap",marginTop:16}}><button type="button" onClick={copyInvite}>{copyDone?"✓ Αντιγράφηκε":"Αντιγραφή συνδέσμου"}</button><a className="secondary" href={`https://wa.me/?text=${encodedMessage}`} target="_blank" rel="noreferrer">WhatsApp</a><a className="secondary" href={`viber://forward?text=${encodedMessage}`}>Viber</a>{navigator.share&&<button type="button" className="secondary" onClick={nativeShare}>Κοινοποίηση</button>}<button type="button" className="secondary" onClick={()=>setInvite(null)}>Κλείσιμο</button></div></section></div>}<div className={readOnly?"workforce-read-only":"workforce-two-column"}>
    {!readOnly&&<section className="workforce-editor-card">
      <div className="workforce-card-title"><div><h4>{editingId?"Επεξεργασία εργαζομένου":"Νέος εργαζόμενος"}</h4><p>Η αποθήκευση γίνεται μόνο αφού εμφανιστεί και εγκριθεί η προεπισκόπηση.</p></div>{editingId&&<button className="secondary" onClick={resetEmployee}>Νέα καρτέλα</button>}</div>
      <div className="workforce-form-grid">
        <label className="span-2">Ονοματεπώνυμο<input value={form.fullName} onChange={e=>setField("fullName",e.target.value)} placeholder="π.χ. Αθηνά Μάρκου"/></label>
        <label>Τηλέφωνο<input value={form.phone} onChange={e=>setField("phone",e.target.value)}/></label>
        <label>Email<input type="email" value={form.email} onChange={e=>setField("email",e.target.value)}/></label>
        <label>PIN χειριστή <input type="password" inputMode="numeric" autoComplete="new-password" maxLength="8" value={form.pin} onChange={e=>setField("pin",e.target.value.replace(/\D/g,""))} placeholder={editingId?"Κενό = διατήρηση PIN":"4–8 ψηφία"}/><small>Δεν εμφανίζεται ούτε αποθηκεύεται σε απλή μορφή.</small></label>
        <label>Κατάστημα βάσης<select value={form.baseStoreId} onChange={e=>chooseBaseStore(e.target.value)}>{data.stores.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label>Τύπος πληρωμής<select value={form.paymentType} onChange={e=>setField("paymentType",e.target.value)}><option value="UNSET">Δεν έχει οριστεί</option><option value="HOURLY">Ανά ώρα</option><option value="DAILY">Ημερομίσθιο</option><option value="FIXED_MONTHLY">Σταθερό μηνιαίο</option></select></label>
        {form.paymentType==="UNSET"?<p>Η αμοιβή θα συμπληρωθεί πριν από τη μισθοδοσία.</p>:form.paymentType==="HOURLY"?<label>Ωρομίσθιο<input type="number" min="0" step="0.01" value={form.hourlyRate} onChange={e=>setField("hourlyRate",e.target.value)}/></label>:form.paymentType==="DAILY"?<label>Ημερομίσθιο<input type="number" min="0" step="0.01" value={form.dailyRate} onChange={e=>setField("dailyRate",e.target.value)}/></label>:<label>Μηνιαίο ποσό<input type="number" min="0" step="0.01" value={form.fixedMonthlyAmount} onChange={e=>setField("fixedMonthlyAmount",e.target.value)}/></label>}
        <label>Ισχύει από<input type="date" value={form.effectiveFrom} onChange={e=>setField("effectiveFrom",e.target.value)}/></label>
        <label>Μέγιστες μέρες<input type="number" min="1" max="7" value={form.maxDaysPerWeek} onChange={e=>setField("maxDaysPerWeek",e.target.value)}/></label>
        <label>Μέγιστες ώρες<input type="number" min="1" max="168" step="0.5" value={form.maxHoursPerWeek} onChange={e=>setField("maxHoursPerWeek",e.target.value)}/></label>
        <label>Ελάχιστα ρεπό<input type="number" min="0" max="6" value={form.minimumDaysOff} onChange={e=>setField("minimumDaysOff",e.target.value)}/></label>
      </div>
      <div className="workforce-choice-block"><b>Διαθεσιμότητα</b><div className="workforce-check-row">
        {[["worksMorning","Πρωί"],["worksAfternoon","Απόγευμα"],["worksNight","Βράδυ"],["worksWeekend","Σαββατοκύριακο"]].map(([key,label])=><label key={key}><input type="checkbox" checked={form[key]} onChange={e=>setField(key,e.target.checked)}/>{label}</label>)}
      </div></div>
      <div className="workforce-choice-block"><b>Ρόλοι / Θέσεις</b>{activeRoles.length?<><div className="workforce-check-row">{activeRoles.map(role=><label key={role.id}><input type="checkbox" checked={form.roleIds.includes(role.id)} onChange={()=>toggleRole(role.id)}/>{role.name}</label>)}</div><label className="workforce-primary-role">Κύριος ρόλος<select value={form.primaryRoleId} onChange={e=>setField("primaryRoleId",e.target.value)}><option value="">Επιλογή</option>{form.roleIds.map(roleId=><option value={roleId} key={roleId}>{roleMap.get(roleId)?.name||roleId}</option>)}</select></label></>:<div className="workforce-inline-warning"><AlertTriangle/> Δημιούργησε πρώτα τουλάχιστον έναν ρόλο.</div>}</div>
      <div className="workforce-choice-block"><label className="workforce-switch"><input type="checkbox" checked={form.canChangeStore} onChange={e=>setForm(current=>({...current,canChangeStore:e.target.checked,storeIds:e.target.checked?current.storeIds:[current.baseStoreId]}))}/>Μπορεί να εργάζεται σε πολλά καταστήματα</label><div className="workforce-store-grid">{data.stores.map(item=><label className={item.id===form.baseStoreId?"base":""} key={item.id}><input type="checkbox" checked={selectedStoreIds.has(item.id)||item.id===form.baseStoreId} disabled={item.id===form.baseStoreId||!form.canChangeStore} onChange={()=>toggleStore(item.id)}/><span>{item.name}{item.id===form.baseStoreId&&<small>Κατάστημα βάσης</small>}</span></label>)}</div></div>
      <label className="workforce-notes">Σημειώσεις<textarea rows="3" value={form.notes} onChange={e=>setField("notes",e.target.value)}/></label>
      <button onClick={previewEmployee} disabled={Boolean(busy)||!activeRoles.length}><Eye/> Προεπισκόπηση πριν την αποθήκευση</button>
    </section>}

    <section className="workforce-list-card">
      <div className="workforce-card-title"><div><h4>Εργαζόμενοι Workforce v2</h4><p>Εμφανίζονται όσοι έχουν βάση ή ενεργή πρόσβαση στο «{store.name}».</p></div>
        {!readOnly&&<button type="button" className="secondary" disabled={Boolean(cardBusy)||!printableEmployees.length}
          onClick={()=>printCards(printableEmployees,"all")}><Printer/> {cardBusy==="all"?"Προετοιμασία…":"Εκτύπωση όλων των καρτών"}</button>}
      </div>
      {cardError&&<div className="workforce-inline-warning"><AlertTriangle/> {cardError}</div>}
      <div className="workforce-employee-list">{data.employees.length?data.employees.map(employee=><article className={!employee.active?"inactive":""} key={employee.id}>
        <div className="workforce-employee-main"><div><b>{employee.fullName}</b><span>{employee.primaryRole?.name||"Χωρίς κύριο ρόλο"} · {readOnly?store.name:employee.baseStoreName||"Χωρίς κατάστημα βάσης"}</span></div><em>{employee.active?"Ενεργός":"Ανενεργός"}</em></div>
        <div className="workforce-employee-meta">{!readOnly&&<span>{employee.paymentType==="UNSET"?"Αμοιβή: δεν έχει οριστεί":employee.paymentType==="HOURLY"?`Ωρομίσθιο ${formatWorkforceMoney(employee.currentHourlyRate?.hourlyRate)}`:employee.paymentType==="DAILY"?`Ημερομίσθιο ${formatWorkforceMoney(employee.dailyRate)}`:`Σταθερό ${formatWorkforceMoney(employee.fixedMonthlyAmount)}`}</span>}<span>{employee.maxDaysPerWeek} μέρες · {employee.maxHoursPerWeek} ώρες</span>{!readOnly&&<span>{employee.storeAccess.filter(access=>access.active).length} καταστήματα</span>}</div>
        {readOnly?<div className="workforce-row-actions"><button type="button" className="secondary" onClick={()=>onSelectEmployee(employee)} disabled={Boolean(busy)}><Eye/> Προβολή καρτέλας</button>{onPrintEmployee&&employee.cardPrintable&&<button type="button" className="secondary" disabled={printing} onClick={()=>onPrintEmployee(employee)}><Printer/> Εκτύπωση κάρτας</button>}</div>:<div className="workforce-row-actions">{data.capabilities?.chatInvitations&&<ChatStaffInvitation key={`${data.company.id}:${store.id}:${employee.id}`} request={manager.request} companyId={data.company.id} store={store} employee={employee}/>}<button className="secondary" onClick={()=>setPerformanceEmployee(employee)}><Activity/> Απόδοση & Ταμεία</button><button className="secondary" onClick={()=>printCards([employee],employee.id)} disabled={Boolean(cardBusy)||!employee.active||employee.baseStoreId!==store.id}><Printer/> {cardBusy===employee.id?"Προετοιμασία…":"Εκτύπωση κάρτας"}</button><button className="secondary" onClick={()=>shareApp(employee)} disabled={Boolean(cardBusy)||!employee.active||employee.baseStoreId!==store.id}><Send/> Αποστολή εφαρμογής</button>{canManageAccess&&employee.active&&<button className="secondary" onClick={()=>setAccessEmployeeId(employee.id)}><ShieldCheck/> Δικαιώματα</button>}<button className="secondary" onClick={()=>editEmployee(employee)}><Pencil/> Επεξεργασία</button><button className="secondary" onClick={()=>changeEmployeeStatus(employee)} disabled={Boolean(busy)}><Power/> {employee.active?"Απενεργοποίηση":"Ενεργοποίηση"}</button></div>}
        {readOnly&&selectedEmployee?.id===employee.id&&<dl className="workforce-employee-detail"><dt>Τηλέφωνο</dt><dd>{selectedEmployee.phone||"—"}</dd><dt>Email</dt><dd>{selectedEmployee.email||"—"}</dd><dt>Διαθεσιμότητα</dt><dd>{[["worksMorning","Πρωί"],["worksAfternoon","Απόγευμα"],["worksNight","Βράδυ"],["worksWeekend","Σαββατοκύριακο"]].filter(([key])=>selectedEmployee[key]).map(([,label])=>label).join(" · ")||"—"}</dd><dt>Ελάχιστα ρεπό</dt><dd>{selectedEmployee.minimumDaysOff??"—"}</dd></dl>}
      </article>):<div className="platform-empty">Δεν υπάρχουν ακόμη εργαζόμενοι στη νέα βάση.</div>}</div>
    </section>
  </div></>;
}
