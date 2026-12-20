// TORA/OKTO detailed transaction reports: one printed row per prepaid card
// sale with date and time. Read-only interpretation of a stored reading; the
// printed row is assigned to the system shift whose open/close span holds it.
const upper=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase();
const provider=/(?:^|[^\p{L}])(?:TORA|OKTO|OCTO|ΤΟΡΑ|ΟΚΤΟ)(?![\p{L}])/u;
const totalLabel=/^(?:ΓΕΝΙΚΟ\s+)?ΣΥΝΟΛ|^ΜΕΤΡΗΤ|^ΚΑΡΤΑ\b|^ΑΚΥΡ|^TOTAL|^ΑΡ\.?\s/u;
const parseCents=text=>{
  const m=String(text||'').replace(/\s|€|EUR/gi,'').match(/^(\d{1,4})(?:[.,](\d{2}))?$/);
  return m?Number(m[1])*100+Number(m[2]||0):null;
};

export const isPrepaidAnalytic=extraction=>[extraction?.operatorText,extraction?.shiftText,...(extraction?.notes||[]),...(extraction?.lines||[]).map(line=>line.label)]
  .some(value=>provider.test(upper(value)));

// Returns [{day:'YYYY-MM-DD',minute:'HH:MM',amountCents,label}] for printed rows.
export function prepaidAnalyticRows(extraction,fallbackYear){
  if(!isPrepaidAnalytic(extraction))return [];
  const year=String(extraction.documentDate||'').slice(0,4)||fallbackYear;
  const rows=[];
  for(const line of extraction.lines||[]){
    if(line.kind!=='PREPAID'||line.uncertain||totalLabel.test(upper(line.label).trim()))continue;
    const amountCents=parseCents(line.amountText);
    if(!amountCents)continue;
    const m=String(line.timeText||'').match(/(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\s+(\d{1,2}):([0-5]\d)/);
    if(!m||!year)continue;
    const y=m[3]?(m[3].length===2?'20'+m[3]:m[3]):year;
    const month=Number(m[2]),day=Number(m[1]),hour=Number(m[4]);
    if(month<1||month>12||day<1||day>31||hour>23)continue;
    rows.push({day:`${y}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,minute:`${String(hour).padStart(2,'0')}:${m[5]}`,amountCents,label:String(line.label).slice(0,80)});
  }
  return rows;
}

// spans: [{sessionId,from:{day,minute},to:{day,minute}}] in Athens time.
export function assignPrepaidRows(rows,spans){
  const key=p=>`${p.day} ${p.minute}`;
  const seen=new Set(),assigned=[];
  for(const row of rows){
    const id=`${key(row)}|${row.amountCents}|${upper(row.label)}`;
    if(seen.has(id))continue; // the same report photographed twice
    seen.add(id);
    const at=key(row),span=spans.find(s=>key(s.from)<=at&&at<=key(s.to));
    assigned.push({...row,sessionId:span?.sessionId??null});
  }
  return assigned;
}

const tokens=value=>upper(value).split(/[^\p{L}\p{N}]+/u).filter(t=>t.length>=3&&/\p{L}/u.test(t));
// «F2G» = «WIND F2G 15», «COSMOKARTA» ~ «COSMOTE», «PAYSAFE» ~ «PAYSAFECARD».
export function cardNameMatches(printed,product){
  const a=tokens(printed),b=tokens(product);
  return a.some(x=>b.some(y=>{
    if(x===y)return true;
    let n=0;while(n<x.length&&n<y.length&&x[n]===y[n])n++;
    return n>=Math.min(5,x.length,y.length)&&n>=3;
  }));
}

// Each printed row consumes one POS sale line of the same shift with the same
// amount and a matching card name. Returns rows with matched true/false.
export function matchPrepaidRows(rows,saleLines){
  const pool=(saleLines||[]).map(line=>({...line,left:line.quantity}));
  return rows.map(row=>{
    const line=pool.find(l=>l.left>0&&l.unitCents===row.amountCents&&cardNameMatches(row.label,l.name));
    if(line)line.left--;
    return {...row,matched:Boolean(line)};
  });
}
