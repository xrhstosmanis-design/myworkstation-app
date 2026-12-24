import test from 'node:test';
import assert from 'node:assert/strict';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';
import {createConfirmations} from '../src/integrations/claude-workstation/confirmations.js';
import {closedShiftCreditSchema} from '../src/lib/supplier-credit-closed-shift.js';

const grant=(kind='OWNER')=>({kind,displayName:'Δ',identity:{userId:'u1',companyId:'c1',sessionId:'s1',sessionVersion:1,authorization:'Bearer n'}});
const item={supplierId:'sup',supplierName:'COSMOS',creditDocumentId:'credit',creditNumber:'ΔΠ1- 44199',creditAmount:12.54,creditUpdatedAt:'2026-12-24T10:00:00.000Z',creditVersion:'a'.repeat(32),invoicePaymentId:'pay',invoiceNumber:'ΤΔΑ- 113986',
 paymentAmount:232.54,empties:3.2,appliedAmount:0,netCash:220,occurredAt:'2026-12-24T09:00:00.000Z',actorName:'Νίκος',shift:{sessionId:'nikos',terminalPos:'POS-01',openedByName:'Νίκος',closedAt:'2026-12-24T13:40:00.000Z',varianceBefore:23.27,varianceAfter:10.73},warning:null};
function setup(items=[item]){
 const calls=[],native=async(g,r)=>{calls.push(r);return r.method==='GET'?{ok:true,status:200,data:{items}}:{ok:true,status:201,data:{ok:true,netCashAmount:220}}};
 return {calls,ctx:{native,confirmations:createConfirmations()}};
}
test('closed shift credit: list and preview write nothing, confirm posts once with a valid body',async()=>{
 const {calls,ctx}=setup(),writes=()=>calls.filter(c=>c.method==='POST');
 assert.equal((await callClaudeTool(grant(),'mws_prepare_closed_shift_credit',{storeId:'st1'},ctx)).items[0].cashToSupplier.after,220);
 const p=await callClaudeTool(grant(),'mws_prepare_closed_shift_credit',{storeId:'st1',creditDocumentId:'credit',reason:'Πήρε 220,00'},ctx);
 assert.equal(p.shift.varianceBefore,23.27);assert.equal(p.shift.varianceAfter,10.73);assert.equal(writes().length,0);
 await callClaudeTool(grant(),'mws_confirm',{confirmationId:p.confirmationId},ctx);await callClaudeTool(grant(),'mws_confirm',{confirmationId:p.confirmationId},ctx);
 assert.equal(writes().length,1);assert.equal(writes()[0].path,'/api/transactions/stores/st1/closed-shift-credits');
 assert.equal(closedShiftCreditSchema.safeParse(writes()[0].body).success,true);
});
test('closed shift credit: staff, missing reason and ambiguous payments get no confirmation',async()=>{
 const {ctx}=setup([item,{...item,invoicePaymentId:'pay2'}]),args={storeId:'st1',creditDocumentId:'credit',reason:'Πήρε 220,00'};
 assert.equal((await callClaudeTool(grant('STAFF'),'mws_prepare_closed_shift_credit',args,ctx)).ok,false);
 await assert.rejects(callClaudeTool(grant(),'mws_prepare_closed_shift_credit',{storeId:'st1',creditDocumentId:'credit'},ctx));
 const two=await callClaudeTool(grant(),'mws_prepare_closed_shift_credit',args,ctx);assert.equal(two.ok,false);assert.equal(two.confirmationId,undefined);
 assert.ok((await callClaudeTool(grant(),'mws_prepare_closed_shift_credit',{...args,invoicePaymentId:'pay2'},ctx)).confirmationId);
});
