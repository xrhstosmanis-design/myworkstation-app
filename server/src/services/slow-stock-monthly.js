import {createHash} from 'node:crypto';
import {readSlowStockReport,slowStockFilters} from './slow-stock-report.js';
import {slowStockText} from '../../../shared/slow-stock-report.mjs';
export const slowStockMonthlyFormat='MWS_SLOW_STOCK_MONTHLY_V1';
const hash=text=>createHash('sha256').update(text,'utf8').digest('hex');
export function validateSlowStockMonthly(v,scope){
 if(!v||v.format!==slowStockMonthlyFormat||Object.entries(scope).some(([k,x])=>v[k]!==x)||typeof v.text!=='string'||!v.text.trim()||Buffer.byteLength(v.text,'utf8')>200000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v.text)||v.fingerprint!==hash(v.text))throw Error('Μη έγκυρη μηνιαία ανάλυση υψηλού αποθέματος.');
 return {format:v.format,...scope,text:v.text,fingerprint:v.fingerprint};
}
async function licensed(db,{companyId,storeId,now}){
 const {companyModuleState}=await import('../middleware/module-access.js');
 const state=await companyModuleState(companyId,{db,now});if(!state?.licenseAllowed)return false;
 const rows=await db.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${storeId} AND "moduleKey"='LOW_VALUE_PRODUCTS' LIMIT 1`;
 const r=rows[0];return r?Boolean(r.active&&(!r.startsAt||new Date(r.startsAt)<=now)&&(!r.endsAt||new Date(r.endsAt)>=now)):state.activeModules.includes('LOW_VALUE_PRODUCTS');
}
export async function readMonthlySlowStockSupplement(db,{companyId,storeId,fromDay,toDay,now=new Date()},reader=readSlowStockReport,access=licensed){
 const scope={companyId,storeId,fromDay,toDay};let text=`ΥΨΗΛΟ ΑΠΟΘΕΜΑ / ΧΑΜΗΛΕΣ ΠΩΛΗΣΕΙΣ · ${fromDay} έως ${toDay}`;let savepoint=false;
 try{
  if(typeof db.$executeRawUnsafe==='function'){await db.$executeRawUnsafe('SAVEPOINT slow_stock_monthly');savepoint=true;}
  if(!await access(db,{companyId,storeId,now}))text+='\nΗ αναφορά χαμηλής απόδοσης δεν είναι ενεργή στο κατάστημα.';
  else{
   const report=await reader(db,{companyId,storeId,now,includeLastPurchase:false,filters:slowStockFilters({from:fromDay,to:toDay,maxSold:2})});
   if(report.companyId!==companyId||report.storeId!==storeId||report.from!==fromDay||report.to!==toDay)throw Error('Scope mismatch');
   text=slowStockText({...report,storeName:'Μηνιαία αναφορά καταστήματος'}).replace(/^Τρέχον απόθεμα κατά τον υπολογισμό:.*$/m,'Τρέχον απόθεμα κατά τη δημιουργία της μηνιαίας αναφοράς. Δεν είναι απόθεμα τέλους επιλεγμένου μήνα.');
  }
  if(Buffer.byteLength(text,'utf8')>200000)throw Error('Report too large');
  if(savepoint)await db.$executeRawUnsafe('RELEASE SAVEPOINT slow_stock_monthly');
 }catch{
  if(savepoint){await db.$executeRawUnsafe('ROLLBACK TO SAVEPOINT slow_stock_monthly');await db.$executeRawUnsafe('RELEASE SAVEPOINT slow_stock_monthly');}
  text+='\nΗ ανάλυση δεν ήταν διαθέσιμη. Δεν εξάγεται μηδενικό αποτέλεσμα. Ελέγξτε τις Οικονομικές αναφορές με μικρότερη αναζήτηση.';
  if(Buffer.byteLength(text,'utf8')>200000)text='Η ανάλυση υψηλού αποθέματος υπερβαίνει το όριο email. Ελέγξτε τις Οικονομικές αναφορές.';
 }
 return validateSlowStockMonthly({format:slowStockMonthlyFormat,...scope,text,fingerprint:hash(text)},scope);
}
