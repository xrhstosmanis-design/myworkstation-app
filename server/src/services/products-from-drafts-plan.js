// Καθαρή λογική (χωρίς βάση) για «νέα είδη από τα πρόχειρα τιμολόγια» (εντολή ιδιοκτήτη 29/12/2026, άδειο κατάστημα).
import {pieceLinePackSize} from "../lib/pack-factor-guard.js";

const refuse=(status,message)=>Object.assign(new Error(message),{status});
const clean=v=>String(v??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().replace(/\s+/g," ");
// Όνομα κάρτας από την περιγραφή τιμολογίου: χωρίς κωδικοποίηση XML και χωρίς την τυπωμένη λιανική των καπνικών («*4.30*», «(4,80) T&T»).
const STAR=/\*\s?(\d{1,2}[.,]\d{2})(?:\s?\*|$)/,PAREN=/\((\d{1,2}[.,]\d{2})\s?€?\)/,TRACE=/\s[TΤ]&[TΤ]$/;
const plain=v=>clean(String(v??"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&apos;|&#39;/g,"'").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/\\(['"])/g,"$1")).replace(/^\*(?=\p{L})/u,"");
const printedIn=(text,vatRate)=>text.match(STAR)||(Number(vatRate)===0?text.match(PAREN):null);
export const cardName=(v,vatRate)=>{const t=plain(v).replace(TRACE,""),m=printedIn(t,vatRate),n=m?clean(t.replace(m[0]," ")):t;return n.length<2?t:n};
export const printedPrice=(v,vatRate)=>{const m=printedIn(plain(v),vatRate);return m?Number(m[1].replace(",",".")):0};
const LOOK={Α:"A",Β:"B",Ε:"E",Ζ:"Z",Η:"H",Ι:"I",Κ:"K",Μ:"M",Ν:"N",Ο:"O",Ρ:"P",Τ:"T",Υ:"Y",Χ:"X"};
// Ίδιο κείμενο με ελληνικά ή λατινικά κεφαλαία («ΚΙΤ»/«KIT») συγκρίνεται ίδιο.
export const matchKey=v=>clean(v).normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/[Α-Ω]/g,c=>LOOK[c]||c).replace(/[^0-9A-ZΑ-Ω%]+/g," ").trim();
export const itemCode=v=>String(v||"").trim().toLocaleUpperCase("el-GR").replace(/\s+/g,"");
const realCode=v=>/[\p{L}\p{N}]/u.test(v);
const key=v=>clean(v).normalize("NFD").replace(/\p{M}/gu,"").toLocaleUpperCase("el-GR");
const num=v=>Number(v)||0;
const cents=v=>Math.round((v+Number.EPSILON)*100)/100;

// Μία γραμμή ανά κανόνα, ισχύει ο πρώτος που ταιριάζει:
//   [@ΑΦΜ ]ΛΕΞΗ|ΛΕΞΗ+ΛΕΞΗ => ΚΑΤΗΓΟΡΙΑ > ΥΠΟΚΑΤΗΓΟΡΙΑ[ => ΚΟΙΝΗ ΚΑΡΤΑ]
//   [@ΑΦΜ ]ΛΕΞΕΙΣ => ΕΞΟΔΟ   (εξοπλισμός/δαπάνη: δεν γίνεται είδος)
// «|» = ή, «+» = και, κάθε λέξη ταιριάζει στην αρχή λέξης της περιγραφής («ΛΕΞΗ!» = ολόκληρη), «*» = όλα.
export function parseRules(text){
  const rules=[];
  for(const line of String(text??"").split(/\r?\n/).map(l=>l.trim()).filter(Boolean)){
    const m=line.match(/^(?:@(\d{9})\s+)?(.+?)\s*=>\s*([^>=]{1,160}?)\s*>\s*([^>=]{1,180}?)(?:\s*=>\s*([^>=]{2,250}))?$/);
    const skip=!m&&line.match(/^(?:@(\d{9})\s+)?(.+?)\s*=>\s*ΕΞΟΔΟ$/);
    if(!m&&!skip)throw refuse(400,`Μη έγκυρος κανόνας: ${line.slice(0,80)}`);
    const r=m||skip,any=r[2].split("|").map(a=>a.split("+").map(w=>w.trim()==="*"?"*":matchKey(w)&&" "+matchKey(w)+(w.trim().endsWith("!")?" ":"")).filter(Boolean)).filter(a=>a.length);
    if(!any.length)throw refuse(400,`Κανόνας χωρίς λέξεις: ${line.slice(0,80)}`);
    rules.push(skip?{vat:r[1]||null,any,skip:true}:{vat:r[1]||null,any,category:clean(r[3]),subcategory:clean(r[4]),card:r[5]?clean(r[5]):null});
  }
  if(rules.length>600)throw refuse(400,"Έως 600 κανόνες.");
  return rules;
}
const ruleFor=(rules,vat,text)=>rules.find(r=>(!r.vat||r.vat===vat)&&r.any.some(all=>all.every(w=>w==="*"||text.includes(w))));

// Κόστος ανά μονάδα τιμολογίου, με ειδικό φόρο.
const unitCost=l=>num(l.quantity)>0?(num(l.netAmount)+num(l.exciseTotal))/num(l.quantity):0;

// Τιμή/τεμάχια από άλλο κατάστημα (ίδιο ΑΦΜ και κωδικός): η πιο συχνή λιανική που δεν είναι κάτω από το κόστος με ΦΠΑ.
function chooseHint(hints,line){
  const usable=[];
  for(const h of hints){
    const price=num(h.salePrice),units=Number.isInteger(num(h.unitsPerPackage))&&num(h.unitsPerPackage)>1?num(h.unitsPerPackage):1;
    if(!(price>0)||num(h.vatRate)!==num(line.vatRate))continue;
    const gross=unitCost(line)*(1+num(line.vatRate)/100);
    const mapped={productId:"x",unitsPerPackage:units,salePrice:price};
    const pack=line.invoiceUnit==="PACKAGE"?units:pieceLinePackSize({quantity:line.quantity,grossValue:line.grossAmount},mapped)||1;
    const piece=gross/pack;
    if(gross>0&&(price<piece*0.98||price>piece*8))continue;
    usable.push({price,units,barcodes:h.barcodes||[]});
  }
  const count=new Map();for(const u of usable)count.set(u.price,(count.get(u.price)||0)+1);
  usable.sort((a,b)=>count.get(b.price)-count.get(a.price)||b.price-a.price);
  return usable[0]||null;
}

/**
 * lines: γραμμές προχείρων χωρίς είδος [{id,vat,supplierCode,description,quantity,netAmount,exciseTotal,grossAmount,vatRate,invoiceUnit,stockUnitsPerInvoiceUnit,issueDate}]
 * hints: Map «ΑΦΜ|κωδικός» → [{salePrice,unitsPerPackage,vatRate,barcodes}]
 */
export function planProducts({lines,hints,rules=[],taxonomy}){
  const groups=new Map();
  for(const l of lines){
    const raw=itemCode(l.supplierCode),code=realCode(raw)?raw:"",name=cardName(l.description,l.vatRate);
    if(name.length<2)continue;
    const k=`${l.vat}|${code||"#"+matchKey(name)}|${num(l.vatRate)}`;
    if(!groups.has(k))groups.set(k,{key:k,vat:l.vat,code,lines:[]});
    groups.get(k).lines.push(l);
  }
  const cards=new Map(),problems=[],expenses=[];
  for(const g of [...groups.values()].sort((a,b)=>a.key<b.key?-1:1)){
    g.lines.sort((a,b)=>String(b.issueDate||"").localeCompare(String(a.issueDate||""))||(a.id<b.id?-1:1));
    const last=g.lines.find(l=>unitCost(l)>0)||g.lines[0],name=cardName(last.description,last.vatRate).slice(0,250);
    const rule=ruleFor(rules,g.vat,` ${matchKey(name)} `);
    if(rule?.skip){expenses.push(...g.lines.map(l=>({lineId:l.id,orderId:l.orderId,vat:g.vat,description:name})));continue}
    const hint=chooseHint(g.code?hints.get(`${g.vat}|${g.code}`)||[]:[],last);
    const vatRate=num(last.vatRate),same=rule?.card?`c|${matchKey(rule.card)}|${vatRate}`:g.key.replace("|ΕΦΚ-","|");
    // Άλλος κωδικός του ίδιου προμηθευτή = άλλη γεύση/είδος = δική του κάρτα (κανόνας ιδιοκτήτη), έστω με ίδια περιγραφή.
    // Κοινή κάρτα μόνο από κανόνα, από διπλό κωδικό «ΕΦΚ-…», ή ίδιο barcode σε άλλο κατάστημα από ΑΛΛΟΝ προμηθευτή.
    let card=cards.get(same);
    if(!card&&!rule?.card&&hint?.barcodes.length)card=[...new Set(cards.values())].find(c=>!c.shared&&c.vatRate===vatRate&&!c.vats.has(g.vat)&&hint.barcodes.some(b=>c.barcodes.has(b)));
    if(!card)card={name:rule?.card||name,shared:Boolean(rule?.card),vatRate,category:rule?.category||null,subcategory:rule?.subcategory||null,salePrice:0,costPrice:0,units:null,barcodes:new Set(),vats:new Set(),groups:[],date:""};
    cards.set(same,card);
    card.vats.add(g.vat);for(const b of hint?.barcodes||[])card.barcodes.add(b);
    if(!card.category&&rule){card.category=rule.category;card.subcategory=rule.subcategory}
    // Λιανική: πρώτα η τυπωμένη στο τιμολόγιο, μετά άλλου καταστήματος. Ποτέ κάτω από το κόστος με ΦΠΑ.
    const printed=printedPrice(last.description,last.vatRate);
    if(!card.salePrice&&printed>=unitCost(last)*(1+vatRate/100)*0.98)card.salePrice=printed;
    if(!card.salePrice&&hint)card.salePrice=hint.price;
    g.units=hint?.units>1?hint.units:null;
    g.assign=g.lines.map(l=>{
      const pack=l.invoiceUnit==="PACKAGE"?g.units||(num(l.stockUnitsPerInvoiceUnit)>1?num(l.stockUnitsPerInvoiceUnit):1)
        :g.units?pieceLinePackSize({quantity:l.quantity,grossValue:l.grossAmount},{productId:"x",unitsPerPackage:g.units,salePrice:card.salePrice})||1:1;
      if(l.invoiceUnit==="PACKAGE"&&pack===1)problems.push({lineId:l.id,description:name});
      return {id:l.id,unit:l.invoiceUnit==="PACKAGE"||pack>1?"PACKAGE":"PIECE",units:pack};
    });
    const lastPack=g.assign[g.lines.indexOf(last)].units,date=String(last.issueDate||"");
    if(!card.costPrice||date>card.date){card.costPrice=cents(unitCost(last)/lastPack);card.date=date}
    card.groups.push(g);
  }
  const list=[...new Set(cards.values())],names=new Map();
  for(const c of list)names.set(matchKey(c.name),(names.get(matchKey(c.name))||0)+1);
  for(const c of list){c.key=c.groups[0].key;if(names.get(matchKey(c.name))>1&&c.groups[0].code)c.name=`${c.name} (${c.groups[0].code})`.slice(0,250)}
  if(taxonomy){
    const cat=new Map(taxonomy.categories.map(c=>[key(c.name),c])),unknown=new Set();
    for(const c of list){
      const found=c.category?cat.get(key(c.category)):null;
      const sub=found?taxonomy.subcategories.find(s=>s.categoryId===found.id&&key(s.name)===key(c.subcategory)):null;
      if(c.category&&(!found||!sub))unknown.add(`${c.category} > ${c.subcategory}`);
      c.categoryId=found?.id||null;c.subcategoryId=sub?.id||null;
    }
    if(unknown.size)throw refuse(400,`Δεν υπάρχουν στο κατάστημα: ${[...unknown].slice(0,10).join(", ")}`);
  }
  return {cards:list,packWithoutUnits:problems,expenses};
}

// Τμήμα ΦΠΑ: αν ο ίδιος συντελεστής έχει πολλά τμήματα, αυτό που ονομάζεται όπως η κατηγορία (ΚΑΠΝΙΚΑ, ΚΑΡΤΕΣ), αλλιώς το «ΕΙΔΗ …».
export function vatDepartmentFor(departments,vatRate,category){
  const same=departments.filter(d=>num(d.vatRate)===num(vatRate));
  if(same.length<2)return same[0]||null;
  const words=key(category).split(/[^0-9A-ZΑ-Ω]+/);
  return same.find(d=>words.includes(key(d.description)))||same.find(d=>key(d.description).startsWith("ΕΙΔΗ"))||null;
}
