// Presentation only. Never combine an adjacent shift outside the report with a daily total.
const amount=cents=>(cents/100).toLocaleString('el-GR',{style:'currency',currency:'EUR',signDisplay:'exceptZero'});
const time=new Intl.DateTimeFormat('el-GR',{timeZone:'Europe/Athens',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function dailyMailSummary(report){
  const rows=report.rows.filter(row=>row.status!=='NOT_APPLICABLE');
  if(!rows.length)return [];
  const total=rows.reduce((sum,row)=>sum+row.initialCents,0);
  const known=rows.every(row=>Number.isSafeInteger(row.initialCents))&&Number.isSafeInteger(total);
  const lines=[report.storeName+' · ΣΥΝΟΨΗ ΒΑΡΔΙΩΝ',
    known?'Άθροισμα αρχικών διαφορών μετρητών   '+amount(total):'Εκκρεμούν στοιχεία για το σύνολο μετρητών.',
    'Περιλαμβάνονται και οι βάρδιες υπό έλεγχο. Δεν γίνεται συμψηφισμός ή καταλογισμός.',''];
  for(const row of rows){
    const hours=[row.openedAt,row.closedAt].every(t=>t&&Number.isFinite(+new Date(t)))?
      time.format(new Date(row.openedAt))+'–'+time.format(new Date(row.closedAt))+' · ':'';
    lines.push(hours+row.operatorName+'   '+(Number.isSafeInteger(row.initialCents)?amount(row.initialCents):'προς έλεγχο')+
      (row.reviewed||row.automaticallyCalculated?'':'  (εκκρεμεί)'));
  }
  lines.push(rows.every(row=>row.cardCents===0)?'Κάρτες · POS και δηλωμένα EFTPOS συμφωνούν σε όλες τις βάρδιες.':
    'Κάρτες · Δες τις διαφορές ή τα ελλιπή στοιχεία ανά βάρδια.','','ΑΝΑΛΥΤΙΚΟΣ ΕΛΕΓΧΟΣ');
  return lines;
}
export function dailyMailDetail(text){
  return text.replace(/ · κίνηση (?:pay|credit)_[0-9a-f]{64}(?=:)/gi,'')
    .replace(/(?: · συναλλαγή | \()[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\)?/gi,'')
    .replace('Εκκρεμούν 1 βάρδιες· δεν περιλαμβάνονται στα ελεγμένα σύνολα.','Εκκρεμεί μία βάρδια. Τα ποσά της δεν περιλαμβάνονται στα ελεγμένα σύνολα.');
}
