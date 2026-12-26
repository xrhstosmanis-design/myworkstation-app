// Finds overtime in the free-text reason of a payroll payment, in Greek or Latin letters.
// «8ωρο» is a normal shift and does not count.
const plain=value=>String(value||"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase();
const HOURS=/(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:(?:ΚΑΙ|KAI|&)?\s*(ΜΙΣ[ΗΥ]|MIS[HIY]))?\s*(?:ΩΡΕΣ|ΩΡΑ(?!Ρ)|ΟΡΕΣ|WRES|WRA|ORES|HOURS?)/;
export function overtimeInText(value){
  const text=plain(value),match=HOURS.exec(text);
  if(!match&&!/ΥΠΕΡΩΡ|ΥΠΕΡΟΡ|[YI]PER[WO]R|OVERTIME/.test(text))return null;
  const hours=match?Number(match[1].replace(",","."))+(match[2]?0.5:0):0;
  return {hours:hours>0&&hours<=24?hours:null};
}
