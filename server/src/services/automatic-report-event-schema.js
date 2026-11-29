import {parseWeeklyStockAlarmProfile,WEEKLY_LAB_REPORTS_V6} from './weekly-stock-alarm-profile.js';
// Explicit lifecycle profile for event report authorizations. The default
// manifest remains usable before the optional event schema is provisioned.
import {readFileSync} from 'node:fs';
const extension=JSON.parse(readFileSync(new URL('../../../ops/backup/lifecycle/automatic-report-consent-extension.proposed.json',import.meta.url),'utf8'));
if(extension.format!=='MWS_AUTOMATIC_REPORT_CONSENT_EXTENSION_V1')throw new Error('Invalid report consent lifecycle definition.');
export const automaticReportEventConsentColumns=Object.freeze(extension.columns.map(column=>Object.freeze(column)));
export const INVOICE_STOCK_EXCLUSION_REPORT='INVOICE_STOCK_EXCLUSION';

export function withAutomaticReportEventConsent(manifest){
  const result=structuredClone(manifest);
  const tables=[
    {name:'AutomaticReportSupplierComparisonConsent',columns:manifest.knownColumns.AutomaticReportRecipientConsent},
    {name:'AutomaticReportEventConsent',columns:automaticReportEventConsentColumns}
  ];
  for(const {name,columns} of tables){
    if(result.knownTables.includes(name)||Object.hasOwn(result.knownColumns,name)||result.tables.some(table=>table.name===name)){
      throw new Error('Report consent lifecycle table is already declared.');
    }
    result.knownTables.push(name);
    result.knownColumns[name]=structuredClone(columns);
    result.tables.push({name,owner:{kind:'DIRECT'},reset:'REMOVE'});
    result.reviewedColumns.push(...['recipientId','consentedBy','revokedBy','updatedBy'].map(column=>name+'.'+column));
  }
  result.id+='__AUTOMATIC_EVENT_REPORTS_V1';
  result.valueGuards.push({table:'AutomaticReportEventConsent',column:'reportType',allowed:['PROMOTION_RESULT','INVENTORY_RESULT']});
  return result;
}

export function withMonthlyInventorySummaryConsent(manifest){
  const result=structuredClone(manifest);
  const consent=result.valueGuards.find(guard=>guard.table==='AutomaticReportEventConsent'&&guard.column==='reportType');
  if(!consent)throw new Error('Missing report consent lifecycle guard.');
  consent.allowed.push('MONTHLY_INVENTORY_SUMMARY');
  result.id+='__MONTHLY_INVENTORY_SUMMARY_V1';
  return result;
}

export function withInvoiceStockExclusionConsent(manifest){
  const result=structuredClone(manifest);
  const consent=result.valueGuards.find(guard=>guard.table==='AutomaticReportEventConsent'&&guard.column==='reportType');
  if(!consent)throw new Error('Missing report consent lifecycle guard.');
  consent.allowed.push(INVOICE_STOCK_EXCLUSION_REPORT);
  result.id+='__INVOICE_STOCK_EXCLUSION_V1';
  return result;
}

export function invoiceStockExclusionLifecycleReady(env=process.env){
  return ['MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6',WEEKLY_LAB_REPORTS_V6].includes(env.MWS_STORE_LIFECYCLE_PROFILE);
}

export function monthlyInventorySummaryLifecycleReady(env=process.env){
  return env.MWS_STORE_LIFECYCLE_PROFILE==='MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V5'||invoiceStockExclusionLifecycleReady(env);
}

export function automaticReportEventLifecycleReady(env=process.env){
 if(typeof env.MWS_STORE_LIFECYCLE_PROFILE==='string'&&env.MWS_STORE_LIFECYCLE_PROFILE.endsWith('__WEEKLY_STOCK_ALARM_V1')){try{parseWeeklyStockAlarmProfile(env.MWS_STORE_LIFECYCLE_PROFILE);return true}catch{return false}}
  return ['AUTOMATIC_EVENT_REPORTS_V1','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_V1','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V1','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V2','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V3','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V4','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V5','MONTHLY_INVENTORY_CAPTURE_EVENT_REPORTS_ONLY_V6'].includes(env.MWS_STORE_LIFECYCLE_PROFILE);
}
