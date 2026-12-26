import React from "react";
import "./rbs-departments.css";

const RATES=[0,3,4,6,9,13,17,24];
export const emptyDepartments={rows:[],added:[],confirmed:false};
export const departmentsForm=state=>({rows:(state?.rows||[]).map(row=>({...row,number:row.number??""})),added:[],confirmed:false});
const toNumber=value=>value===""||value===null?null:Number(value);
export const departmentsBody=form=>({confirmed:form.confirmed,rows:form.rows.map(({id,number,vatRate})=>({id,number:toNumber(number),vatRate})),added:form.added.map(({number,name,vatRate})=>({number:toNumber(number),name:name.trim(),vatRate:Number(vatRate)}))});

// The register departments of this store, exactly as they are programmed on the RBS.
export default function RbsDepartments({state,form,onChange}){
  if(!state)return null;
  if(state.fixed)return <section className="rbs-departments"><h5>Τμήματα ταμειακής</h5><p>Τα τμήματα αυτού του καταστήματος είναι ήδη ρυθμισμένα και δεν αλλάζουν από εδώ.</p>
    <table><thead><tr><th>Αριθμός</th><th>Τμήμα</th><th>ΦΠΑ</th></tr></thead><tbody>{state.rows.map(row=><tr key={row.id}><td>{row.number??"—"}</td><td>{row.name}</td><td>{row.vatRate}%</td></tr>)}</tbody></table></section>;
  const locked=Boolean(state.sharedWith),set=(list,index,key,value)=>onChange({...form,confirmed:false,[list]:form[list].map((row,i)=>i===index?{...row,[key]:value}:row)});
  const box=(list,index,row)=><input aria-label={`Αριθμός τμήματος ${row.name||"νέο"}`} value={row.number} onChange={e=>set(list,index,"number",e.target.value.replace(/\D/g,"").slice(0,2))} inputMode="numeric" maxLength={2} disabled={locked}/>;
  return <section className="rbs-departments"><h5>Τμήματα ταμειακής</h5>
    <p>Βάλε τον αριθμό που έχει κάθε τμήμα στα πλήκτρα της ταμειακής. Τον αριθμό τον δίνει ο τεχνικός της RBS· η απόδειξη δεν τον γράφει.</p>
    {locked&&<p>Τα τμήματα είναι κοινά με το κατάστημα «{state.sharedWith}», που έχει ήδη ταμειακή. Εδώ μόνο τα επιβεβαιώνεις.</p>}
    <table><thead><tr><th>Αριθμός</th><th>Τμήμα</th><th>ΦΠΑ</th><th>Είδη</th></tr></thead><tbody>
      {form.rows.map((row,index)=><tr key={row.id}><td>{box("rows",index,row)}</td><td>{row.name}</td><td>{row.vatRate}%</td><td>{row.products}{row.otherVat>0&&<b className="rbs-departments-warning"> · {row.otherVat} με άλλο ΦΠΑ</b>}</td></tr>)}
      {form.added.map((row,index)=><tr key={"new-"+index}><td>{box("added",index,row)}</td><td><input aria-label="Όνομα νέου τμήματος" value={row.name} maxLength={80} onChange={e=>set("added",index,"name",e.target.value)} required/></td><td><select aria-label="ΦΠΑ νέου τμήματος" value={row.vatRate} onChange={e=>set("added",index,"vatRate",e.target.value)} required><option value="">ΦΠΑ</option>{RATES.map(rate=><option key={rate} value={rate}>{rate}%</option>)}</select></td><td><button type="button" onClick={()=>onChange({...form,confirmed:false,added:form.added.filter((_,i)=>i!==index)})}>Αφαίρεση</button></td></tr>)}
    </tbody></table>
    {!locked&&<button type="button" onClick={()=>onChange({...form,confirmed:false,added:[...form.added,{number:"",name:"",vatRate:""}]})}>+ Τμήμα</button>}
    {state.productsWithoutDepartment>0&&<p className="rbs-departments-warning">{state.productsWithoutDepartment} ενεργά είδη δεν έχουν Τμήμα ΦΠΑ και δεν θα βγάζουν απόδειξη. Διορθώνονται στο BackOffice, στα Τμήματα ΦΠΑ.</p>}
    {form.rows.some(row=>row.otherVat>0)&&<p className="rbs-departments-warning">Τα είδη με άλλο ΦΠΑ από το τμήμα τους δεν θα βγάζουν απόδειξη, μέχρι να διορθωθούν στο BackOffice.</p>}
    <label><input type="checkbox" checked={form.confirmed} onChange={e=>onChange({...form,confirmed:e.target.checked})} required/> Επιβεβαίωσα με τον τεχνικό ότι οι αριθμοί και ο ΦΠΑ είναι ίδιοι με της ταμειακής.</label>
  </section>;
}
