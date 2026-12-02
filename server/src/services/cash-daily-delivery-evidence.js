import {z} from 'zod';
import {notebookFieldLabels,notebookSectionLimit} from './cash-paper-shift-candidates.js';

const sources={
  OPENING_CASH:'Άνοιγμα ταμείου',
  CLOSING_CASH:'Κλείσιμο ταμείου',
  POS:'POS',
  EXPENSE:'Κίνηση εξόδου',
  BANK_DEPOSIT:'Καταχώριση τραπεζικής κατάθεσης',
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
  OKTO_SOURCE_UNAVAILABLE:'Λείπει η αντίστοιχη κίνηση OKTO για διασταύρωση',
  BANK_PROOF_UNVERIFIED:'Λείπει επιβεβαιωμένο ποσό τραπεζικού αποδεικτικού',
  BANK_PROOF_DIFFERS:'Διαφορά στο τραπεζικό αποδεικτικό',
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
  status:z.enum(['MATCHED','EFTPOS_TOTAL_DIFFERS','POS_TOTAL_DIFFERS','NETLINK_SUBTOTAL_COMPARISON','OKTO_EXPENSE_CORROBORATION','BANK_PROOF_MATCHED','BANK_PROOF_DIFFERS']),
  amountCents:cents,
  recordedAmountCents:cents
}).strict().refine(item=>item.status!=='BANK_PROOF_DIFFERS'||Number.isSafeInteger(item.amountCents-item.recordedAmountCents))).max(30);
const notebookSectionSchema=z.object({
  firstLine:count.min(1).max(60),
  lastLine:count.min(1).max(60),
  printedOperator:z.string().min(1).max(100).regex(/^[\p{L}\p{M} ]+$/u).nullable(),
  hasFullPrintedDate:z.boolean(),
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
  shifts:z.array(z.object({
    sessionId:z.string().min(1).max(200),
    unresolved:issueCounts,
    comparisons,
    handwrittenCandidates:count.positive().optional(),
    omittedComparisons:count,
    netlink:z.object({completedCount:count,reviewCount:count,amountCents:cents.nullable()}).strict().nullable()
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

export function projectDailyCashEvidence(paper,netlink,sessionIds){
  const unassigned=new Map();
  const shifts=new Map(sessionIds.map(sessionId=>[sessionId,{
    sessionId,unresolved:new Map(),comparisons:[],omittedComparisons:0,netlink:netlink.get(sessionId)??null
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
    const ledgerMatch=['EXPENSE','BANK_DEPOSIT'].includes(item.kind)&&item.evidenceBasis==='LEDGER_TRANSACTION';
    const status=item.status==='MATCHED'&&(['SHIFT_TOTAL','SHIFT_BOUNDARY'].includes(item.evidenceBasis)||ledgerMatch)
      ?'MATCHED':item.reason;
    if(!['MATCHED','EFTPOS_TOTAL_DIFFERS','POS_TOTAL_DIFFERS','NETLINK_SUBTOTAL_COMPARISON','OKTO_EXPENSE_CORROBORATION','BANK_PROOF_MATCHED','BANK_PROOF_DIFFERS'].includes(status))continue;
    const recordedAmountCents=['MATCHED','OKTO_EXPENSE_CORROBORATION'].includes(status)?item.amountCents:item.recordedAmountCents;
    if(!Number.isSafeInteger(recordedAmountCents))continue;
    if(shift.comparisons.length===30){shift.omittedComparisons++;continue;}
    shift.comparisons.push({kind:item.kind,status,amountCents:item.amountCents,recordedAmountCents});
  }
  const notebookSections=(paper.notebookSections??[]).map(section=>{
    const inReport=shifts.has(section.sessionId);
    return {...section,sessionId:inReport?section.sessionId:null,matched:inReport&&section.matched};
  });
  return dailyCashEvidenceSchema.parse({complete:paper.coverage.complete,unassigned:counts(unassigned),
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
    lines.push(row.day+' · '+row.shiftLabel+' · '+row.terminalPos);
    if(shift.handwrittenCandidates){
      lines.push('Χειριστής POS: '+row.operatorName+' · Προτεινόμενες αντιστοιχίσεις χειρογράφου: '+shift.handwrittenCandidates+' · προς έλεγχο.');
    }
    for(const section of notebookByShift.get(shift.sessionId)??[])lines.push(...notebookSectionText(section));
    if(shift.unresolved.length)lines.push('Εκκρεμεί: '+issueText(shift.unresolved));
    for(const item of shift.comparisons){
      const source=item.status.startsWith('BANK_PROOF_')?'Τραπεζικό αποδεικτικό':item.status==='OKTO_EXPENSE_CORROBORATION'?'Καταχωρισμένο έξοδο OKTO':item.status==='NETLINK_SUBTOTAL_COMPARISON'?'Ονομαστική αξία Netlink':sources[item.kind];
      lines.push(source+' · συνημμένο '+money(item.amountCents)+' · καταγεγραμμένο '+money(item.recordedAmountCents)
        +(item.status==='BANK_PROOF_MATCHED'?' · συμφωνεί με την κατάθεση':item.status==='BANK_PROOF_DIFFERS'?' · διαφορά ποσού '+money(item.amountCents-item.recordedAmountCents):item.status==='OKTO_EXPENSE_CORROBORATION'?' · συμφωνεί με την εγγραφή εξόδου':item.status==='MATCHED'?(item.kind==='BANK_DEPOSIT'?' · συμφωνεί με την εγγραφή ταμείου':' · συμφωνεί'):['POS_TOTAL_DIFFERS','EFTPOS_TOTAL_DIFFERS'].includes(item.status)?' · Χρειάζεται έλεγχο με το αναλυτικό.':' · εκκρεμεί διασταύρωση'));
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
