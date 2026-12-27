import React from "react";
import {CheckCircle2,TriangleAlert} from "lucide-react";
import {formatWorkforceMoney as money} from "./workforce-v2-ui-utils.js";

const day=value=>new Date(value).toLocaleDateString("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit"});
const TEXT={
  OVERPAID:row=>[`${row.employeeName}: έχει πάρει ${money(row.amount)} παραπάνω`,"Έλεγξε τις πληρωμές και τις ώρες του πριν κλείσει ο μήνας."],
  FIXED_FEW_SHIFTS:row=>[`${row.employeeName}: σταθερός μισθός ${money(row.amount)} με ${row.workDays===1?"1 ημέρα":`${row.workDays} ημέρες`} δουλειάς`,"Αν ήρθε ή έφυγε μέσα στον μήνα, βάλε την ημερομηνία από το κουμπί «Αλλαγή» και ο μισθός θα βγει με τις ώρες."],
  OVERTIME_AS_OTHER:row=>[`${row.employeeName}: ${money(row.amount)} στις ${day(row.date)} γράφει «${row.reason}» αλλά δεν είναι υπερωρία`,"Αφαιρείται από τον μισθό του. Αν ήταν υπερωρία, άλλαξε το είδος από το «Σύνδεση εξόδου με μισθοδοσία»."],
  TWO_AT_ONCE:row=>[`${row.employeeName} και ${row.otherName}: μαζί στις ${day(row.date)}`,"Μετρούν ώρες και οι δύο. Αν δούλεψαν και οι δύο, δεν χρειάζεται κάτι."],
  UNLINKED_PAY:row=>[`Έξοδο ${money(row.amount)} στις ${day(row.date)}: «${row.reason||"χωρίς αιτιολογία"}»`,"Μοιάζει με πληρωμή εργαζομένου. Αν είναι, σύνδεσέ το από το «Σύνδεση εξόδου με μισθοδοσία»."]
};

// Advice before the month closes. It never blocks anything.
export default function WorkforcePayrollWarnings({state}){
  if(!state)return null;
  if(state.error)return <p className="workforce-payroll-warnings" role="status">Ο έλεγχος μήνα δεν φορτώθηκε: {state.error}. Τα ποσά του πίνακα ισχύουν κανονικά.</p>;
  if(!state.items)return <p className="workforce-payroll-warnings" role="status">Έλεγχος μήνα…</p>;
  const rows=state.items.filter(row=>TEXT[row.code]);
  if(!rows.length)return <p className="workforce-payroll-warnings ok" role="status"><CheckCircle2/> Έλεγχος μήνα: δεν βρέθηκε κάτι να δεις.</p>;
  return <section className="workforce-payroll-warnings" aria-label="Έλεγχος μήνα"><b><TriangleAlert/> Έλεγχος μήνα: {rows.length===1?"1 σημείο":`${rows.length} σημεία`} να δεις</b><ul>{rows.map((row,index)=>{const [title,help]=TEXT[row.code](row);return <li key={index}><strong>{title}</strong><span>{help}</span></li>})}</ul></section>;
}
