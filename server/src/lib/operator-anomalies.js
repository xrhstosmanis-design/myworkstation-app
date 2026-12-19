// Ασυνήθιστες κινήσεις χειριστών (module OPERATOR_ANOMALIES).
// Καθαρός υπολογισμός πάνω σε ήδη συγκεντρωμένα στοιχεία του PosSaleActionAudit.
// Οι ενδείξεις είναι για ανθρώπινο έλεγχο· δεν αποτελούν συμπέρασμα για τον χειριστή.

import {greeceDateInput} from "../../../shared/greece-time.mjs";

export const OPERATOR_ANOMALY_MAX_RANGE_DAYS=92;
const dayMs=86400000;
const addDays=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*dayMs).toISOString().slice(0,10);

export function resolveAnomalyRange({from,to},now=new Date()){
  const end=to||greeceDateInput(now);
  const start=from||addDays(end,-6);
  if(!Number.isFinite(Date.parse(`${start}T00:00:00Z`))||!Number.isFinite(Date.parse(`${end}T00:00:00Z`)))return {error:"Μη έγκυρη ημερομηνία."};
  if(start>end)return {error:"Η αρχή της περιόδου δεν μπορεί να είναι μετά το τέλος."};
  const days=Math.round((Date.parse(`${end}T00:00:00Z`)-Date.parse(`${start}T00:00:00Z`))/dayMs)+1;
  if(days>OPERATOR_ANOMALY_MAX_RANGE_DAYS)return {error:`Η περίοδος μπορεί να είναι έως ${OPERATOR_ANOMALY_MAX_RANGE_DAYS} ημέρες.`};
  return {from:start,to:end,days};
}


export const OPERATOR_ANOMALY_CATEGORIES=Object.freeze([
  // Αφαιρέσεις ειδών και ακυρώσεις καλαθιού κρίνονται μαζί: κάποιοι χειριστές
  // ακυρώνουν όλο το καλάθι αντί να αφαιρούν είδος, και αυτό είναι συνήθεια, όχι απόκλιση.
  {key:"voids",label:"Αφαιρέσεις και ακυρώσεις καλαθιού"},
  {key:"priceDowns",label:"Μειώσεις τιμής στο POS"},
  {key:"returns",label:"Επιστροφές"}
]);

export const OPERATOR_ANOMALY_DEFAULTS=Object.freeze({ratio:2,minCount:5,minItems:30});

const num=value=>{const n=Number(value);return Number.isFinite(n)?n:0};
const round2=value=>Math.round(num(value)*100)/100;
const rate=(count,items)=>items>0?round2(count*100/items):null;
const fmt=value=>num(value).toLocaleString("el-GR",{minimumFractionDigits:1,maximumFractionDigits:1});

function normalizeRow(row){
  const out={
    operatorId:row.operatorId||null,
    operatorName:String(row.operatorName||"").trim()||"Χωρίς όνομα χειριστή",
    items:Math.max(0,Math.trunc(num(row.items))),
    discounts:Math.max(0,Math.trunc(num(row.discounts)))
  };
  const part=key=>({count:Math.max(0,Math.trunc(num(row[`${key}Count`]))),value:round2(Math.max(0,num(row[`${key}Value`])))});
  out.removals=part("removals");out.cancels=part("cancels");
  out.voids={count:out.removals.count+out.cancels.count,value:round2(out.removals.value+out.cancels.value)};
  out.priceDowns=part("priceDowns");out.returns=part("returns");
  return out;
}

// rows: [{operatorId,operatorName,items,removalsCount,removalsValue,cancelsCount,...}]
export function buildOperatorAnomalies(rawRows=[],options={}){
  const opts={...OPERATOR_ANOMALY_DEFAULTS,...options};
  const rows=rawRows.map(normalizeRow);
  const totals={items:0,discounts:0};
  for(const {key} of OPERATOR_ANOMALY_CATEGORIES)totals[key]={count:0,value:0};
  for(const row of rows){
    totals.items+=row.items;totals.discounts+=row.discounts;
    for(const {key} of OPERATOR_ANOMALY_CATEGORIES){totals[key].count+=row[key].count;totals[key].value=round2(totals[key].value+row[key].value)}
  }
  const operators=rows.map(row=>{
    const flags=[];
    const metrics={};
    for(const {key,label} of OPERATOR_ANOMALY_CATEGORIES){
      const own=row[key];
      const othersItems=totals.items-row.items,othersCount=totals[key].count-own.count;
      const ownRate=rate(own.count,row.items),othersRate=rate(othersCount,othersItems);
      metrics[key]={...own,ratePer100:ownRate,othersRatePer100:othersRate};
      // Σύγκριση μόνο όταν υπάρχει αρκετή δραστηριότητα και για τον χειριστή και για τους υπόλοιπους.
      if(own.count<opts.minCount||row.items<opts.minItems||othersItems<opts.minItems||ownRate==null)continue;
      const exceeds=othersRate===0?true:ownRate>=othersRate*opts.ratio;
      if(!exceeds)continue;
      flags.push({
        category:key,
        label,
        count:own.count,
        value:own.value,
        ratePer100:ownRate,
        othersRatePer100:othersRate,
        times:othersRate>0?round2(ownRate/othersRate):null,
        text:othersRate>0
          ?`${label}: ${fmt(ownRate)} ανά 100 είδη (${own.count}, ${own.value.toLocaleString("el-GR",{style:"currency",currency:"EUR"})}) έναντι ${fmt(othersRate)} για τους υπόλοιπους χειριστές.`
          :`${label}: ${own.count} κινήσεις (${own.value.toLocaleString("el-GR",{style:"currency",currency:"EUR"})}) ενώ οι υπόλοιποι χειριστές δεν έχουν καμία.`
      });
    }
    metrics.voids.removals=row.removals;metrics.voids.cancels=row.cancels;
    return {operatorId:row.operatorId,operatorName:row.operatorName,items:row.items,discounts:row.discounts,metrics,flags,needsReview:flags.length>0};
  });
  operators.sort((a,b)=>b.flags.length-a.flags.length||b.items-a.items||a.operatorName.localeCompare(b.operatorName,"el"));
  return {
    options:opts,
    totals,
    operators,
    flaggedCount:operators.filter(row=>row.needsReview).length,
    comparable:rows.filter(row=>row.items>=opts.minItems).length>=2,
    notice:"Οι ενδείξεις δείχνουν τι αξίζει να ελεγχθεί. Δεν αποδεικνύουν λάθος ή παράβαση· επιβεβαιώνονται με το Audit, την κάμερα ή τον ίδιο τον χειριστή."
  };
}
