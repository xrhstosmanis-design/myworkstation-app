import {exactCents,hash} from './cash-reconciliation-contract.js';

const normalized=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLocaleUpperCase('el-GR').trim().replace(/\s+/g,' ');
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Athens',year:'numeric',month:'2-digit',day:'2-digit'});
function day(value){
 if(!value)return null;const d=new Date(value);if(!Number.isFinite(+d))return null;
 const p=Object.fromEntries(formatter.formatToParts(d).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`;
}
const months=[['ΙΑΝΟΥΑΡΙΟΣ','ΙΑΝΟΥΑΡΙΟΥ'],['ΦΕΒΡΟΥΑΡΙΟΣ','ΦΕΒΡΟΥΑΡΙΟΥ'],['ΜΑΡΤΙΟΣ','ΜΑΡΤΙΟΥ'],['ΑΠΡΙΛΙΟΣ','ΑΠΡΙΛΙΟΥ'],['ΜΑΙΟΣ','ΜΑΙΟΥ'],['ΙΟΥΝΙΟΣ','ΙΟΥΝΙΟΥ'],['ΙΟΥΛΙΟΣ','ΙΟΥΛΙΟΥ'],['ΑΥΓΟΥΣΤΟΣ','ΑΥΓΟΥΣΤΟΥ'],['ΣΕΠΤΕΜΒΡΙΟΣ','ΣΕΠΤΕΜΒΡΙΟΥ'],['ΟΚΤΩΒΡΙΟΣ','ΟΚΤΩΒΡΙΟΥ'],['ΝΟΕΜΒΡΙΟΣ','ΝΟΕΜΒΡΙΟΥ'],['ΔΕΚΕΜΒΡΙΟΣ','ΔΕΚΕΜΒΡΙΟΥ']];
function partialDate(value){
 const s=normalized(value),numeric=s.match(/^(\d{1,2})[/.-](\d{1,2})$/),greek=s.match(/^(\d{1,2}) ([Α-Ω]+)$/);
 const d=Number(numeric?.[1]||greek?.[1]),m=numeric?Number(numeric[2]):greek?months.findIndex(names=>names.includes(greek[2]))+1:0;
 if(!d||!m||m>12||d>new Date(Date.UTC(2000,m,0)).getUTCDate())return null;
 return `${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
function field(line){
 const typed={OPENING_CASH:'openingOperational',CLOSING_CASH:'actualOperational',POS:'cardSales',EFTPOS:'eftposTotal'};
 if(typed[line.kind])return typed[line.kind];
 if(!['OTHER','EXPENSE'].includes(line.kind))return null;
 let label=normalized(line.label),amount=normalized(line.amountText);
 if(amount&&label.endsWith(amount))label=label.slice(0,-amount.length).trim();
 label=label.replace(/[.\/\s:]/g,'');
 if(line.kind==='EXPENSE')return ['ΕΞΟΔΑ','ΣΥΝΟΛΟΕΞΟΔΩΝ'].includes(label)?'expenses':null;
 if(['ΑΡΧ','ΑΡΧΙΚΟ','ΑΡΧΙΚΟΤΑΜΕΙΟ','ΑΡΧΤΑΜ','ΑΡΧΤΑΜΕΙΟΥ','ΑΡΧΤΑΜΕΙΟ','ΑΡΧΤ'].includes(label))return 'openingOperational';
 if(line.kind==='EXPENSE')return ['ΕΞΟΔΑ','ΣΥΝΟΛΟΕΞΟΔΩΝ'].includes(label)?'expenses':null;
 return {POS:'cardSales',EFTPOS:'eftposTotal',ΕΞΟΔΑ:'expenses',ΣΥΝΟΛΟΕΞΟΔΩΝ:'expenses'}[label]||null;
}

function sectionRanges(lines){
 const starts=[];
 lines.forEach((line,index)=>{if(field(line)==='openingOperational')starts.push(index);});
 return starts.map((from,index)=>({from,to:starts[index+1]??lines.length}));
}

const isOperatorHeading=heading=>normalized(heading?.label).startsWith('ΧΕΙΡΙΣΤΗΣ:');

function sectionHeadingLabel(heading){
 if(heading?.kind!=='OTHER'||heading.uncertain||heading.requiresReview||
    heading.amountText!==null||heading.quantityText!==null||heading.timeText!==null)return null;
 return heading.label;
}

function printedSectionName(heading){
 const label=sectionHeadingLabel(heading);
 if(!label||!/^ΧΕΙΡΙΣΤΗΣ:\s*[\p{L} .]+$/u.test(normalized(label)))return null;
 // Abbreviated surnames are common on paper («ΑΝΤΩΝΗΣ Κ.»).
 const name=label.slice(label.indexOf(':')+1).replace(/\./g,' ').trim().replace(/ +/g,' ');
 return name.length<=100&&/^[\p{L}\p{M} ]+$/u.test(name)?name:null;
}

export const notebookFieldLabels={
 openingOperational:'Αρχικό ταμείο',
 actualOperational:'Κλείσιμο ταμείου',
 cardSales:'POS',
 eftposTotal:'EFTPOS',
 netlink:'Netlink',
 okto:'OKTO',
 expenses:'Σύνολο εξόδων',
 countedOperational:'Φύλαξη + Κέρματα + Συρτάρι'
};
// The operational cash is drawer + custody + coins (the safe is not counted).
const countedParts=[['custody',/ΦΥΛΑΞ/],['coins',/ΚΕΡΜΑΤ/],['drawer',/ΣΥΡΤΑΡ/]];
function countedSum(lines){
 const found=new Map();
 for(const line of lines){
  if(line.kind!=='CASHBOX')continue;
  const label=normalized(line.label),part=countedParts.find(([,re])=>re.test(label));
  if(!part)continue;
  const ok=!line.uncertain&&!line.requiresReview&&line.quantityText===null&&Number.isSafeInteger(line.amountCents)&&line.amountCents>=0;
  found.set(part[0],found.has(part[0])||!ok?null:line.amountCents);
 }
 if(found.size!==3||[...found.values()].some(v=>v===null))return null;
 const total=[...found.values()].reduce((a,b)=>a+b,0);
 return total>0&&Number.isSafeInteger(total)?total:null;
}
export const notebookSectionLimit=30;

// The current report may show what was read under a confirmed scope while
// keeping the printed date independent of a day-month or a Chat declaration.
export function observeHandwrittenSections({extraction,storedDate,cashDay,declaredForDay}){
 if(!cashDay)return [];
 const partial=partialDate(extraction.dateText);
 const dateFits=storedDate ? storedDate===cashDay :
  partial ? partial===cashDay.slice(5) : !extraction.dateText?.trim()&&declaredForDay;
 // A photo submitted from the POS for this cash day whose printed day of month
 // matches, but whose month or year was misread, stays visible for review.
 const dateReview=!dateFits&&declaredForDay&&Number(normalized(extraction.dateText).match(/^(\d{1,2})(?:[/.-]|\s|$)/)?.[1])===Number(cashDay.slice(8));
 if(!dateFits&&!dateReview)return [];
 return sectionRanges(extraction.lines).map(({from,to})=>{
  const heading=extraction.lines[from-1];
  const firstLine=isOperatorHeading(heading)?from:from+1;
  const lastLine=to<extraction.lines.length&&to-1>from&&isOperatorHeading(extraction.lines[to-1])?to-1:to;
  const values=new Map();
  for(const line of extraction.lines.slice(from,lastLine)){
   const label=normalized(line.label);
   const key=line.kind==='PREPAID'&&/^NET\s*LINK\s*:?$/.test(label)?'netlink':
    line.kind==='PREPAID'&&/(?:^|[^\p{L}])(?:OKTO|OCTO|ΟΚΤΟ)(?![\p{L}])/u.test(label)&&(/ΣΥΝΟΛΟ|TOTAL/.test(label)||/^(?:OKTO|OCTO|ΟΚΤΟ)\s*:?$/u.test(label))?'okto':field(line);
   if(!key)continue;
   const amount=!line.uncertain&&!line.requiresReview&&line.quantityText===null&&Number.isSafeInteger(line.amountCents)?line.amountCents:null;
   values.set(key,values.has(key)?null:amount);
  }
  const counted=countedSum(extraction.lines.slice(from,lastLine));
  if(counted!==null)values.set('countedOperational',counted);
  return {
   openingLine:from,firstLine,lastLine,printedOperator:printedSectionName(heading),hasFullPrintedDate:Boolean(storedDate)&&!dateReview,...(dateReview?{dateReview:true}:{}),
   values:[...values].map(([field,amountCents])=>({field,amountCents}))
  };
 });
}

// Suggestions only: never replace timed corroboration, printed dates, financial
// evidence coverage or human review. Each section needs two distinct exact fields.
export function handwrittenShiftCandidates({scope,extraction,originals,selectedIds,modelDocumentDate=null}){
 if(modelDocumentDate!==null&&modelDocumentDate!==extraction.documentDate)return [];
 const printedDate=extraction.documentDate,partial=printedDate?null:extraction.documentDate===null?partialDate(extraction.dateText):null;
 if(!printedDate&&!partial)return [];
 const selected=new Set(selectedIds),result=[];
 for(const {from,to} of sectionRanges(extraction.lines)){
  const opening=extraction.lines[from];
  if(opening.requiresReview||opening.uncertain||!Number.isSafeInteger(opening.amountCents)||opening.amountCents<=0)continue;
  const fields=new Map();let conflict=false;
  for(let index=from;index<to;index++){
   const line=extraction.lines[index],key=field(line);if(!key)continue;
   if(line.requiresReview||line.uncertain||line.quantityText!==null||line.timeText!==null||!Number.isSafeInteger(line.amountCents)){conflict=true;break;}
   if(fields.has(key)){conflict=true;break;}fields.set(key,{field:key,line:index,amountCents:line.amountCents});
  }
  if(conflict||fields.size<2||![...fields.values()].some(f=>f.field!=='openingOperational'&&f.amountCents>0))continue;
  const heading=extraction.lines[from-1];
  const printedName=normalized(sectionHeadingLabel(heading)).match(/^ΧΕΙΡΙΣΤΗΣ:\s*([\p{L} ]+)$/u)?.[1];
  const nameParts=printedName?.split(' ').filter(Boolean)??[];
  if(isOperatorHeading(heading)&&!nameParts.length)continue;
  const candidates=originals.filter(original=>{
   const s=original.session,opened=day(s.openedAt),closed=day(s.closedAt);
   if(s.companyId!==scope.companyId||s.storeId!==scope.storeId||s.status!=='CLOSED'||!s.id||!s.terminalPos||!original.sourceHash||!opened||!closed||new Date(s.closedAt)<new Date(s.openedAt))return false;
   if(printedDate?opened!==printedDate:opened.slice(5)!==partial)return false;
   const operatorParts=normalized(s.openedByName).split(' ');
   if(nameParts.length&&(!s.openedByName||!nameParts.every(part=>part.length>=2&&operatorParts.includes(part))))return false;
   return [...fields.values()].every(f=>exactCents(s[f.field]??original.automaticSnapshot?.[f.field])===f.amountCents);
  });
  if(candidates.length!==1)continue;
  const original=candidates[0],s=original.session;
  result.push({status:'UNVERIFIED_CANDIDATE',reason:'JOINT_SECTION_FIELDS',fromLine:from,toLine:to-1,sessionId:s.id,sourceHash:original.sourceHash,ledgerEvidenceHash:hash({session:s,automaticSnapshot:original.automaticSnapshot||null}),operatorName:s.openedByName||null,terminalPos:s.terminalPos,openedAt:s.openedAt,closedAt:s.closedAt,candidateDate:day(s.openedAt),dateBasis:printedDate?'PRINTED_DATE':'LEDGER_DAY_MONTH_CANDIDATE',selected:selected.has(s.id),proof:[...fields.values()],financialAdjustmentCents:0,humanApproval:false});
 }
 // Two physical sections cannot silently claim the same shift.
 return result.filter(candidate=>result.filter(other=>other.sessionId===candidate.sessionId).length===1);
}
