// Native authenticated cash-summary transport/projection, without paid /ask orchestration.
import {cashToolArguments,cashEvidence} from '../../services/assistant-cash-tools.js';

export async function readCanonicalOwnerCash(req,date,scope,{fetchImpl=fetch,port=process.env.PORT||8080,signal}={}){
  cashToolArguments.parse({date});
  const authorization=req.headers?.authorization,validPort=String(port);
  if(typeof authorization!=="string"||!/^Bearer \S+$/.test(authorization))throw Object.assign(new Error("Απαιτείται ενεργή σύνδεση."),{status:401});
  if(!/^\d{1,5}$/.test(validPort)||Number(validPort)<1||Number(validPort)>65535)throw Object.assign(new Error("Η πηγή δεν είναι διαθέσιμη."),{status:503});
  const query=new URLSearchParams();if(date!==null)query.set("date",date);
  const response=await fetchImpl(`http://127.0.0.1:${validPort}/api/cash/stores/${encodeURIComponent(scope.storeId)}/daily-summary?${query}`,{method:"GET",headers:{Authorization:authorization},redirect:"error",signal});
  if(!response.ok)throw Object.assign(new Error("Δεν διαβάστηκε η κανονική αναφορά ταμείων. Δεν εμφανίζονται εκτιμήσεις ή παλιά στοιχεία."),{status:[401,403,404].includes(response.status)?response.status:502});
  const report=await response.json();
  if(report.store?.id!==scope.storeId||!Array.isArray(report.sessions)||report.sessions.some(row=>row.companyId!==scope.companyId||row.storeId!==scope.storeId||row.status!=="CLOSED")||(date!==null&&report.date!==date))throw Object.assign(new Error("Η αναφορά δεν αντιστοιχεί στο επιλεγμένο κατάστημα."),{status:502});
  const evidence=cashEvidence({date:report.date,fromTime:"00:00",toTime:"23:59",timeZone:report.timeZone,totals:report.totals,rows:report.sessions.map(row=>({...row,sessionId:row.id,companyName:scope.companyName,storeName:scope.storeName,variance:row.effectiveVariance,auditRule:report.rule}))});
  return {...evidence,scope:"OWNER_SELECTED_STORE",companyId:scope.companyId,storeId:scope.storeId,storeName:scope.storeName};
}

