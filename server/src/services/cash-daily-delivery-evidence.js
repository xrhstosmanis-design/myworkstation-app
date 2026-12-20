import {shiftFigures} from './cash-owner-brief.js';
import {z} from 'zod';
import {matchPrepaidRows} from './cash-prepaid-analytic.js';
import {notebookFieldLabels,notebookSectionLimit} from './cash-paper-shift-candidates.js';

const sources={
  OPENING_CASH:'Άνοιγμα ταμείου',
  CLOSING_CASH:'Κλείσιμο ταμείου',
  POS:'POS',
  EFTPOS:'EFTPOS',
  PREPAID:'Προπληρωμένες κάρτες'
};
const issues={
  UNCERTAIN_LINE:'Αβέβαιη ανάγνωση γραμμής',
  DOCUMENT_DATE_UNREADABLE:'Μη αναγνώσιμη ημερομηνία',
  LINE_TIME_UNREADABLE:'Μη αναγνώσιμη ώρα',
  AMBIGUOUS_MATCH:'Περισσότερες από μία πιθανές αντιστοιχίσεις',
  NO_MATCHING_RECORDED_MOVEMENT:'Χρειάζεται αντιστοίχιση με κίνηση',
  REPEATED_LINE_MATCH:'Πολλαπλές γραμμές αντιστοιχούν στην ίδια κίνηση',
  OTHER:'Χρειάζεται έλεγχος συνημμένου'
};
const count=z.number().int().nonnegative().safe();
const cents=z.number().int().safe();
const issueCounts=z.array(z.object({
  reason:z.enum(Object.keys(issues)),
  count:count.positive()
}).strict()).max(Object.keys(issues).length);
const comparisons=z.array(z.object({
  kind:z.enum(Object.keys(sources)),
  status:z.enum(['MATCHED','EFTPOS_TOTAL_DIFFERS','NETLINK_SUBTOTAL_COMPARISON']),
  amountCents:cents,
  recordedAmountCents:cents
}).strict()).max(30);
const notebookSectionSchema=z.object({
  firstLine:count.min(1).max(60),
  lastLine:count.min(1).max(60),
  printedOperator:z.string().min(1).max(100).regex(/^[\p{L}\p{M} ]+$/u).nullable(),
  hasFullPrintedDate:z.boolean(),
  dateReview:z.boolean().optional(),
  values:z.array(z.object({
    field:z.enum(Object.keys(notebookFieldLabels)),
    amountCents:cents.nullable()
  }).strict()).min(1).max(Object.keys(notebookFieldLabels).length),
  filename:z.string().min(1).max(180),
  sessionId:z.string().min(1).max(200).nullable(),
  hasReadableTime:z.boolean(),
  matched:z.boolean()
}).strict().refine(section=>section.lastLine>=section.firstLine&&new Set(section.values.map(value=>value.field)).size===section.values.length);

export const dailyCashEvidenceSchema=z.object({
  complete:z.boolean(),
  unassigned:issueCounts,
  prepaidUnassigned:count.optional(),
  shifts:z.array(z.object({
    sessionId:z.string().min(1).max(200),
    unresolved:issueCounts,
    comparisons,
    handwrittenCandidates:count.positive().optional(),
    omittedComparisons:count,
    figures:z.object({
      openingOperational:cents.nullable(),actualOperational:cents.nullable(),expenses:cents.nullable(),
      cashSales:cents.nullable(),cardSales:cents.nullable(),eftposTotal:cents.nullable(),
      saleTotal:cents.nullable(),cardCount:count,openingSafe:cents.nullable(),closingSafe:cents.nullable(),
      nextOpening:cents.nullable(),nextSessionId:z.string().min(1).max(200).nullable().optional(),oktoCents:cents.nullable().optional(),expenseItems:z.array(cents).max(60).optional(),paySafe:z.array(z.object({id:z.string().min(1).max(200),amount:cents}).strict()).max(30)
    }).strict().optional(),
    netlink:z.object({completedCount:count,reviewCount:count,amountCents:cents.nullable()}).strict().nullable(),
    prepaid:z.object({paperCents:cents,matchedCents:cents,unmatched:z.array(z.object({minute:z.string().regex(/^\d{2}:\d{2}$/),amountCents:cents,label:z.string().max(80)}).strict()).max(20)}).strict().optional()
  }).strict()).min(1).max(200),
  notebookSections:z.array(notebookSectionSchema).min(1).max(notebookSectionLimit).optional(),
  notebookSectionsOmitted:count.optional()
}).strict().refine(evidence=>{
  if(Boolean(evidence.notebookSections)!==(evidence.notebookSectionsOmitted!==undefined))return false;
  const shifts=new Map(evidence.shifts.map(shift=>[shift.sessionId,shift]));
  return (evidence.notebookSections??[]).every(section=>{
    if(section.matched)return section.hasFullPrintedDate&&section.hasReadableTime&&shifts.has(section.sessionId);
    return section.sessionId===null||Boolean(shifts.get(section.sessionId)?.handwrittenCandidates);
  });
});

