const header = 'Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 M.M (2) Μονάδα μέτρησης EN Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Εκπτ . 2 % Εκπτ . 2 Εκπτ . 3 % Εκπτ . 3 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό'.split(' ');
// Some Impact templates (e.g. DN GOODS ΠΤ 4182) omit the «Μονάδα μέτρησης EN»
// column: the row then has no H87 unit code and 16 instead of 17 numbers.
const headerWithoutUnitCode = header.filter((_,index)=>index<header.indexOf('Μονάδα')||index>header.indexOf('EN'));
// 27/12/2026: other Impact templates (e.g. NATURALS ΠΤ- 838) omit the second unit «M.M (2)»
// column: the row then has the second quantity (0,00) but no second unit name.
const headerWithoutSecondUnit = header.filter((_,index)=>index!==header.indexOf('M.M')&&index!==header.indexOf('(2)'));
// 28/12/2026: GLYKAKI (5ΠΤΔ) prints neither the second quantity nor the unit code: «Ποσότητα M.M. M.M (2) Τιμή».
const headerWithoutSecondQuantity = headerWithoutUnitCode.filter((_,index)=>index!==headerWithoutUnitCode.lastIndexOf('Ποσότητα')&&index!==headerWithoutUnitCode.indexOf('2'));
// 29/12/2026: Softone templates without the second unit and without the unit code (e.g. FLINT ΠΤ 732).
const headerWithoutSecondUnitOrCode = headerWithoutUnitCode.filter((_,index)=>index!==headerWithoutUnitCode.indexOf('M.M')&&index!==headerWithoutUnitCode.indexOf('(2)'));
// 30/12/2026: ΚΑΛΑΜΑΙΑ (1ΠΠΛ 86141) prints only the first discount «Εκπτ . 1 % Έκπτ . 1», without unit code.
const discountTwoThree = ['Εκπτ','.','2','%','Εκπτ','.','2','Εκπτ','.','3','%','Εκπτ','.','3'];
const headerOneDiscount = (()=>{const start=headerWithoutUnitCode.findIndex((_,i)=>discountTwoThree.every((t,k)=>headerWithoutUnitCode[i+k]===t));
  return start<0?null:[...headerWithoutUnitCode.slice(0,start),...headerWithoutUnitCode.slice(start+discountTwoThree.length)]})();
