import React,{useState} from "react";
import {formatWorkforceMoney as money} from "./workforce-v2-ui-utils.js";

const day=value=>value.slice(5).split("-").reverse().join("/");
const time=value=>`${Math.floor(value/3600)}:${String(Math.floor(value/60)%60).padStart(2,"0")}`;
const wage=part=>part.paymentType==="HOURLY"?`${money(part.amount)} / ώρα`:part.paymentType==="DAILY"?`${money(part.amount)} / 8 ώρες`:`μισθός ${money(part.amount)}`;
export function payPartText(part,many){
  const how=part.basis==="HOURS"?`${time(part.seconds)} από ${time(part.fullSeconds)} ώρες, ${wage(part)}`:part.basis==="DAYS"?`${part.employedDays} από ${part.monthDays} ημέρες, ${wage(part)}`:part.basis==="SHARE"?`${time(part.seconds)} ώρες, ${wage(part)}`:`${time(part.seconds)} ώρες, ${wage(part)}`;
  return many?`${day(part.from)}–${day(part.to)}: ${how} = ${money(part.gross)}`:how;
}
// How a gross amount was reached, only when the month was not one plain wage.
export default function WorkforcePayParts({parts}){
  return Array.isArray(parts)?parts.map((part,index)=><small className="workforce-payroll-extra" key={index}>{payPartText(part,parts.length>1)}</small>):null;
}

export const holidayPayText=pay=>`Μαζί ${money(pay.amount)} επιπλέον για αργίες: ${pay.days.map(item=>`${day(item.day)} ${time(item.seconds)} ώρες`).join(", ")}`;
export function WorkforceHolidayPay({pay}){return pay?.days?.length?<small className="workforce-payroll-extra">{holidayPayText(pay)}</small>:null}

export function WorkforceWorkDates({name,fixed,span,busy,onSave}){
  const [from,setFrom]=useState(span?.from||""),[to,setTo]=useState(span?.to||""),[reason,setReason]=useState("");
  const wrong=from&&to&&to<from,same=from===(span?.from||"")&&to===(span?.to||"");
  return <form className="workforce-payroll-rate" onSubmit={event=>{event.preventDefault();onSave({from:from||null,to:to||null,reason:reason.trim()})}}><b>Πρόσληψη και αποχώρηση: {name}</b>
    <label>Πρώτη ημέρα<input type="date" value={from} onChange={event=>setFrom(event.target.value)}/></label><label>Τελευταία ημέρα<input type="date" value={to} onChange={event=>setTo(event.target.value)}/></label><label>Αιτιολογία<input required minLength="3" maxLength="300" value={reason} onChange={event=>setReason(event.target.value)}/></label>
    <button type="submit" disabled={busy||wrong||same||reason.trim().length<3}>Αποθήκευση ημερομηνιών</button>
    <small>{wrong?"Η τελευταία ημέρα είναι πριν από την πρώτη.":fixed?"Στον μήνα που ήρθε ή έφυγε, ο σταθερός μισθός βγαίνει με τις ώρες που δούλεψε. Κενό σημαίνει ότι δούλεψε όλο τον μήνα.":"Με αμοιβή ανά ώρα ή ημερομίσθιο το ποσό βγαίνει ήδη από τις ώρες."}</small></form>;
}
