import {createHash} from 'node:crypto';
import {readNegativeMarginWarnings} from './negative-margin-warnings.js';
export const negativeMarginMonthlyFormat='MWS_NEGATIVE_MARGIN_MONTHLY_V1';
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
const money=n=>new Intl.NumberFormat('el-GR',{style:'currency',currency:'EUR'}).format(Number(n));
const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,300);
export function validateNegativeMarginMonthly(v,scope){
 if(!v||v.format!==negativeMarginMonthlyFormat||Object.entries(scope).some(([k,x])=>v[k]!==x)||typeof v.text!=='string'||!v.text.trim()||Buffer.byteLength(v.text,'utf8')>200000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.text)||v.fingerprint!==hash(v.text))throw Error('Μη έγκυρη μηνιαία ανάλυση αρνητικού margin.');
 return {format:v.format,...scope,text:v.text,fingerprint:v.fingerprint};
}
export async function readMonthlyNegativeMarginSupplement(db,{companyId,storeId,fromDay,toDay,now=new Date()},reader=readNegativeMarginWarnings){
 const scope={companyId,storeId,fromDay,toDay};
 const title=`ΜΗΝΙΑΙΟΣ ΕΛΕΓΧΟΣ ΑΡΝΗΤΙΚΟΥ MARGIN · ${fromDay} έως ${toDay}`;
 let lines=[title,'Στιγμιότυπο κατά την παραγωγή της αναφοράς: τρέχουσα καθαρή λιανική και τελευταία εγκεκριμένη αγορά ανά τεμάχιο στο ίδιο κατάστημα. Δεν είναι ιστορική ζημία ή άθροισμα ζημίας πωλήσεων.'];
 let protectedRead=false;
 try{
  if(typeof db.$executeRawUnsafe==='function'){await db.$executeRawUnsafe('SAVEPOINT negative_margin_monthly');protectedRead=true;}
  const r=await reader(db,{companyId,storeId,pageSize:200,financial:true,now});
  if(r.storeId!==storeId)throw Error('Scope mismatch');
  lines.push(`Είδη με αρνητικό margin: ${r.total}`);
  if(r.total>r.items.length)lines.push(`Εμφανίζονται τα πρώτα ${r.items.length} από ${r.total} είδη. Πλήρης λίστα στις Οικονομικές Αναφορές → Είδη με αρνητικό margin.`);
  if(!r.total)lines.push('Δεν βρέθηκαν είδη με επιβεβαιωμένο αρνητικό margin. Άγνωστο κόστος, μη έγκυρη συσκευασία και μη διαθέσιμος ΦΠΑ εξαιρούνται.');
  for(const x of r.items)lines.push(`${clean(x.name)} · ${clean(x.sku)} · Κόστος/τεμ. ${money(x.netCost)} · Καθαρή λιανική ${money(x.netRetail)} · Διαφορά ${money(x.unitDifference)} · Margin ${Number(x.margin).toFixed(2)}%`);
  if(protectedRead)await db.$executeRawUnsafe('RELEASE SAVEPOINT negative_margin_monthly');
 }catch{if(protectedRead){await db.$executeRawUnsafe('ROLLBACK TO SAVEPOINT negative_margin_monthly');await db.$executeRawUnsafe('RELEASE SAVEPOINT negative_margin_monthly');}lines.push('Ο έλεγχος αρνητικού margin δεν ήταν διαθέσιμος. Δεν εξάγεται μηδενικό αποτέλεσμα. Ελέγξτε τις Οικονομικές Αναφορές.');}
 let text=lines.join('\n');if(Buffer.byteLength(text,'utf8')>200000)text=title+'\nΗ ανάλυση υπερβαίνει το όριο email. Πλήρης λίστα στις Οικονομικές Αναφορές.';
 return validateNegativeMarginMonthly({format:negativeMarginMonthlyFormat,...scope,text,fingerprint:hash(text)},scope);
}
