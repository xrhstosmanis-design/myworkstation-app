const header = 'Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 M.M (2) Μονάδα μέτρησης EN Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Εκπτ . 2 % Εκπτ . 2 Εκπτ . 3 % Εκπτ . 3 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό'.split(' ');
// Some Impact templates (e.g. DN GOODS ΠΤ 4182) omit the «Μονάδα μέτρησης EN»
// column: the row then has no H87 unit code and 16 instead of 17 numbers.
const headerWithoutUnitCode = header.filter((_,index)=>index<header.indexOf('Μονάδα')||index>header.indexOf('EN'));
const end = ['Εκπτώσεις','/','Χρεώσεις'];
const vatRates = new Set([0,4,6,9,13,17,24]);
const at = (tokens, offset, pattern) => pattern.every((value,index) => tokens[offset+index] === value);
const moneyPattern = /^-?(?:\d{1,3}(?:\.\d{3})+|\d{1,9}),\d{2}$/;
const amount = value => moneyPattern.test(value || '') ? Number(value.replaceAll('.','').replace(',','')) : NaN;
const cents = value => Math.round(Number(value)*100);
const close = (actual,expected) => Math.abs(actual-expected)<=5;

// The Impact credit layout prints signed discounts. Read the actual net,
// VAT and gross columns, retaining the original signs in the source preview.
export function parseImpactCreditLines(text,pageCount,totals){
  if(typeof text!=='string'||text.length>200000||!Number.isInteger(pageCount)||pageCount<1||pageCount>20)return null;
  const tokens=text.trim().split(/\s+/);
  const withCode=tokens.flatMap((_,index)=>at(tokens,index,header)?[index]:[]);
  const withoutCode=tokens.flatMap((_,index)=>at(tokens,index,headerWithoutUnitCode)?[index]:[]);
  // One template per document: never mix the two layouts.
  if(withCode.length&&withoutCode.length)return null;
  const unitCodeColumn=withCode.length>0;
  const layout=unitCodeColumn?header:headerWithoutUnitCode;
  const headers=unitCodeColumn?withCode:withoutCode;
  if(headers.length!==pageCount)return null;
  const lastEnd=tokens.findIndex((_,index)=>index>headers.at(-1)&&at(tokens,index,end));
  if(lastEnd<0)return null;
  const lines=[];
  for(const [page,start] of headers.entries()){
    const stop=headers[page+1]??lastEnd;
    let offset=start+layout.length;
    const before=lines.length;
    while(offset<stop){
      const code=tokens[offset++];
      // Supplier item codes may carry a letter prefix (e.g. AR20101486).
      // Codes may also end in a letter suffix (0112C).
      if(!/^(?=[A-Z]{0,4}\d)[A-Z]{0,4}\d{1,15}[A-Z]{0,2}$/.test(code)||lines.length>=250)return null;
      const description=[];
      while(offset<stop&&!(moneyPattern.test(tokens[offset])&&tokens[offset+1]==='Τεμάχια')){
        description.push(tokens[offset++]);
        if(description.length>30)return null;
      }
      const width=unitCodeColumn?17:16;
      const row=tokens.slice(offset,offset+width);
      if(!unitCodeColumn)row.splice(4,0,'H87');
      const [qty,unit,secondaryQty,secondaryUnit,unitCode,price,d1,a1,d2,a2,d3,a3,net,discount,vatRate,vat,gross]=row;
      offset+=width;
      const [quantity,secondary,unitCost,netCents,totalDiscount,vatCents,grossCents]=[qty,secondaryQty,price,net,discount,vat,gross].map(amount);
      if(offset>stop||!description.length||description.join(' ').length>250||unit!=='Τεμάχια'
        ||!['Τεμάχια','Κιβώτια','KYTIO'].includes(secondaryUnit)||unitCode!=='H87'
        ||!(quantity>0&&secondary>0&&unitCost>=0&&netCents>=0&&vatCents>=0&&grossCents>=0)
        ||!vatRates.has(Number(vatRate))||!/^\d{1,2}$/.test(vatRate)||grossCents!==netCents+vatCents
        ||![d1,a1,d2,a2,d3,a3].every(value=>moneyPattern.test(value||''))
        ||!close(amount(a1)+amount(a2)+amount(a3),totalDiscount)
        ||!close(Math.round(quantity*unitCost/100)-totalDiscount,netCents)
        ||!close(Math.round(netCents*Number(vatRate)/100),vatCents))return null;
      lines.push({lineNumber:lines.length+1,itemCode:code,description:description.join(' '),
        quantity:quantity/100,unit:'τεμ.',netAmount:netCents/100,vatRate:Number(vatRate),vatAmount:vatCents/100,grossAmount:grossCents/100});
    }
    if(lines.length===before)return null;
  }
  const finish=['Σύνολο','Καθαρού','Ποσού'];
  const footer=tokens.findIndex((_,i)=>i>lastEnd&&at(tokens,i,finish));
  const vatLabel=['Σύνολο','Φ','.','Π','.','Α'];
  const grossLabel=['Συνολική','Αξία'];
  if(footer<0||!at(tokens,footer+4,vatLabel)||!at(tokens,footer+11,grossLabel))return null;
  for(const [key,printed] of [['netAmount',tokens[footer+3]],['vatAmount',tokens[footer+10]],['grossAmount',tokens[footer+13]]]){
    if(amount(printed)!==cents(totals[key])||!close(lines.reduce((sum,line)=>sum+cents(line[key]),0),amount(printed)))return null;
  }
  return {source:'PROVIDER_PDF',lines,totalGross:Number(totals.grossAmount)};
}
