// Read-only final result for one cash day. It interprets already-calculated
// shift differences and evidence; it never changes amounts, reviews, payroll
// or financial finality. Every proposal stays visible for the owner to judge.
const integer=Number.isSafeInteger;
const number=new Intl.NumberFormat('el-GR',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=n=>number.format(Math.abs(n)/100)+' €';
const signed=n=>(n>0?'+':n<0?'−':'')+money(n);
export const COUNTING_TOLERANCE_PERCENT=10;
const nameTokens=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toUpperCase().split(/[^\p{L}]+/u).filter(t=>t.length>=3);
// Same person when any meaningful token of one name starts the other's
// (handwriting often shortens: «ΝΤΙΝΟΣ» = «ΝΤΙΝΟΣ ΠΑΝΑΓΙΩΤ»).
export function sameOperator(printed,system){
  const a=nameTokens(printed),b=nameTokens(system);
  if(!a.length||!b.length)return null;
  return a.some(x=>b.some(y=>x.startsWith(y)||y.startsWith(x)));
}

// rows: ordered shifts of one day.
// {id,name,differenceCents,numericValid,nextId,handoffCents,paper:{status,mismatches:[{label,paperCents,systemCents}],dateReview},
//  cardDifferenceCents,eftposKnown,okto:{paperCents,systemCents},issues:[string]}
export function cashFinalVerdict(rows){
  const byId=new Map(rows.map(row=>[row.id,row]));
  const state=new Map(rows.map(row=>[row.id,{row,adjusted:row.numericValid&&integer(row.differenceCents)?row.differenceCents:null,notes:[],paperErrors:[],checks:[...(row.issues||[])]}]));
  const handoffs=[];
  let dayCorrection=0,dayKnown=rows.length>0;

  // A handoff difference is the same correction δ for either side: if the
  // closing shift miscounted, its true result is d+δ; if the next shift wrote
  // a wrong opening, its true result is also d+δ. The side whose result moves
  // towards zero is proposed as the one that counted wrong.
  for(const row of rows){
    const delta=row.handoffCents;
    if(!integer(delta)||delta===0)continue;
    const next=byId.get(row.nextId),a=state.get(row.id),b=next?state.get(next.id):null;
    const entry={fromName:row.name,toName:next?.name||'επόμενη βάρδια',deltaCents:delta,attributedTo:null};
    // Inside the day the identity Σd+δ holds whoever miscounted; a handoff to
    // the next day only counts here when this shift is the one that miscounted.
    const gain=s=>s&&s.adjusted!==null?Math.abs(s.adjusted)-Math.abs(s.adjusted+delta):null;
    const gainA=gain(a),gainB=gain(b);
    let pick=null;
    if(b){if(gainA!==null&&gainB!==null)pick=gainA>gainB&&gainA>0?a:gainB>gainA&&gainB>0?b:null;}
    else if(gainA>0)pick=a;
    if(b||pick)dayCorrection+=delta;
    if(pick){
      entry.attributedTo=pick.row.name;
      pick.notes.push(`διόρθωση παράδοσης ${signed(delta)}`);
      pick.adjusted+=delta;
    }
    if(!entry.attributedTo){
      a.checks.push(`Διαφορά παράδοσης ${signed(delta)} προς ${entry.toName}: δεν προκύπτει ποιος μέτρησε λάθος`);
    }
    handoffs.push(entry);
  }

  // Opposite results of any two shifts of the day whose sum stays within the
  // tolerance of the larger amount are proposed as one counting mistake.
  const candidates=[];
  const values=[...state.values()].filter(s=>s.adjusted!==null&&s.adjusted!==0);
  for(let i=0;i<values.length;i++)for(let j=i+1;j<values.length;j++){
    const x=values[i],y=values[j];
    if(Math.sign(x.adjusted)===Math.sign(y.adjusted))continue;
    const net=x.adjusted+y.adjusted,limit=Math.max(Math.abs(x.adjusted),Math.abs(y.adjusted))*COUNTING_TOLERANCE_PERCENT/100;
    if(Math.abs(net)<=limit)candidates.push({x,y,net});
  }
  candidates.sort((p,q)=>Math.abs(p.net)-Math.abs(q.net)||rows.indexOf(p.x.row)-rows.indexOf(q.x.row));
  const paired=new Set(),counting=[];
  for(const c of candidates){
    if(paired.has(c.x)||paired.has(c.y))continue;
    paired.add(c.x);paired.add(c.y);
    counting.push({firstName:c.x.row.name,firstCents:c.x.adjusted,secondName:c.y.row.name,secondCents:c.y.adjusted,netCents:c.net});
  }

  for(const s of state.values()){
    const row=s.row,paper=row.paper||{status:'MISSING',mismatches:[]};
    if(!row.numericValid)s.checks.push('Χρειάζεται έλεγχος καταμέτρησης');
    if(paper.status==='MISSING')s.checks.push('Δεν βρέθηκε αναγνώσιμο χειρόγραφο');
    else if(paper.status==='UNASSIGNED')s.checks.push('Δεν βρέθηκε με βεβαιότητα ποιο χειρόγραφο αντιστοιχεί');
    for(const m of paper.mismatches||[]){
      // Expenses written on paper but not in the system (or the reverse) are a
      // writing mistake when the counted cash shows no matching shortage or
      // surplus: the money is where the system says.
      const gap=m.paperCents-m.systemCents;
      if(m.field==='expenses'&&s.adjusted!==null&&Math.abs(s.adjusted)*2<Math.abs(gap)){
        const owner=gap>0?rows.find(other=>other!==row&&(other.expenseItems||[]).includes(gap)):null;
        s.paperErrors.push(`${m.label}: χειρόγραφο ${money(m.paperCents)}, σύστημα ${money(m.systemCents)} (${signed(gap)}) · λάθος γραφής στο χαρτί, τα μετρητά της βάρδιας συμφωνούν`+
          (owner?` · τα ${money(gap)} είναι καταχωρισμένα στη βάρδια ${owner.name}`:''));
        continue;
      }
      s.checks.push(`${m.label}: χειρόγραφο ${money(m.paperCents)}, σύστημα ${money(m.systemCents)} (${signed(m.paperCents-m.systemCents)})`);}
    if(paper.printedOperator&&row.systemOperator&&sameOperator(paper.printedOperator,row.systemOperator)===false)
      s.checks.push(`Όνομα στο χαρτί «${paper.printedOperator}», στη βάρδια του συστήματος ${row.systemOperator}: πιθανή χρήση κωδικού άλλου υπαλλήλου`);
    if(paper.dateReview)s.checks.push('Η ημερομηνία στο χειρόγραφο διαβάστηκε διαφορετικά');
    if(!row.eftposKnown)s.checks.push('Λείπει το σύνολο EFTPOS');
    else if(integer(row.cardDifferenceCents)&&row.cardDifferenceCents!==0)s.checks.push(`POS–EFTPOS ${signed(row.cardDifferenceCents)}`);
    const okto=row.okto||{};
    if(integer(okto.paperCents)&&integer(okto.systemCents)&&okto.paperCents!==okto.systemCents)s.checks.push(`OKTO: αναλυτική ${money(okto.paperCents)}, σύστημα ${money(okto.systemCents)} (${signed(okto.paperCents-okto.systemCents)})`);
    else if(!integer(okto.paperCents)&&integer(okto.systemCents)&&okto.systemCents>0)s.checks.push(`OKTO ${money(okto.systemCents)} στο σύστημα χωρίς αναλυτική στη φωτογραφία`);
    else if(integer(okto.paperCents)&&okto.paperCents>0&&!integer(okto.systemCents))s.checks.push(`OKTO ${money(okto.paperCents)} στην αναλυτική χωρίς καταχώριση στο σύστημα`);
  }

  const shifts=[...state.values()].map(s=>({
    name:s.row.name,
    resultCents:s.adjusted,
    countingPair:counting.find(p=>p.firstName===s.row.name||p.secondName===s.row.name)||null,
    notes:s.notes,
    checks:s.checks,
    paperErrors:s.paperErrors,
    paperStatus:s.row.paper?.status||'MISSING'
  }));
  if(shifts.some(s=>s.resultCents===null))dayKnown=false;
  const raw=dayKnown?rows.reduce((total,row)=>total+row.differenceCents,0):null;
  const dayCents=dayKnown?raw+dayCorrection:null;
  const checkCount=shifts.reduce((n,s)=>n+s.checks.length,0);
  return {dayCents,shifts,handoffs,counting,checkCount,
    status:dayCents===null?'REVIEW':dayCents===0&&checkCount===0?'AGREES':checkCount===0?'DIFFERENCE':'DIFFERENCE_WITH_CHECKS'};
}

export function cashFinalVerdictText(verdict){
  const lines=['Τελικό αποτέλεσμα'];
  const d=verdict.dayCents;
  lines.push(d===null?'Ημέρα · Δεν βγαίνει ποσό μέχρι να ελεγχθούν οι βάρδιες που σημειώνονται'
    :d===0?'Ημέρα · Το ταμείο συμφωνεί (0,00 €)'
    :`Ημέρα · ${d>0?'Πλεόνασμα':'Έλλειμμα'} ${signed(d)}`);
  for(const s of verdict.shifts){
    const result=s.resultCents===null?'προς έλεγχο':s.resultCents===0?'0,00 €':signed(s.resultCents);
    const extras=[...s.notes];
    if(s.countingPair){
      const p=s.countingPair,other=p.firstName===s.name?p.secondName:p.firstName;
      extras.push(`λάθος μέτρημα με ${other}, καθαρό ${p.netCents===0?'0,00 €':signed(p.netCents)}`);
    }
    const ok=s.checks.length?`${s.checks.length} ${s.checks.length===1?'έλεγχος':'έλεγχοι'}`:s.paperErrors?.length?'μετρητά σωστά, λάθος γραφής στο χαρτί':'όλα συμφωνούν';
    lines.push(`${s.name} · ${result}${extras.length?' ('+extras.join(', ')+')':''} · ${ok}`);
  }
  for(const h of verdict.handoffs){
    lines.push(h.attributedTo
      ?`Παράδοση ${h.fromName} → ${h.toName} · διαφορά ${signed(h.deltaCents)} · την αναλογούμε σε ${h.attributedTo}`
      :`Παράδοση ${h.fromName} → ${h.toName} · διαφορά ${signed(h.deltaCents)} · προς έλεγχο`);
  }
  for(const p of verdict.counting)
    lines.push(`Λάθος μέτρημα · ${p.firstName} ${signed(p.firstCents)} / ${p.secondName} ${signed(p.secondCents)} · καθαρή διαφορά ${p.netCents===0?'0,00 €':signed(p.netCents)}`);
  const checks=verdict.shifts.flatMap(s=>s.checks.map(c=>`${s.name} · ${c}`));
  if(checks.length){
    lines.push('Προς έλεγχο');
    lines.push(...checks.slice(0,15));
    if(checks.length>15)lines.push(`Ακόμη ${checks.length-15} στο BackOffice`);
  }
  const paperErrors=verdict.shifts.flatMap(s=>(s.paperErrors||[]).map(c=>`${s.name} · ${c}`));
  if(paperErrors.length){
    lines.push('Λάθη γραφής στο χαρτί');
    lines.push(...paperErrors.slice(0,10));
  }
  lines.push(`Λάθος μέτρημα θεωρείται πλεόνασμα και έλλειμμα βαρδιών της ίδιας μέρας με διαφορά έως ${COUNTING_TOLERANCE_PERCENT}%. Οι προτάσεις δεν αλλάζουν τα ποσά των βαρδιών.`);
  return lines;
}
