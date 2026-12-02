import test from 'node:test';
import assert from 'node:assert/strict';
import {readCashBankDepositEvidence} from '../src/services/cash-bank-deposit-evidence.js';
import {projectDailyCashEvidence,dailyCashEvidenceText} from '../src/services/cash-daily-delivery-evidence.js';

test('daily deposit evidence distinguishes a read proof, discrepancy and a declared amount',async()=>{
 const sessions=new Map([['shift',{transactions:[{id:'p',type:'BANK_DEPOSIT',amountCents:10000}]}]]);
 const entry={sourceTransactionId:'p',status:'CONFIRMED',amount:'100.00',proofAmount:'100.00',hasProof:true,readFromProof:true};
 const db={$queryRaw:async strings=>strings.join('').includes('to_regclass')?[{available:true}]:[entry]};
 const read=()=>readCashBankDepositEvidence(db,{companyId:'c',storeId:'s'},sessions,['shift']);
 let items=await read();
 assert.equal(items[0].reason,'BANK_PROOF_MATCHED');
 assert.equal(projectDailyCashEvidence({coverage:{complete:true},items},new Map(),['shift']).shifts[0].comparisons[0].status,'BANK_PROOF_MATCHED');
 entry.proofAmount='99.50';items=await read();
 assert.equal(items[0].reason,'BANK_PROOF_DIFFERS');
 assert.equal(items[0].amountCents,9950);
 const evidence=projectDailyCashEvidence({coverage:{complete:false},items},new Map(),['shift']);
 const body=dailyCashEvidenceText(evidence,{storeName:'LAB',period:{from:'2026-12-01',to:'2026-12-02'},
  rows:[{sessionId:'shift',day:'2026-12-01',shiftLabel:'Πρωί',terminalPos:'MAIN'}]}).join('\n');
 assert.match(body,/Τραπεζικό αποδεικτικό.*99,50.*100,00.*διαφορά ποσού -0,50/);
 entry.readFromProof=false;
 assert.equal((await read())[0].reason,'BANK_PROOF_UNVERIFIED');
});
