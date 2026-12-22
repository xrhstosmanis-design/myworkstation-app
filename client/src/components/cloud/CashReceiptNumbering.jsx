import React from "react";

const money=value=>new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"}).format(Number(value||0));
const time=value=>value?new Date(value).toLocaleString("el-GR",{timeZone:"Europe/Athens",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}):"—";

export default function CashReceiptNumbering({numbering}){
  if(!numbering?.available)return null;
  const {days=[],missing=0,unverified}=numbering;
  return <section className={`cash-history ${missing?"needs-review":"agreement"}`} aria-label="Αρίθμηση αποδείξεων ταμειακής">
    <h4>Αρίθμηση αποδείξεων ταμειακής</h4>
    <p>{missing?`Λείπουν ${missing} αριθμοί απόδειξης από το POS. Μπορεί να είναι κάρτα που δεν ολοκληρώθηκε ή απόδειξη που κόπηκε απευθείας στην ταμειακή. Σύγκρινε με το Ζ.`:"Δεν υπάρχει κενό στην αρίθμηση των αποδείξεων."}</p>
    <ul>{days.map(day=><li key={`${day.serialNumber}-${day.dayId}`}>
      <b>Ημέρα ταμειακής {day.dayId}</b> · {time(day.firstAt)} → {time(day.lastAt)} · {day.receipts} αποδείξεις POS, {money(day.total)} · <b className={day.missing?"cash-negative":"cash-positive"}>λείπουν {day.missing}</b>
      {day.gaps.length>0&&<ul>{day.gaps.map(gap=><li key={gap.from}>Νο {gap.from===gap.to?gap.from:`${gap.from}–${gap.to}`}: από {time(gap.after)} έως {time(gap.before)}</li>)}</ul>}
    </li>)}</ul>
    {unverified?.withSale?.count>0&&<p>Πωλήσεις χωρίς επιβεβαιωμένο αριθμό: {unverified.withSale.count} ({money(unverified.withSale.total)}).</p>}
    {unverified?.withoutSale?.count>0&&<p>Προσπάθειες που δεν έγιναν πώληση: {unverified.withoutSale.count} ({money(unverified.withoutSale.total)}).</p>}
  </section>;
}
