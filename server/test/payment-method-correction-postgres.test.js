import test from 'node:test';
import {invoiceDbFixture,isolatedInvoiceDb} from './helpers/invoice-common-draft-fixture.js';
import {setupPaymentMethodCorrection,runPaymentMethodCorrectionScenario} from './helpers/payment-method-correction-scenario.js';

test('a cash payment recorded as bank transfer moves to the open shift once, without a second payment',{skip:!isolatedInvoiceDb()},async()=>{
 const f=await invoiceDbFixture();
 try{await setupPaymentMethodCorrection(f.db);await runPaymentMethodCorrectionScenario(f.db)}finally{await f.close()}
});