const end = ['Εκπτώσεις','/','Χρεώσεις'];
// 27/12/2026: Impact invoices (1.1, e.g. ΤΙΜ 1261 blu/OLD HOLBORN) print the stock unit as
// «Πακέτο» or «Τεμάχιο» and the second unit also as «Κούτα». The quantity read is always the first one.
// 28/12/2026: also «ST» and «Κυτίο» (ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ ΛΧ), «Display Box» (ΛΕΥΚΑΔΙΤΗΣ) and
// «ΚΙΒΩΤΙΟ»/«ΤΕΜΑΧΙΟ»/«DISPLAY»/«6 ΤΕΜΑΧΙΑ» (ΠΡΑΤΤΕΙΝ).
// 29/12/2026: also «Κιλά» (ΦΕΛΛΑΧΙΔΗΣ ΠΤ 31, VF PLUS ΠΤ 2416/2458, ΤΔΑ 129): the row keeps the kilograms
// and is marked KG, so the draft line stays unmatched until a compatible item is confirmed.
// 30/12/2026: also «TEM» with «KIB» as second unit (ΚΑΛΑΜΑΙΑ).
const primaryUnits = new Set(['Τεμάχια','Τεμάχιο','Πακέτο','ST','Κυτίο','Display Box','ΚΙΒΩΤΙΟ','ΤΕΜΑΧΙΟ','DISPLAY','Κιλά','TEM']);
// 29/12/2026: also «ΔΕΜΑ» (ΠΤ 2431).
const secondaryUnits = new Set(['Τεμάχια','Κιβώτια','KYTIO','Τεμάχιο','Πακέτο','Κούτα','Κυτίο','ΤΕΜΑΧΙΟ','ΚΙΒΩΤΙΟ','ΠΑΚΕΤΟ','Display Box','ΔΕΜΑ','KIB']);
const primaryUnit = unit => primaryUnits.has(unit)||/^\d{1,2} ΤΕΜΑΧΙΑ$/.test(unit||'');
// ΠΡΑΤΤΕΙΝ prints the box quantity with up to 6 decimals (0,642857 ΚΙΒΩΤΙΟ = 9,00 ΤΕΜΑΧΙΟ).
const quantityPattern = /^\d{1,6},\d{2,6}$/;
const quantityValue = value => quantityPattern.test(value || '') ? Number(value.replace(',','.'))*100 : NaN;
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
  const tokens=[];
  for(const token of text.trim().split(/\s+/)){
    const last=tokens.at(-1);
    // pdf.js splits «Display Box» and ΠΡΑΤΤΕΙΝ codes «99-19-012-0» into two items.
    if(last==='Display'&&token==='Box')tokens[tokens.length-1]='Display Box';
    else if(/^\d{1,2}$/.test(last||'')&&token==='ΤΕΜΑΧΙΑ')tokens[tokens.length-1]=last+' '+token;
    else if(/^\d{2}-\d{2}-$/.test(last||'')&&/^\d{3}-\d$/.test(token))tokens[tokens.length-1]=last+token;
    // ΚΑΛΑΜΑΙΑ codes «RAW-J- 6444» and «BM- 042701» are split after the dash.
    else if(/^[A-Z]{2,4}(?:-[A-Z])?-$/.test(last||'')&&/^\d{1,8}$/.test(token))tokens[tokens.length-1]=last+token;
    else tokens.push(token);
  }
  const withCode=tokens.flatMap((_,index)=>at(tokens,index,header)?[index]:[]);
  const withoutCode=tokens.flatMap((_,index)=>at(tokens,index,headerWithoutUnitCode)?[index]:[]);
  const withoutSecondUnit=tokens.flatMap((_,index)=>at(tokens,index,headerWithoutSecondUnit)?[index]:[]);
  const withoutSecondQuantity=tokens.flatMap((_,index)=>at(tokens,index,headerWithoutSecondQuantity)?[index]:[]);
  const withoutSecondUnitOrCode=tokens.flatMap((_,index)=>at(tokens,index,headerWithoutSecondUnitOrCode)?[index]:[]);
  const oneDiscount=headerOneDiscount?tokens.flatMap((_,index)=>at(tokens,index,headerOneDiscount)?[index]:[]):[];
  // One template per document: never mix the layouts.
  if([withCode,withoutCode,withoutSecondUnit,withoutSecondQuantity,withoutSecondUnitOrCode,oneDiscount].filter(found=>found.length).length>1)return null;
  const discountColumns=oneDiscount.length?1:3;
  const secondQuantityColumn=!withoutSecondQuantity.length;
  const unitCodeColumn=!withoutCode.length&&secondQuantityColumn&&!withoutSecondUnitOrCode.length&&!oneDiscount.length;
  const secondUnitColumn=!withoutSecondUnit.length&&!withoutSecondUnitOrCode.length;
  const layout=withCode.length?header:withoutCode.length?headerWithoutUnitCode:withoutSecondUnit.length?headerWithoutSecondUnit
    :withoutSecondQuantity.length?headerWithoutSecondQuantity:withoutSecondUnitOrCode.length?headerWithoutSecondUnitOrCode:headerOneDiscount;
  const headers=withCode.length?withCode:withoutCode.length?withoutCode:withoutSecondUnit.length?withoutSecondUnit
    :withoutSecondQuantity.length?withoutSecondQuantity:withoutSecondUnitOrCode.length?withoutSecondUnitOrCode:oneDiscount;
  // The last page may carry only the totals (e.g. ΤΙΜ 1261), without a repeated table header.
  if(headers.length!==pageCount&&!(pageCount>1&&headers.length===pageCount-1))return null;
  const lastEnd=tokens.findIndex((_,index)=>index>headers.at(-1)&&at(tokens,index,end));
  if(lastEnd<0)return null;
  const lines=[];
  for(const [page,start] of headers.entries()){
    const stop=headers[page+1]??lastEnd;
    let offset=start+layout.length;
    const before=lines.length;
    while(offset<stop){
      let code=tokens[offset++];
      // pdf.js splits «Κ-4055934» (ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ) into «Κ» and «-4055934».
      if(/^[Α-Ω]$/.test(code)&&/^-\d{1,15}$/.test(tokens[offset]||''))code+=tokens[offset++];
      // Supplier item codes may carry a letter prefix (e.g. AR20101486), end in a letter
      // suffix (0112C), carry a Greek prefix (Κ-4055934) or a dot (600.262, NATURALS).
      // GLYKAKI prints «ΓΛ 015» (two items), in either template.
      if(/^[Α-Ω]{2}$/.test(code)&&/^\d{3}$/.test(tokens[offset]||''))code+=' '+tokens[offset++];
      if(!(/^(?=[A-Z]{0,4}\d)[A-Z]{0,4}\d{1,15}[A-Z]{0,2}$/.test(code)||/^[Α-Ω]-\d{1,15}$/.test(code)||/^\d{1,6}(?:\.\d{1,6}){1,2}$/.test(code)
        ||/^\d{2}-\d{2}-\d{3}-\d$/.test(code)||/^[Α-Ω]{2} \d{3}$/.test(code)||/^[A-Z]{2,4}(?:-[A-Z])?-\d{1,8}$/.test(code))
        ||lines.length>=250)return null;
      const description=[];
      while(offset<stop&&!(quantityPattern.test(tokens[offset])&&primaryUnit(tokens[offset+1]))){
        description.push(tokens[offset++]);
        if(description.length>30)return null;
      }
      const width=8+2*discountColumns+Number(secondQuantityColumn)+Number(secondUnitColumn)+Number(unitCodeColumn);
      const row=tokens.slice(offset,offset+width);
      // Fill the missing columns in their printed order: second quantity, second unit, unit code.
      if(!secondQuantityColumn)row.splice(2,0,'');
      if(!secondUnitColumn)row.splice(3,0,'');
      if(!unitCodeColumn)row.splice(4,0,'H87');
      // Only the first discount printed: the second and third are zero.
      if(discountColumns===1)row.splice(8,0,'0,00','0,00','0,00','0,00');
      const [qty,unit,secondaryQty,secondaryUnit,unitCode,price,d1,a1,d2,a2,d3,a3,net,discount,vatRate,vat,gross]=row;
      offset+=width;
      const [unitCost,netCents,totalDiscount,vatCents,grossCents]=[price,net,discount,vat,gross].map(amount);
      const quantity=quantityValue(qty),secondary=secondQuantityColumn?quantityValue(secondaryQty):0;
      if(offset>stop||!description.length||description.join(' ').length>250||!primaryUnit(unit)
        ||!(secondUnitColumn?secondaryUnits.has(secondaryUnit):secondaryUnit==='')||!/^(H87|XCT|XIB|XIC)$/.test(unitCode)
        ||!(quantity>0&&secondary>=0&&unitCost>=0&&netCents>=0&&vatCents>=0&&grossCents>=0)
        ||!vatRates.has(Number(vatRate))||!/^\d{1,2}$/.test(vatRate)||grossCents!==netCents+vatCents
        ||![d1,a1,d2,a2,d3,a3].every(value=>moneyPattern.test(value||''))
        ||!close(amount(a1)+amount(a2)+amount(a3),totalDiscount)
        // The unit price is printed rounded to cents: allow half a cent per unit (20 × 0,266 → 0,27).
        ||Math.abs(Math.round(quantity*unitCost/100)-totalDiscount-netCents)>Math.max(5,Math.ceil(quantity/200))
        ||!close(Math.round(netCents*Number(vatRate)/100),vatCents))return null;
      // ΠΡΑΤΤΕΙΝ sells by container (0,642857 ΚΙΒΩΤΙΟ, 0,08 DISPLAY, 5 × «6 ΤΕΜΑΧΙΑ») and prints the
      // pieces next to it (9 ΤΕΜΑΧΙΟ, 18 ΠΑΚΕΤΟ): always store those whole pieces, so a product reads the same.
      const container=['ΚΙΒΩΤΙΟ','DISPLAY'].includes(unit)||/^\d{1,2} ΤΕΜΑΧΙΑ$/.test(unit);
      const pieces=container&&['ΤΕΜΑΧΙΟ','ΠΑΚΕΤΟ'].includes(secondaryUnit)&&Number.isInteger(Math.round(secondary)/100)&&secondary>0?Math.round(secondary)/100:null;
      if(container&&pieces===null)return null;
      // Without printed whole pieces, keep the earlier behaviour (2-decimal quantity); never round more decimals.
      if(pieces===null&&!Number.isInteger(Math.round(quantity*10000)/10000))return null;
      const kilograms=unit==='Κιλά';
      lines.push({lineNumber:lines.length+1,itemCode:code,description:description.join(' '),
        quantity:pieces??quantity/100,unit:kilograms?'κιλά':'τεμ.',...(kilograms?{printedMeasureUnit:'KG'}:{}),
        netAmount:netCents/100,vatRate:Number(vatRate),vatAmount:vatCents/100,grossAmount:grossCents/100});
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
