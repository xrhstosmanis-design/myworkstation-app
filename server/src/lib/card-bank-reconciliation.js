// Κάρτες έναντι τράπεζας: καθαρές συναρτήσεις (χωρίς βάση).
// Διαβάζει κίνηση τραπεζικού λογαριασμού (Excel/CSV ως πίνακα γραμμών) και
// ταιριάζει τις πιστώσεις καρτών με τα σύνολα EFTPOS των βαρδιών ανά ημέρα.
// Μόνο προεπισκόπηση: δεν καταχωρίζει τίποτα.

export const CARD_BANK_DEFAULTS=Object.freeze({maxFeePct:3,maxLagDays:5,maxStatementDays:62});

const strip=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
const key=v=>strip(v).replace(/[^a-z0-9α-ω]/g,"");
const pad=n=>String(n).padStart(2,"0");
const isDay=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&new Date(v+"T12:00:00Z").toISOString().slice(0,10)===v;
export const addDays=(day,n)=>new Date(Date.parse(day+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
export const daysBetween=(a,b)=>Math.round((Date.parse(b+"T12:00:00Z")-Date.parse(a+"T12:00:00Z"))/86400000);

// Ποσό σε λεπτά. Δέχεται 1.234,56 · 1234.56 · -12,30 · 12,30- · €.
export function parseCents(value){
  if(typeof value==="number")return Number.isFinite(value)?Math.round(value*100):null;
  let raw=String(value??"").trim().replace(/[\s€]/g,"").replace(/\u2212/g,"-");
  if(!raw)return null;
  let negative=false;
  if(/^\(.*\)$/.test(raw)){negative=true;raw=raw.slice(1,-1)}
  if(raw.endsWith("-")){negative=true;raw=raw.slice(0,-1)}
  if(raw.startsWith("-")){negative=!negative;raw=raw.slice(1)}else if(raw.startsWith("+"))raw=raw.slice(1);
  if(raw.includes(",")&&raw.includes("."))raw=raw.lastIndexOf(",")>raw.lastIndexOf(".")?raw.replace(/\./g,"").replace(",","."):raw.replace(/,/g,"");
  else if(raw.includes(","))raw=raw.replace(",",".");
  if(!/^\d+(\.\d+)?$/.test(raw))return null;
  const cents=Math.round(Number(raw)*100);
  return Number.isSafeInteger(cents)?(negative?-cents:cents):null;
}

// Ημερομηνία ως YYYY-MM-DD. Δέχεται Date (Excel), αριθμό Excel, 31/12/2026, 31-12-26, 2026-12-31.
export function parseDay(value){
  if(value instanceof Date&&Number.isFinite(value.getTime()))return `${value.getFullYear()}-${pad(value.getMonth()+1)}-${pad(value.getDate())}`;
  if(typeof value==="number"&&value>20000&&value<80000){const d=new Date(Date.UTC(1899,11,30)+Math.floor(value)*86400000);return d.toISOString().slice(0,10)}
  const t=String(value??"").trim();
  let m=t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if(m){const d=`${m[1]}-${pad(m[2])}-${pad(m[3])}`;return isDay(d)?d:null}
  m=t.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if(m){const y=m[3].length===2?`20${m[3]}`:m[3];const d=`${y}-${pad(m[2])}-${pad(m[1])}`;return isDay(d)?d:null}
  return null;
}

const headerAliases={
  date:["ημερομηνιααξιας","valuedate","ημερομηνια","ημνια","date","bookingdate","transactiondate"],
  credit:["πιστωση","πιστωσεις","credit","credits","ποσοπιστωσης"],
  debit:["χρεωση","χρεωσεις","debit","debits","ποσοχρεωσης"],
  amount:["ποσο","amount","ποσοκινησης","transactionamount"],
  sign:["χπ","πχ","dc","creditdebit","προσημο"],
  description:["αιτιολογια","περιγραφη","description","details","λεπτομερειες","narrative","αντισυμβαλλομενος","counterparty"],
  reference:["αριθμοςαναφορας","reference","κωδικοςκινησης","αναφορα"]
};
function findColumn(headers,names){
  for(const name of names){const i=headers.findIndex(h=>h===name);if(i>=0)return i}
  for(const name of names){const i=headers.findIndex(h=>h&&h.includes(name));if(i>=0)return i}
  return -1;
}
function headerColumns(row){
  const headers=(row||[]).map(key),cols={};
  const used=new Set();
  for(const field of ["date","credit","debit","amount","sign","description","reference"]){
    const i=findColumn(headers.map((h,j)=>used.has(j)?"":h),headerAliases[field]);
    cols[field]=i;if(i>=0)used.add(i);
  }
  return cols;
}

// Επιστρέφει όλες τις πιστώσεις (θετικά ποσά) του αρχείου με ημερομηνία και αιτιολογία.
export function parseBankStatement(matrix){
  if(!Array.isArray(matrix))throw new Error("Το αρχείο δεν έχει γραμμές.");
  let header=-1,cols=null;
  for(let r=0;r<Math.min(matrix.length,40);r++){
    const c=headerColumns(matrix[r]);
    if(c.date>=0&&(c.credit>=0||c.amount>=0)){header=r;cols=c;break}
  }
  if(header<0)throw new Error("Δεν βρέθηκαν στήλες ημερομηνίας και ποσού/πίστωσης. Χρησιμοποίησε την εξαγωγή κινήσεων λογαριασμού της τράπεζας σε Excel ή CSV.");
  const credits=[];let skipped=0,debits=0;
  for(let r=header+1;r<matrix.length;r++){
    const row=matrix[r]||[];
    if(row.every(cell=>String(cell??"").trim()===""))continue;
    const day=parseDay(row[cols.date]);
    let cents=null;
    if(cols.credit>=0){
      const credit=parseCents(row[cols.credit]);
      if(credit&&credit>0)cents=credit;
      else if(day){debits++;continue}
    }else{
      cents=parseCents(row[cols.amount]);
      if(cents!=null&&cols.sign>=0){const s=key(row[cols.sign]);if(["χ","d","dr","debit","χρεωση"].includes(s))cents=-Math.abs(cents);else if(["π","c","cr","credit","πιστωση"].includes(s))cents=Math.abs(cents)}
    }
    if(!day||cents==null){skipped++;continue}
    if(cents<=0){debits++;continue}
    const description=String(row[cols.description]??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,300);
    const reference=cols.reference>=0?String(row[cols.reference]??"").trim().slice(0,120):"";
    credits.push({id:`r${r+1}`,row:r+1,day,cents,description,reference});
  }
  return {headerRow:header+1,credits,skipped,debits};
}

// Λέξεις που εμφανίζονται στις πιστώσεις εκκαθάρισης καρτών των τραπεζών/acquirers στην Ελλάδα.
const CARD_WORDS=["viva","nexi","worldline","cardlink","euronet","globalpayments","global payments","epay","mellon","paycomp","jcc","alpha bank merchant","merchant","εκκαθαριση","εκκαθ","καρτ","card","visa","mastercard","maestro","amex","diners","eftpos","acquir","settlement","τερματικ"];
export function isCardCredit(description){
  const d=strip(description);
  if(!d)return false;
  if(/(^|[^a-z])pos([^a-z]|$)/.test(d))return true;
  return CARD_WORDS.some(word=>d.includes(word));
}

// Σύνολα EFTPOS βαρδιών ανά ημέρα ανοίγματος (ώρα Ελλάδας). Χρησιμοποιεί το δηλωμένο
// σύνολο EFTPOS του κλεισίματος (αυτό εκκαθαρίζει η τράπεζα) και, αν λείπει, τις κάρτες του POS.
export function cardDaysFromShifts(shifts){
  const byDay=new Map();
  for(const s of shifts){
    const day=s.day;if(!isDay(day))continue;
    const closed=s.status==="CLOSED";
    const pos=parseCents(s.cardSales)??0,eftposRaw=parseCents(s.eftposTotal);
    const eftpos=eftposRaw??pos;
    const entry=byDay.get(day)||{day,cents:0,posCents:0,openShifts:0,shifts:[]};
    if(closed){entry.cents+=eftpos;entry.posCents+=pos}else entry.openShifts++;
    entry.shifts.push({id:s.id,openedAt:s.openedAt,terminal:s.terminalPos||"",operator:s.operatorName||"",closed,eftposCents:closed?eftpos:null,posCents:closed?pos:null,eftposFromPos:eftposRaw==null});
    byDay.set(day,entry);
  }
  return [...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day));
}

const inRange=(credit,expected,fee)=>credit<=expected+1&&credit>=Math.floor(expected*(1-fee/100));

export function reconcileCardsWithBank({cardDays,credits,statementFrom,statementTo,options={}}){
  const opts={...CARD_BANK_DEFAULTS,...options};
  const fee=opts.maxFeePct,lag=opts.maxLagDays;
  const days=cardDays.filter(d=>d.cents>0).map(d=>({...d,matched:false}));
  const pool=[...credits].sort((a,b)=>a.day.localeCompare(b.day)||a.row-b.row).map(c=>({...c,used:false}));
  const matches=[];
  const window=(credit,firstDay,lastDay,extra=0)=>credit.day>=lastDay&&daysBetween(firstDay,credit.day)<=lag+extra;
  const record=(group,used,kind)=>{
    for(const d of group)d.matched=true;for(const c of used)c.used=true;
    const cardCents=group.reduce((t,d)=>t+d.cents,0),creditCents=used.reduce((t,c)=>t+c.cents,0),feeCents=cardCents-creditCents;
    matches.push({kind,days:group.map(d=>d.day),cardCents,credits:used.map(({used:_u,...c})=>c),creditCents,feeCents,feePct:cardCents>0?Math.round(feeCents*10000/cardCents)/100:0,lagDays:daysBetween(group.at(-1).day,used[0].day)});
  };
  // 1) Μία ημέρα ↔ μία πίστωση: πρώτα η μικρότερη καθυστέρηση, μετά το πιο κοντινό ποσό.
  for(const d of days){
    const best=pool.filter(c=>!c.used&&window(c,d.day,d.day)&&inRange(c.cents,d.cents,fee))
      .sort((a,b)=>daysBetween(d.day,a.day)-daysBetween(d.day,b.day)||Math.abs(d.cents-a.cents)-Math.abs(d.cents-b.cents))[0];
    if(best)record([d],[best],"DAY");
  }
  // 2) 2–3 συνεχόμενες ημέρες ↔ μία πίστωση (π.χ. Σαββατοκύριακο που πιστώνεται τη Δευτέρα).
  for(const size of [2,3]){
    for(let i=0;i+size<=days.length;i++){
      const group=days.slice(i,i+size);
      if(group.some(d=>d.matched)||daysBetween(group[0].day,group.at(-1).day)!==size-1)continue;
      const total=group.reduce((t,d)=>t+d.cents,0);
      const best=pool.filter(c=>!c.used&&window(c,group[0].day,group.at(-1).day,size-1)&&inRange(c.cents,total,fee)).sort((a,b)=>Math.abs(total-a.cents)-Math.abs(total-b.cents))[0];
      if(best)record(group,[best],"MULTI_DAY");
    }
  }
  // 3) Μία ημέρα ↔ δύο πιστώσεις (π.χ. χωριστά Visa και Mastercard).
  for(const d of days){
    if(d.matched)continue;
    const options=pool.filter(c=>!c.used&&window(c,d.day,d.day));
    let best=null;
    for(let a=0;a<options.length;a++)for(let b=a+1;b<options.length;b++){
      const sum=options[a].cents+options[b].cents;
      if(!inRange(sum,d.cents,fee))continue;
      const score=Math.abs(d.cents-sum);
      if(!best||score<best.score)best={score,pair:[options[a],options[b]]};
    }
    if(best)record([d],best.pair,"SPLIT");
  }
  const unmatchedDays=days.filter(d=>!d.matched).map(({matched:_m,...d})=>({
    ...d,
    reason:statementFrom&&d.day<statementFrom?"BEFORE_FILE":statementTo&&addDays(d.day,lag)>statementTo?"AFTER_FILE":"MISSING"
  }));
  const unmatchedCredits=pool.filter(c=>!c.used).map(({used:_u,...c})=>c);
  const sum=(rows,f)=>rows.reduce((t,r)=>t+f(r),0);
  matches.sort((a,b)=>a.days[0].localeCompare(b.days[0]));
  return {
    options:opts,
    matches,
    unmatchedDays,
    unmatchedCredits,
    totals:{
      cardCents:sum(days,d=>d.cents),
      matchedCardCents:sum(matches,m=>m.cardCents),
      matchedCreditCents:sum(matches,m=>m.creditCents),
      feeCents:sum(matches,m=>m.feeCents),
      missingCents:sum(unmatchedDays.filter(d=>d.reason==="MISSING"),d=>d.cents),
      unmatchedCreditCents:sum(unmatchedCredits,c=>c.cents)
    },
    notice:"Προεπισκόπηση μόνο: δεν καταχωρίζεται τίποτα. Η προμήθεια υπολογίζεται ως διαφορά EFTPOS − πίστωσης. Ημέρα «Λείπει» σημαίνει ότι δεν βρέθηκε πίστωση στο αρχείο μέσα στις ημέρες αναμονής· ελέγξτε με την εκκαθάριση της τράπεζας/acquirer πριν βγάλετε συμπέρασμα."
  };
}

// Διάστημα ημερών βαρδιών που μπορούν να πιστωθούν μέσα στο αρχείο.
export function cardDayRange(credits,options={}){
  const opts={...CARD_BANK_DEFAULTS,...options};
  if(!credits.length)return {error:"Δεν βρέθηκαν πιστώσεις στο αρχείο."};
  const daysSorted=credits.map(c=>c.day).sort();
  const statementFrom=daysSorted[0],statementTo=daysSorted.at(-1);
  if(daysBetween(statementFrom,statementTo)+1>opts.maxStatementDays)return {error:`Το αρχείο καλύπτει πάνω από ${opts.maxStatementDays} ημέρες. Εξήγαγε μικρότερο διάστημα.`};
  return {statementFrom,statementTo,from:addDays(statementFrom,-opts.maxLagDays),to:statementTo};
}

// CSV τραπεζών: συχνά με «;» και κωδικοσελίδα Windows-1253. Επιστρέφει πίνακα γραμμών.
export function decodeBankCsv(bytes){
  let text=new TextDecoder("utf-8").decode(bytes);
  if(text.includes("\uFFFD")){try{text=new TextDecoder("windows-1253").decode(bytes)}catch{}}
  return text.replace(/^\uFEFF/,"");
}
export function parseCsvText(text){
  const lines=String(text).split(/\r?\n/).filter(line=>line.trim()!=="").slice(0,20);
  const count=(line,d)=>{let n=0,q=false;for(const ch of line){if(ch==='"')q=!q;else if(ch===d&&!q)n++}return n};
  const delimiter=[";","\t",","].map(d=>({d,n:Math.max(0,...lines.map(l=>count(l,d)))})).sort((a,b)=>b.n-a.n)[0].d;
  const rows=[];let row=[],cell="",quoted=false;
  const src=String(text);
  for(let i=0;i<src.length;i++){
    const ch=src[i];
    if(quoted){if(ch==='"'){if(src[i+1]==='"'){cell+='"';i++}else quoted=false}else cell+=ch;continue}
    if(ch==='"')quoted=true;
    else if(ch===delimiter){row.push(cell);cell=""}
    else if(ch==="\n"||ch==="\r"){if(ch==="\r"&&src[i+1]==="\n")i++;row.push(cell);if(row.some(c=>c.trim()!==""))rows.push(row);row=[];cell=""}
    else cell+=ch;
  }
  row.push(cell);if(row.some(c=>c.trim()!==""))rows.push(row);
  return rows;
}
