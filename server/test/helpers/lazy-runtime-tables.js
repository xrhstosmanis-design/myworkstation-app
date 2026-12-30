import {readFileSync} from 'node:fs';

// Reads the CREATE statements out of the REAL lazy creators, so the reviewed
// definition is always checked against what the application would execute.
export const lazyRuntimeTables={
 InvoiceLearningDocument:'invoice-learning-lab-bootstrap.js',
 InvoiceLearningLine:'invoice-learning-lab-bootstrap.js',
 SupplierInvoiceLearningProfile:'invoice-learning-lab-bootstrap.js',
 InvoiceLearningBarcodeCandidate:'invoice-learning-lab-bootstrap.js',
 RetailRfidTag:'rfid-exit-bootstrap.js',
 RetailRfidExitRead:'rfid-exit-bootstrap.js',
 PurchaseDocumentAdjustment:'routes/purchase-document-adjustments.js',
 PlatformAiCreditEvent:'services/ai-provider-account-alert.js',
 RegisterReturnSettlement:'services/register-returns.js',
 RegisterReturnReportSettings:'services/register-returns.js',
 RegisterReturnReport:'services/register-returns.js',
 StoreCategoryCompanion:'lib/category-companion.js',
 SupplierAdjustmentSettlement:'lib/supplier-adjustment-settlement.js',
 WorkforcePayTimeline:'workforce-pay-timeline.js',
 InvoicePassDevice:'routes/invoice-pass.js',
 InvoicePassBatch:'routes/invoice-pass.js',
 InvoicePassRead:'routes/invoice-pass.js',
 InvoicePassClient:'routes/invoice-pass.js',InvoicePassStart:'routes/invoice-pass.js',
 InvoicePassPhoto:'routes/invoice-pass.js',
 InvoicePassPhone:'routes/invoice-pass.js',
 InvoicePassChoice:'routes/invoice-pass.js',
 InvoicePassItem:'routes/invoice-pass.js',
 ClaudeStorePermission:'integrations/claude-workstation/store-controls.js',
 ClaudeUsageLog:'integrations/claude-workstation/store-controls.js'
};
export function lazyRuntimeTableStatements(){
 return [...new Set(Object.values(lazyRuntimeTables))].flatMap(file=>
  [...readFileSync(new URL('../../src/'+file,import.meta.url),'utf8').matchAll(/`\s*(CREATE (?:TABLE|(?:UNIQUE )?INDEX) IF NOT EXISTS [^`]+)`/g)].map(match=>{
   if(match[1].includes('${'))throw new Error('Dynamic schema statement in '+file);
   return match[1];
  }));
}

// Columns appended by real routes on first use, in the order the routes issue them.
export function lazyColumnStatements(){
 return ['routes/store-transactions.js','routes/owner-payments-import.js','routes/owner-bank-payments-preview.js','routes/payment-device-attempts.js'].flatMap(file=>
  [...readFileSync(new URL('../../src/'+file,import.meta.url),'utf8').matchAll(/ALTER TABLE "(\w+)" ADD COLUMN IF NOT EXISTS "(\w+)" [^`';]+/g)]
   .filter(match=>['StoreTransaction','Supplier','PaymentDeviceRouteAttempt'].includes(match[1])).map(match=>match[0]));
}
