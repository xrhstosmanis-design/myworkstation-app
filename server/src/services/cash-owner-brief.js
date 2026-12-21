// Read-only mail view over one scoped, fingerprinted daily snapshot.
import {cashFinalVerdict,cashFinalVerdictText} from './cash-final-verdict.js';
const integer=Number.isSafeInteger;
const sum=values=>values.length&&values.every(integer)&&integer(values.reduce((a,b)=>a+b,0))?values.reduce((a,b)=>a+b,0):null;
const clean=v=>String(v??'').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g,' ').trim().slice(0,120);
const number=new Intl.NumberFormat('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=n=>integer(n)?number.format(n/100)+' €':'—';
const signed=n=>integer(n)?(n>0?'+':n<0?'−':'')+money(Math.abs(n)):'προς έλεγχο';
const clock=new Intl.DateTimeFormat('el-GR',{timeZone:'Europe/Athens',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const time=t=>t&&Number.isFinite(+new Date(t))?clock.format(new Date(t)):'—';
const title='MYWORKSTATION  /  ΕΛΕΓΧΟΣ ΤΑΜΕΙΩΝ';
const headings=['Χειριστής','Ώρες','Μετρητά','Κάρτες','Έξοδα','Διαφορά'];
const fields={openingOperational:'Άνοιγμα',actualOperational:'Κλείσιμο',expenses:'Έξοδα',cardSales:'POS',eftposTotal:'EFTPOS'};

export function shiftFigures(source,sessions,cents){
  const s=source.session,a=source.automaticSnapshot;
  const figures={};
  for(const key of [...Object.keys(fields),'cashSales','openingSafe','closingSafe'])figures[key]=cents(a[key]);
  const next=sessions.get(s.nextSession?.id)?.session;
  figures.nextOpening=next&&next.storeId===s.storeId&&next.companyId===s.companyId&&next.terminalPos===s.terminalPos&&
    next.previousSession?.id===s.id&&new Date(next.openedAt)>=new Date(s.closedAt)?cents(next.openingOperational):null;
  const tx=(source.automaticTransactions??[]).filter(t=>!t.reversedAt&&t.companyId===s.companyId&&t.storeId===s.storeId&&t.sessionId===s.id);
  const sales=tx.filter(t=>['SALE_CASH','SALE_CARD','SALE_IRIS','SALE_CREDIT'].includes(t.type));
  figures.nextSessionId=figures.nextOpening===null?null:next.id;
  const okto=tx.filter(t=>t.type==='OTHER_EXPENSE'&&/\b(?:okto|octo)\b|(?:^|[^\p{L}])[οΟόΌ][κΚ][τΤ][οΟόΌ](?![\p{L}])/iu.test(t.description??'')).map(t=>cents(t.amount));
  figures.oktoCents=okto.length?sum(okto):null;
  figures.saleTotal=sales.length?sum(sales.map(t=>cents(t.amount))):figures.cashSales===0&&figures.cardSales===0?0:null;
  figures.cardCount=sales.filter(t=>t.type==='SALE_CARD').length;
  // System expense amounts of the shift, used to recognise a paper line that
  // belongs to another shift of the same day.
  figures.expenseItems=tx.filter(t=>t.subtractFromShift===true&&!String(t.type).startsWith('SALE_')&&cents(t.amount)>0).slice(0,60).map(t=>cents(t.amount));
  figures.paySafe=tx.filter(t=>t.type==='OTHER_EXPENSE'&&t.subtractFromShift===true&&
    /\bpay\s*safe\b.{0,30}\bcash\b/i.test(t.description??'')&&cents(t.amount)>0&&typeof t.id==='string'&&t.id.length<=200)
    .slice(0,30).map(t=>({id:t.id,amount:cents(t.amount)}));
  return figures;
}

function notebookChecks(sections,rows,structured=new Map()){
  for(const row of rows)structured.set(row,{status:sections?.length?'UNASSIGNED':'MISSING',mismatches:[]});
  if(!sections?.length)return ['Δεν βρέθηκε αναγνώσιμο χειρόγραφο για την ημέρα.'];
  const output=[],matches=new Map(),unassigned=[];
  for(const section of sections){
    const values=Object.fromEntries(section.values.map(v=>[v.field,v.amountCents]));
    // Exact agreement of a closing and another independent field can suggest
    // a comparison, never assign ownership or approve a reading.
    // A misread or uncertain closing still leaves the opening (the previous
    // handoff) plus expenses or POS as two independent exact fields.
    const candidates=rows.filter(({r,f})=>{
      if(section.sessionId)return r.sessionId===section.sessionId;
      if(!section.hasFullPrintedDate&&!section.dateReview)return false;
      const exact=k=>values[k]>0&&values[k]===f[k];
      // «Άφησα» misread or miswritten: the counted parts still prove the closing.
      const closing=exact('actualOperational')||values.countedOperational>0&&values.countedOperational===f.actualOperational;
      return closing&&['openingOperational','expenses','cardSales'].some(exact)||
        exact('openingOperational')&&['expenses','cardSales'].some(exact);
    });
    if(candidates.length!==1){unassigned.push(section);continue;}
    const target=candidates[0];
    if(!matches.has(target))matches.set(target,[]);
    matches.get(target).push({values,section});
  }
  for(const row of rows){
    const found=matches.get(row);
    if(!found?.length){output.push(row.name+' · Έλεγξε ποιο χειρόγραφο αντιστοιχεί στη βάρδια.');continue;}
    // The same page uploaded again: the latest reading (sections arrive in
    // upload order) is compared; the earlier ones stay in the photo history.
    const {values,section}=found[found.length-1],parts=[],unknown=[];
    const result={status:'MATCHED',mismatches:[],dateReview:Boolean(section.dateReview),printedOperator:section.printedOperator??null,oktoCents:integer(values.okto)?values.okto:null};structured.set(row,result);
    for(const [key,label] of Object.entries(fields)){
      if(!(key in values)&&key==='eftposTotal')continue;
      const paper=values[key],pos=row.f[key];
      const counted=key==='actualOperational'&&integer(values.countedOperational)&&values.countedOperational===pos;
      if(counted&&paper!==pos){
        parts.push(`Κλείσιμο · φύλαξη + κέρματα + συρτάρι = ${money(pos)}, όσο και το σύστημα· το «Άφησα» διαβάστηκε ${integer(paper)?money(paper):'αβέβαιο'} (λάθος ανάγνωσης ή γραφής)`);
        continue;
      }
      if(!integer(paper)||!integer(pos))unknown.push(label);
      else if(paper!==pos)result.mismatches.push({field:key,label,paperCents:paper,systemCents:pos});
      if(integer(paper)&&integer(pos)&&paper!==pos)parts.push(label+' · η αυτόματη ανάγνωση έδειξε '+money(paper)+', το σύστημα '+money(pos)+' ('+signed(paper-pos)+'). Έλεγξε τη φωτογραφία');
    }
    if(!parts.length&&!unknown.length)parts.push('Άνοιγμα, κλείσιμο, έξοδα και POS συμφωνούν');
    if(unknown.length)parts.push('Έλεγχος πεδίων · '+unknown.join(', '));
    if(integer(values.netlink))parts.push('Netlink στο χαρτί '+money(values.netlink));
    if(integer(values.okto))parts.push('OKTO στην αναλυτική '+money(values.okto)+(integer(row.f.oktoCents)?' · σύστημα '+money(row.f.oktoCents):''));
    if(section.dateReview)parts.push('Η ημερομηνία στο χαρτί διαβάστηκε διαφορετικά. Έλεγξε τη φωτογραφία');
    if(found.length>1)parts.push(`Το ίδιο χαρτί διαβάστηκε ${found.length} φορές· συγκρίθηκε η τελευταία ανάγνωση`);
    output.push(row.name+(section.matched?'':' (ενδεικτική σύγκριση)')+' · '+parts.join('. '));
  }
  if(unassigned.length)output.push('Χωρίς βέβαιη αντιστοίχιση · '+unassigned.length+' ενότητες.');
  return output;
}

function briefRows(report,evidence){
  const shifts=new Map(evidence.shifts.map(s=>[s.sessionId,s]));
  return report.rows.map(r=>({r,name:clean(r.operatorName),shift:shifts.get(r.sessionId),f:shifts.get(r.sessionId).figures}))
    .sort((a,b)=>new Date(a.r.openedAt)-new Date(b.r.openedAt));
}
function finalResultFor(rows,evidence){
  const paperResults=new Map(),paperLines=notebookChecks(evidence.notebookSections,rows,paperResults);
  const verdictRows=rows.map(({r,f,name,shift})=>{
    const numericInvalid=r.status==='NOT_APPLICABLE'||r.recheck||r.identityRequiresReview||r.closeReconciliationStatus==='AWAITING_COUNT'||
      r.automaticAudit?.checks.some(c=>['MISMATCH','UNAVAILABLE'].includes(c.status)&&!c.code.startsWith('CARD')&&!c.code.endsWith('_HANDOFF'));
    const paper=paperResults.get(rows.find(x=>x.r===r));
    const multiTerminal=new Set(rows.map(x=>x.r.terminalPos)).size>1;
    return {systemOperator:clean(r.operatorName),expenseItems:f.expenseItems??[],id:r.sessionId,name:name+(multiTerminal?' · '+clean(r.terminalPos):''),differenceCents:r.initialCents,numericValid:!numericInvalid&&integer(r.initialCents),
      nextId:f.nextSessionId,handoffCents:integer(f.nextOpening)&&integer(f.actualOperational)?f.nextOpening-f.actualOperational:null,
      paper,cardDifferenceCents:r.cardCents,eftposKnown:integer(f.eftposTotal)||!(f.cardSales>0),
      okto:{paperCents:paper?.oktoCents??null,systemCents:f.oktoCents},
      issues:[...(r.expenseFindings??[]).filter(item=>!f.paySafe.some(p=>p.id===item.transactionId)).map(item=>(item.code==='EXPENSE_WITHOUT_DOCUMENT'?'Έξοδο χωρίς παραστατικό ':'Έλεγχος παραστατικού ')+money(item.amountCents)),
        ...(r.eventSales?.findings??[]).map(x=>'Συμβάν · '+clean(x.productName)+' · '+(x.code==='ZERO_VALUE_SALE'?'μηδενική αξία':money(x.originalPriceCents)+' → '+money(x.finalPriceCents))),
        ...(shift.prepaid?.unmatched??[]).map(row=>`TORA/OKTO ${clean(row.label)} ${money(row.amountCents)} (${row.minute}) χωρίς αντίστοιχη πώληση στο POS`),
        ...shift.comparisons.filter(c=>c.status!=='MATCHED'&&c.amountCents!==c.recordedAmountCents).map(c=>(c.kind==='PREPAID'?'Netlink':'Απόδειξη EFTPOS')+': ανάγνωση '+money(c.amountCents)+', σύστημα '+money(c.recordedAmountCents)),
        ...((f.cardSales||f.eftposTotal)&&!shift.comparisons.some(c=>c.kind==='EFTPOS')?['Δεν βρέθηκε απόδειξη EFTPOS του μηχανήματος στις φωτογραφίες']:[])]
    };
  });
  return {paperLines,verdict:cashFinalVerdict(verdictRows)};
}
// Same calculation as the daily email, for the BackOffice view.
function verdictWithPrepaid(lines,rows,evidence){
  const out=[...lines],review=out.indexOf('Προς έλεγχο'),at=review>=0?review:out.length-1;
  const extra=rows.filter(x=>x.shift.prepaid).map(x=>`TORA/OKTO · ${x.name} · αναλυτική ${money(x.shift.prepaid.paperCents)}, βρέθηκαν στο POS ${money(x.shift.prepaid.matchedCents)}`);
  if(evidence.prepaidUnassigned)extra.push(`TORA/OKTO · ${evidence.prepaidUnassigned} συναλλαγές της αναλυτικής ανήκουν σε βάρδια άλλης ημέρας ταμείου και δεν ελέγχθηκαν`);
  out.splice(at,0,...extra);
  return out;
}
export function ownerFinalResult(report,evidence){
  const rows=briefRows(report,evidence),{verdict}=finalResultFor(rows,evidence);
  return {verdict,lines:verdictWithPrepaid(cashFinalVerdictText(verdict),rows,evidence)};
}

export function ownerBrief(report,evidence,content){
  const rows=briefRows(report,evidence);
  const totals=field=>sum(rows.map(x=>x.f[field]));
  const delta=sum(rows.map(x=>x.r.initialCents));
  const day=content.period.fromDay??content.groups?.[0]?.day??report.period.from;
  const lines=[title,clean(report.storeName),day.split('-').reverse().join('/')+'  ·  '+(content.financialFinality==='FINAL'?'Τελική αναφορά':'Προσωρινή αναφορά'),
    '',['Πωλήσεις','Μετρητά',rows.some(x=>x.r.automaticAudit?.irisCents)?'Κάρτες / IRIS':'Κάρτες','Έξοδα'].join('\t'),
    ['saleTotal','cashSales','cardSales','expenses'].map(k=>money(totals(k))).join('\t'),'','Βάρδιες ημέρας',headings.join('\t')];
  const {paperLines,verdict}=finalResultFor(rows,evidence);
  lines.splice(3,0,'',...verdictWithPrepaid(cashFinalVerdictText(verdict),rows,evidence));
  const multi=new Set(rows.map(x=>x.r.terminalPos)).size>1;
  for(const {r,f,name} of rows)lines.push([name+(multi?' · '+clean(r.terminalPos):''),time(r.openedAt)+'–'+time(r.closedAt),
    money(f.cashSales),money(f.cardSales),money(f.expenses),signed(r.initialCents)].join('\t'));
  lines.push(['Σύνολο','',...['cashSales','cardSales','expenses'].map(k=>money(totals(k))),signed(delta)].join('\t'));
  if(content.dayReadiness?.[0]?.thirdShiftNotWorked)lines.push('3η βάρδια: Δεν πραγματοποιήθηκε.');
  const first=rows[0].f,last=rows.at(-1).f;
  if(!multi&&rows.every(({f,r},i)=>integer(f.openingOperational)&&integer(f.actualOperational)&&
     (!i||rows[i-1].f.actualOperational===f.openingOperational&&rows[i-1].f.nextOpening===f.openingOperational&&new Date(rows[i-1].r.closedAt)<=new Date(r.openedAt)))){
    const expected=sum([first.openingOperational,totals('cashSales'),integer(totals('expenses'))?-totals('expenses'):null]);
    lines.push('Άνοιγμα '+money(first.openingOperational)+(integer(expected)&&integer(delta)&&last.actualOperational-expected===delta?
      ' + εισπράξεις '+money(totals('cashSales'))+' − έξοδα '+money(totals('expenses'))+' = '+money(expected):'')+' · Κλείσιμο '+money(last.actualOperational));
  }
  lines.push('','Διαφορές ανά βάρδια');
  const checks=[],cards=[],provider=[],events=[],surpluses=[],missingCards=[];
  for(const {r,f,name,shift} of rows){
    const d=r.initialCents,invalid=r.recheck||r.identityRequiresReview||r.closeReconciliationStatus==='AWAITING_COUNT'||
      r.automaticAudit?.checks.some(c=>['MISMATCH','UNAVAILABLE'].includes(c.status)&&!c.code.startsWith('CARD'));
    if(r.status==='NOT_APPLICABLE')lines.push(name+' · Ελέγχονται μόνο κάρτες.');
    else
    if(!integer(d)||invalid)lines.push(name+' · Χρειάζεται έλεγχος καταμέτρησης ή παράδοσης.');
    else if(r.offsetCents||r.explainedCents)lines.push(name+' · Αρχική διαφορά '+signed(d)+' · Μετά τον έλεγχο '+signed(r.remainingCents));
    else if(Math.abs(d)>500)lines.push(name+' · '+signed(d)+' προς έλεγχο'+(r.status==='AWAITING_NEXT_SHIFT'?' με την επόμενη βάρδια.':'.'));
    else if(d>0)surpluses.push({name,d});
    else if(d<0)lines.push(name+' · Έλλειμμα '+signed(d));
    if(integer(f.nextOpening)&&integer(f.actualOperational)&&f.nextOpening!==f.actualOperational)
      checks.push(name+' · Διαφορά παράδοσης '+signed(f.nextOpening-f.actualOperational));
    if(r.cardCents!==0||r.automaticAudit?.irisCents||!integer(f.eftposTotal))cards.push(name+' · '+(r.automaticAudit?.irisCents?'Χρειάζεται διαχωρισμός IRIS':!integer(r.cardCents)||!integer(f.eftposTotal)?'Ελλιπή στοιχεία EFTPOS':'Διαφορά POS–EFTPOS '+signed(r.cardCents)));
    if((f.cardSales||f.eftposTotal)&&!shift.comparisons.some(c=>c.kind==='EFTPOS'&&c.status==='MATCHED'))missingCards.push(name);
    for(const p of r.expenseAllocations??[])if(p.documents?.some(doc=>doc.documentType==='CREDIT_NOTE'))checks.push(name+' · '+p.documents.map(doc=>(doc.documentType==='CREDIT_NOTE'?'Πιστωτικό ':'Παραστατικό ')+clean(doc.documentNumber)+' '+money(doc.amountCents)).join(', ')+' · Πληρωμή '+money(p.amountCents));
    if(f.paySafe.length)provider.push(name+' · PaySafe Cash '+f.paySafe.map(p=>money(p.amount)).join(' + ')+' · Διασταύρωση με την αναλυτική ημέρας Netlink.');
    if(shift.netlink?.completedCount)provider.push(name+' · Καταγεγραμμένες κινήσεις Netlink '+shift.netlink.completedCount+' · '+money(shift.netlink.amountCents));
    if(shift.netlink?.reviewCount)provider.push(name+' · Netlink προς έλεγχο '+shift.netlink.reviewCount);
    for(const c of shift.comparisons)if(c.status!=='MATCHED')checks.push(name+' · '+(c.kind==='PREPAID'?'Netlink':'EFTPOS')+' στην ανάγνωση '+money(c.amountCents)+' · σύστημα '+money(c.recordedAmountCents));
    if(integer(f.openingSafe)&&integer(f.closingSafe)&&f.openingSafe!==f.closingSafe)checks.push(name+' · Χρηματοκιβώτιο από '+money(f.openingSafe)+' σε '+money(f.closingSafe));
    for(const item of r.expenseFindings??[]){
      if(f.paySafe.some(p=>p.id===item.transactionId))continue;
      checks.push(name+' · '+(item.code==='EXPENSE_WITHOUT_DOCUMENT'?'Χωρίς παραστατικό':'Έλεγχος παραστατικού')+' '+clean(item.documentNumber)+' '+money(item.amountCents));
    }
    if(r.payrollPayments?.length)checks.push(name+' · '+r.payrollPayments.map(p=>clean(p.kind)+' '+money(p.amountCents)).join(', '));
    for(const x of r.eventSales?.findings??[]){
      events.push(name+' · '+(x.occurredAt?time(x.occurredAt)+' · ':'')+clean(x.productName)+' · '+(x.code==='ZERO_VALUE_SALE'?'Μηδενική αξία':'Έλεγχος τιμής '+money(x.originalPriceCents)+' → '+money(x.finalPriceCents)));
    }
  }
  if(surpluses.length)lines.push('Καθαρά πλεονάσματα · '+surpluses.map(x=>x.name+' '+signed(x.d)).join(' • ')+(surpluses.length>1?' • Σύνολο '+signed(sum(surpluses.map(x=>x.d))):''));
  if(lines.at(-1)==='Διαφορές ανά βάρδια')lines.push('Δεν καταγράφηκε διαφορά μετρητών.');
  if(!multi&&integer(last.nextOpening)&&last.nextOpening===last.actualOperational)
    lines.push('Τελευταία παράδοση '+money(last.actualOperational)+' · Παραλαβή '+money(last.nextOpening)+' · Διαφορά 0,00 €');
  for(const pair of report.countingErrorCandidates??[])if(Math.abs(pair.previousDifferenceCents)>500&&Math.abs(pair.nextDifferenceCents)>500)
    lines.push('Έλεγχος συν–πλην · '+clean(pair.previousOperatorName)+' '+signed(pair.previousDifferenceCents)+' / '+clean(pair.nextOperatorName)+' '+signed(pair.nextDifferenceCents));
  lines.push('','Χειρόγραφο και σύστημα',...paperLines);
  if(evidence.notebookSectionsOmitted)lines.push('Επιπλέον ενότητες στο BackOffice · '+evidence.notebookSectionsOmitted);
  lines.push('','Κάρτες και EFTPOS','Κινήσεις πώλησης με κάρτα · '+totals('cardCount'));
  if(rows.every(x=>x.r.cardCents===0&&integer(x.f.eftposTotal)&&x.f.cardSales===x.f.eftposTotal&&!x.r.automaticAudit?.irisCents))lines.push('POS και δηλωμένα EFTPOS συμφωνούν · '+money(totals('cardSales')));
  if(missingCards.length)cards.push('Έλεγχος χωριστών αποδεικτικών EFTPOS · '+(missingCards.length===rows.length?'για κάθε χειριστή':missingCards.join(', ')));
  lines.push(...cards);
  if(provider.length)lines.push('','Netlink και PaySafe Cash',...provider);
  if(checks.length||events.length)lines.push('','Άλλες κινήσεις και έλεγχοι',...[...checks,...events].slice(0,12));
  if(checks.length+events.length>12)lines.push('Πρόσθετες κινήσεις στο BackOffice · '+(checks.length+events.length-12));
  lines.push('','Τα ποσά περιλαμβάνουν όλες τις βάρδιες της ημέρας. Διαφορές έως 5,00 € εμφανίζονται στη βάρδιά τους.');
  if(!evidence.complete)lines.push('Η διασταύρωση των συνημμένων δεν έχει ολοκληρωθεί.');
  lines.push(...content.disclosures);
  return lines.join('\n');
}


const escapeHtml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
function table(grid){
  const stats=grid[0].length===4;
  return '<table class="'+(stats?'stats':'shifts')+'" style="width:100%;border-collapse:collapse;font-size:14px">'+grid.map((cells,i)=>{
    const total=!stats&&i===grid.length-1,tag=i?'td':'th';
    return '<tr>'+cells.map((s,j)=>{
      const color=!stats&&j===5&&i?(s.startsWith('−')?'#a13231':s.startsWith('+')?'#00685e':'#142e44'):'#142e44';
      const style='padding:9px 5px;text-align:'+(j<2||stats?'left':'right')+';background:'+(total?'#e7f4f1':i?'white':'#eff4f8')+';border-bottom:1px solid #dce5eb;color:'+color+';font-weight:'+(total||stats||!i||j===5?'bold':'normal')+';font-size:'+(stats&&i?'19px':i?'14px':'12px');
      return '<'+tag+' style="'+style+'">'+escapeHtml(s)+'</'+tag+'>';
    }).join('')+'</tr>';
  }).join('')+'</table>';
}
export function briefHtml(text){
  if(typeof text!=='string'||!text.startsWith(title+'\n')||text.length>50000)return null;
  const lines=text.split('\n');
  if(!lines[2]||!lines.includes(headings.join('\t')))return null;
  let html='<!doctype html><html lang="el"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>@media(max-width:600px){.shifts,.stats{table-layout:fixed}.shifts td,.shifts th,.stats td,.stats th{font-size:11px!important;padding:6px 1px!important;overflow-wrap:anywhere}.shifts td:first-child,.shifts th:first-child{width:21%}.brief{padding:5px!important}}</style></head><body style="margin:0"><div class="brief" style="max-width:780px;padding:18px;margin:auto;font:15px/1.45 Arial,sans-serif;color:#142e44"><div style="background:#142e44;color:white;padding:13px;font-size:13px;font-weight:bold">'+title+'</div><h1 style="font-size:23px;margin:12px 0 0">'+escapeHtml(lines[1])+'</h1><div style="margin-bottom:16px">'+escapeHtml(lines[2])+'</div>';
  for(let i=3;i<lines.length;i++){
    if(!lines[i])continue;
    if(lines[i].includes('\t')){
      const grid=[];
      while(lines[i]?.includes('\t'))grid.push(lines[i++].split('\t'));
      i--;
      html+=table(grid);
    }else if(!lines[i-1]){
      const footer=lines[i].startsWith('Τα ποσά'),highlight=lines[i]==='Διαφορές ανά βάρδια'||lines[i]==='Τελικό αποτέλεσμα';
      html+='<div style="margin-top:15px;'+(highlight?'padding:12px;background:#e7f4f1;':footer?'border-top:1px solid #ccd7df;font-size:12px;color:#516575;padding-top:10px;':'')+'">';
      if(!footer)html+='<h2 style="margin:0 0 6px;font-size:17px;color:#00685e">'+escapeHtml(lines[i++])+'</h2>';
      while(lines[i]&&!lines[i].includes('\t'))html+='<div style="margin-bottom:5px">'+escapeHtml(lines[i++])+'</div>';
      i--;
      html+='</div>';
    }else html+='<p>'+escapeHtml(lines[i])+'</p>';
  }
  return html+'</div></body></html>';
}
