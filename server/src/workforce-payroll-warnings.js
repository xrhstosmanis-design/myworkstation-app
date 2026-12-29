import {overtimeInText} from "../../shared/payroll-overtime-text.mjs";
import {isExtraPay} from "./workforce-v2-payroll.js";

// Points a person should look at before closing a month. Pure and advisory: nothing here changes
// an amount or blocks a payment.
const HOUR=3600000,DAY=86400000;
const plain=value=>String(value||"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/Σ|ς/g,"Σ");
const words=value=>plain(value).split(/[^\p{L}]+/u).filter(Boolean);
const PAY_WORDS=/ΜΙΣΘ|ΥΠΕΡΩΡ|ΠΡΟΚΑΤΑΒΟΛΗ ΜΙΣ|ΕΝΑΝΤΙ ?ΜΙΣ|ΗΜΕΡΟΜΙΣΘ|(?:^|[^\p{L}])ΡΕΠΟ(?:$|[^\p{L}])|\d\s*ΩΡΟ(?:$|[^\p{L}])/u;

export const paymentReason=note=>{const text=String(note||""),at=text.lastIndexOf("Αιτιολογία:");return at<0?"":text.slice(at+11).trim()};
export const expenseReason=description=>String(description||"").replace(/^[\s\S]*αναλαμβάνω την ευθύνη της καταχώρισης\.\s*/,"").replace(/^Άλλο έξοδο —\s*/,"").trim();

// A till expense that is only a person's name, or speaks about pay. «ταξι ντινος» is neither.
export function looksLikePay(description,employeeNames){
  const text=expenseReason(description);
  if(PAY_WORDS.test(plain(text)))return true;
  const said=words(text),names=employeeNames.flatMap(words).filter(name=>name.length>=4);
  return said.length>0&&said.every(word=>names.some(name=>name===word||word.length>=4&&name.startsWith(word)));
}

// Two people at once is a question only in a store that normally works with one.
export function unusualOverlaps(sessions,minimum=HOUR){
  const rows=sessions.filter(row=>row.endedAt).map(row=>({...row,start:new Date(row.startedAt).getTime(),end:new Date(row.endedAt).getTime()})).sort((a,b)=>a.start-b.start),pairs=[];
  for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length&&rows[j].start<rows[i].end;j++){
    if(rows[i].employeeId===rows[j].employeeId)continue;
    const shared=Math.min(rows[i].end,rows[j].end)-rows[j].start;
    if(shared>=minimum)pairs.push({first:rows[i],second:rows[j],from:rows[j].start});
  }
  return pairs.length<=3&&pairs.length*10<=rows.length?pairs:[];
}

export function payrollWarnings({entries,sessions=[],payments=[],unlinked=[],everWorked=new Set(),from,to,now=new Date()}){
  const warnings=[],names=new Map(entries.map(row=>[row.employeeId,row.employeeName]));
  for(const row of entries){
    if(row.balanceAmount!==null&&row.balanceAmount<-0.009)warnings.push({code:"OVERPAID",employeeId:row.employeeId,employeeName:row.employeeName,amount:Number((-row.balanceAmount).toFixed(2))});
    if(row.paymentType!=="FIXED_MONTHLY"||row.payParts||!everWorked.has(row.employeeId))continue;
    // Five days a week, counted only up to today while the month is still running.
    const days=Math.max(0,(Math.min(new Date(to).getTime(),new Date(now).getTime())-new Date(from).getTime())/DAY),expected=days*5/7;
    if(expected>=5&&row.workDays<expected*0.4)warnings.push({code:"FIXED_FEW_SHIFTS",employeeId:row.employeeId,employeeName:row.employeeName,workDays:row.workDays,amount:row.grossAmount});
  }
  const types=new Map(entries.map(row=>[row.employeeId,row.paymentType]));
  for(const item of payments){
    const type=types.get(item.employeeId);
    if(item.reversed||item.paymentType==="OVERTIME"||!isExtraPay(type,"OVERTIME")||!overtimeInText(paymentReason(item.note)))continue;
    warnings.push({code:"OVERTIME_AS_OTHER",employeeId:item.employeeId,employeeName:names.get(item.employeeId)||"",amount:Number(item.amount),date:item.paymentDate,reason:paymentReason(item.note).slice(0,120)});
  }
  for(const pair of unusualOverlaps(sessions))warnings.push({code:"TWO_AT_ONCE",employeeName:names.get(pair.first.employeeId)||"",otherName:names.get(pair.second.employeeId)||"",date:new Date(pair.from).toISOString()});
  for(const item of unlinked)warnings.push({code:"UNLINKED_PAY",amount:Number(item.amount),date:item.occurredAt,reason:expenseReason(item.description).slice(0,120)});
  return warnings;
}