function addIssue(group,reason){
  const key=Object.hasOwn(issues,reason)?reason:'OTHER';
  group.set(key,(group.get(key)||0)+1);
}
const counts=group=>Object.keys(issues).filter(key=>group.has(key)).map(reason=>({reason,count:group.get(reason)}));

export function projectDailyCashEvidence(paper,netlink,sessionIds,sessions,exactCents,prepaidSales=new Map()){
  const unassigned=new Map();
  const shifts=new Map(sessionIds.map(sessionId=>[sessionId,{
    sessionId,...(sessions?.get(sessionId)?.automaticSnapshot?{figures:shiftFigures(sessions.get(sessionId),sessions,exactCents)}:{}),unresolved:new Map(),comparisons:[],omittedComparisons:0,netlink:netlink.get(sessionId)??null
  }]));
  for(const candidate of paper.shiftCandidates??[]){
    const shift=shifts.get(candidate.sessionId);
    if(!shift||candidate.status!=='UNVERIFIED_CANDIDATE')continue;
    shift.handwrittenCandidates=(shift.handwrittenCandidates??0)+1;
  }
  for(const item of paper.items){
    const shift=shifts.get(item.sessionId);
    if(item.status==='UNRESOLVED')addIssue(shift?.unresolved??unassigned,item.reason);
    if(!shift||!Object.hasOwn(sources,item.kind)||!Number.isSafeInteger(item.amountCents))continue;
    const status=item.status==='MATCHED'&&['SHIFT_TOTAL','SHIFT_BOUNDARY'].includes(item.evidenceBasis)
      ?'MATCHED':item.reason;
    if(!['MATCHED','EFTPOS_TOTAL_DIFFERS','NETLINK_SUBTOTAL_COMPARISON'].includes(status))continue;
    const recordedAmountCents=status==='MATCHED'?item.amountCents:item.recordedAmountCents;
    if(!Number.isSafeInteger(recordedAmountCents))continue;
    if(shift.comparisons.length===30){shift.omittedComparisons++;continue;}
    shift.comparisons.push({kind:item.kind,status,amountCents:item.amountCents,recordedAmountCents});
  }
  // Printed TORA/OKTO rows of this day, each matched to a POS sale of the same
  // shift by card name and amount.
  let prepaidUnassigned=0;
  for(const [sessionId,shift] of shifts){
    const rows=(paper.prepaidRows??[]).filter(row=>row.sessionId===sessionId);
    if(!rows.length)continue;
    const matched=matchPrepaidRows(rows,prepaidSales.get(sessionId));
    shift.prepaid={paperCents:matched.reduce((t,r)=>t+r.amountCents,0),matchedCents:matched.filter(r=>r.matched).reduce((t,r)=>t+r.amountCents,0),
      unmatched:matched.filter(r=>!r.matched).slice(0,20).map(({minute,amountCents,label})=>({minute,amountCents,label}))};
  }
  prepaidUnassigned=(paper.prepaidRows??[]).filter(row=>!row.sessionId||!shifts.has(row.sessionId)).length;
  const notebookSections=(paper.notebookSections??[]).map(section=>{
    const inReport=shifts.has(section.sessionId);
    return {...section,sessionId:inReport?section.sessionId:null,matched:inReport&&section.matched};
  });
  return dailyCashEvidenceSchema.parse({complete:paper.coverage.complete,unassigned:counts(unassigned),...(prepaidUnassigned?{prepaidUnassigned}:{}),
    shifts:[...shifts.values()].map(shift=>({...shift,unresolved:counts(shift.unresolved)})),
    ...(notebookSections.length?{notebookSections,notebookSectionsOmitted:paper.notebookSectionsOmitted}:{})});
}

