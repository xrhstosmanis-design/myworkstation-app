import {createHash} from 'node:crypto';
import {buildOperatorAnomalies} from '../lib/operator-anomalies.js';
import {readOperatorAnomalyRowsBetween} from './operator-anomalies-source.js';

// Προαιρετική ενότητα της ΗΜΕΡΗΣΙΑΣ αναφοράς email. Μπαίνει μόνο όταν το χρεώσιμο
// module OPERATOR_ANOMALIES είναι ενεργό για το κατάστημα (εταιρεία ή ρύθμιση καταστήματος).
// Δεν αλλάζει κανένα οικονομικό ποσό της αναφοράς ταμείων· είναι κείμενο ελέγχου.
export const OPERATOR_ANOMALIES_DAILY_FORMAT='MWS_OPERATOR_ANOMALIES_DAILY_V1';
export const OPERATOR_ANOMALIES_MODULE_KEY='OPERATOR_ANOMALIES';
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
const clean=s=>String(s??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,200)||'Χωρίς όνομα χειριστή';
const active=(row,now)=>Boolean(row?.active)&&(!row.startsAt||new Date(row.startsAt)<=now)&&(!row.endsAt||new Date(row.endsAt)>now);

export function validateOperatorAnomaliesDaily(v,scope){
 if(!v||v.format!==OPERATOR_ANOMALIES_DAILY_FORMAT||Object.entries(scope).some(([k,x])=>v[k]!==x)||typeof v.text!=='string'||!v.text.trim()||Buffer.byteLength(v.text,'utf8')>100000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.text)||v.fingerprint!==hash(v.text))throw Error('Μη έγκυρη ενότητα ασυνήθιστων κινήσεων χειριστών.');
 return {format:v.format,...scope,text:v.text,fingerprint:v.fingerprint};
}

// Ίδιος κανόνας με το requireStoreModule: έγκυρη άδεια εταιρείας και
// ρύθμιση καταστήματος (αν υπάρχει) αλλιώς ενεργό module εταιρείας.
export async function operatorAnomaliesEnabledForStore(db,{companyId,storeId,now=new Date()}){
 const company=await db.company.findUnique({where:{id:companyId},select:{active:true,licenseStatus:true,subscriptionEndsAt:true,modules:{where:{moduleKey:OPERATOR_ANOMALIES_MODULE_KEY},select:{active:true,startsAt:true,endsAt:true}}}});
 if(!company||!company.active||company.licenseStatus==='SUSPENDED'||company.licenseStatus==='EXPIRED'||(company.subscriptionEndsAt&&new Date(company.subscriptionEndsAt)<now))return false;
 const rows=await db.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${storeId} AND "moduleKey"=${OPERATOR_ANOMALIES_MODULE_KEY} LIMIT 1`;
 if(rows?.[0])return active(rows[0],now);
 return company.modules.some(row=>active(row,now));
}

export function operatorAnomaliesDailyText(result,{fromDay,toDay}){
 const title=`ΑΣΥΝΗΘΙΣΤΕΣ ΚΙΝΗΣΕΙΣ ΧΕΙΡΙΣΤΩΝ · ${fromDay===toDay?fromDay:`${fromDay} έως ${toDay}`}`;
 const lines=[title,'Σύγκριση κάθε χειριστή με τους υπόλοιπους του ίδιου καταστήματος για την ίδια ημέρα, ανά 100 είδη στο καλάθι.'];
 const flagged=result.operators.filter(row=>row.needsReview);
 if(!result.operators.length)lines.push('Δεν καταγράφηκαν κινήσεις ταμείου από χειριστές.');
 else if(!result.comparable)lines.push('Δεν υπάρχει αρκετή δραστηριότητα από τουλάχιστον δύο χειριστές για σύγκριση.');
 else if(!flagged.length)lines.push('Δεν βρέθηκαν ασυνήθιστες κινήσεις.');
 else{
  lines.push(`Χειριστές για έλεγχο: ${flagged.length}`);
  for(const row of flagged.slice(0,50)){
   lines.push('',`${clean(row.operatorName)} · ${row.items} είδη`);
   for(const flag of row.flags)lines.push(`- ${flag.text}`);
  }
  if(flagged.length>50)lines.push('',`Εμφανίζονται οι πρώτοι 50 από ${flagged.length}. Πλήρης εικόνα στο BackOffice → Ασυνήθιστες κινήσεις χειριστών.`);
 }
 lines.push('',result.notice);
 return lines.join('\n');
}

// Επιστρέφει null όταν το module δεν είναι ενεργό ή ο έλεγχος δεν μπορεί να γίνει πριν
// επιβεβαιωθεί η ενεργοποίηση. Σφάλμα ανάγνωσης δεν σταματά ποτέ την αναφορά ταμείων.
export async function readDailyOperatorAnomaliesSupplement(db,{companyId,storeId,fromDay,toDay,from,to,now=new Date()},reader=readOperatorAnomalyRowsBetween){
 const scope={companyId,storeId,fromDay,toDay};
 let protectedRead=false,enabled=false,text;
 try{
  if(typeof db.$executeRawUnsafe==='function'){await db.$executeRawUnsafe('SAVEPOINT operator_anomalies_daily');protectedRead=true;}
  enabled=await operatorAnomaliesEnabledForStore(db,{companyId,storeId,now});
  if(enabled){
   const rows=await reader(db,{companyId,storeId,fromAt:from,toAt:to});
   text=operatorAnomaliesDailyText(buildOperatorAnomalies(rows),{fromDay,toDay});
  }
  if(protectedRead)await db.$executeRawUnsafe('RELEASE SAVEPOINT operator_anomalies_daily');
 }catch{
  if(protectedRead){await db.$executeRawUnsafe('ROLLBACK TO SAVEPOINT operator_anomalies_daily');await db.$executeRawUnsafe('RELEASE SAVEPOINT operator_anomalies_daily');}
  if(enabled)text=`ΑΣΥΝΗΘΙΣΤΕΣ ΚΙΝΗΣΕΙΣ ΧΕΙΡΙΣΤΩΝ · ${fromDay}\nΟ έλεγχος δεν ήταν διαθέσιμος. Δεν εξάγεται μηδενικό αποτέλεσμα. Δείτε το BackOffice → Ασυνήθιστες κινήσεις χειριστών.`;
 }
 if(!enabled||!text)return null;
 return validateOperatorAnomaliesDaily({format:OPERATOR_ANOMALIES_DAILY_FORMAT,...scope,text,fingerprint:hash(text)},scope);
}
