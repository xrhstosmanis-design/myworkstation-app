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
 PlatformAiCreditEvent:'services/ai-provider-account-alert.js'
};
export function lazyRuntimeTableStatements(){
 return [...new Set(Object.values(lazyRuntimeTables))].flatMap(file=>
  [...readFileSync(new URL('../../src/'+file,import.meta.url),'utf8').matchAll(/`\s*(CREATE (?:TABLE|(?:UNIQUE )?INDEX) IF NOT EXISTS [^`]+)`/g)].map(match=>{
   if(match[1].includes('${'))throw new Error('Dynamic schema statement in '+file);
   return match[1];
  }));
}