const money=value=>new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR'}).format(value/100);
const issueText=group=>group.map(({reason,count})=>issues[reason]+' ('+count+')').join(', ');

function notebookSectionText(section){
  const values=section.values.map(({field,amountCents})=>
    notebookFieldLabels[field]+' '+(amountCents===null?'προς έλεγχο':money(amountCents)));
  const missing=[
    ...(!section.hasFullPrintedDate?['Η ημερομηνία χρειάζεται έλεγχο']:[]),
    ...(!section.hasReadableTime?['Η ώρα χρειάζεται έλεγχο']:[])
  ];
  return [
    'Τετράδιο · '+section.filename+' · γραμμές '+section.firstLine+'–'+section.lastLine+
      (section.matched?' · Συσχέτιση με καταγεγραμμένες κινήσεις':' · Προς έλεγχο'),
    'Όνομα στο τετράδιο · '+(section.printedOperator??'Χρειάζεται έλεγχο')+' · '+values.join(' · '),
    ...missing
  ];
}

export function dailyCashEvidenceText(evidence,report){
  const lines=['Διασταύρωση αποθηκευμένων χειρογράφων, POS, EFTPOS και Netlink',
    report.storeName+' · '+report.period.from+' — '+report.period.to];
  if(!evidence.complete)lines.push('Η διασταύρωση των συνημμένων παραμένει σε εκκρεμότητα.');
  if(evidence.unassigned.length)lines.push('Χωρίς ασφαλή αντιστοίχιση βάρδιας · '+issueText(evidence.unassigned));
  const notebookByShift=new Map();
  for(const section of evidence.notebookSections??[]){
    const group=notebookByShift.get(section.sessionId)??[];
    group.push(section);
    notebookByShift.set(section.sessionId,group);
  }
  const rows=new Map(report.rows.map(row=>[row.sessionId,row]));
  for(const shift of evidence.shifts){
    const row=rows.get(shift.sessionId);
    lines.push(row.day+' · '+row.shiftLabel+' · '+row.terminalPos+(row.operatorName?' · '+row.operatorName:''));
    if(shift.handwrittenCandidates){
      lines.push('Χειριστής POS: '+row.operatorName+' · Προτεινόμενες αντιστοιχίσεις χειρογράφου: '+shift.handwrittenCandidates+' · προς έλεγχο.');
    }
    for(const section of notebookByShift.get(shift.sessionId)??[])lines.push(...notebookSectionText(section));
    if(shift.unresolved.length)lines.push('Εκκρεμεί: '+issueText(shift.unresolved));
    for(const item of shift.comparisons){
      const source=item.status==='NETLINK_SUBTOTAL_COMPARISON'?'Ονομαστική αξία Netlink':sources[item.kind];
      lines.push(source+' · συνημμένο '+money(item.amountCents)+' · καταγεγραμμένο '+money(item.recordedAmountCents)
        +(item.status==='MATCHED'?' · συμφωνεί':item.status==='EFTPOS_TOTAL_DIFFERS'?' · Χρειάζεται έλεγχο με το αναλυτικό.':' · εκκρεμεί διασταύρωση'));
    }
    if(shift.omittedComparisons)lines.push('Πρόσθετες συγκρίσεις στο BackOffice: '+shift.omittedComparisons);
    if(shift.netlink?.completedCount&&shift.netlink.amountCents!==null){
      lines.push('Καταγεγραμμένο υποσύνολο Netlink · '+money(shift.netlink.amountCents)+' · '+shift.netlink.completedCount+' κινήσεις.');
    }
    if(shift.netlink?.reviewCount)lines.push('Κινήσεις Netlink προς διασταύρωση: '+shift.netlink.reviewCount);
    if(!shift.netlink)lines.push('Δεν τεκμηριώθηκε συσχετισμένο υποσύνολο Netlink για τη βάρδια.');
  }
  const unassigned=notebookByShift.get(null);
  if(unassigned?.length){
    lines.push('Ενότητες τετραδίου χωρίς ασφαλή αντιστοίχιση βάρδιας');
    for(const section of unassigned)lines.push(...notebookSectionText(section));
  }
  if(evidence.notebookSectionsOmitted)lines.push('Πρόσθετες ενότητες τετραδίου · '+evidence.notebookSectionsOmitted);
  return lines;
}
