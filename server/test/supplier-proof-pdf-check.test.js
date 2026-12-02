import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {ownerSupplierProofError,parseSupplierProofText,readBankDepositProofPdf,readSupplierProofPdf,supplierProofMismatch} from '../src/routes/supplier-proof-pdf-check.js';

const fixture=async name=>readFile(new URL(`./fixtures/${name}`,import.meta.url));

test('P08 PDF explicitly says bank transfer and rejects a cash shift before payment posting',async()=>{
  const proof=await readSupplierProofPdf(await fixture('g5-p08-bank-transfer.pdf'));
  assert.deepEqual(proof,{amount:46.92,method:'BANK_TRANSFER',invoiceReference:'BB6529'});
  assert.match(supplierProofMismatch(proof,{amount:46.92,method:'CASH_SHIFT'}),/τρόπος πληρωμής/);
  assert.match(supplierProofMismatch(proof,{amount:46.93,method:'BANK_TRANSFER'}),/ποσό/);
});

test('P09 matching synthetic PDF passes explicit amount, method and invoice checks',async()=>{
  const proof=await readSupplierProofPdf(await fixture('g5-p09-bank-transfer.pdf'));
  assert.equal(proof.amount,46.92);
  assert.equal(proof.method,'BANK_TRANSFER');
  assert.equal(supplierProofMismatch(proof,{amount:46.92,method:'BANK_TRANSFER',documentNumbers:['ΒΒ 6529']}),null);
  assert.match(supplierProofMismatch(proof,{amount:46.92,method:'BANK_TRANSFER',documentNumbers:['ΑΛΛΟ 1']}),/παραστατικό/);
});

test('unreadable PDF remains unverified for human review',async()=>{
  assert.equal(await readSupplierProofPdf(Buffer.from('%PDF- unreadable')),null);
  assert.equal(supplierProofMismatch(null,{amount:1,method:'BANK_TRANSFER'}),null);
  assert.match(ownerSupplierProofError({mimeType:'application/pdf',proof:null}),/PDF δεν διαβάστηκε/);
  assert.match(ownerSupplierProofError({mimeType:'application/pdf',proof:{amount:null,method:null,invoiceReference:null}}),/PDF δεν διαβάστηκε πλήρως/);
  assert.equal(ownerSupplierProofError({mimeType:'application/pdf',proof:{amount:1,method:'BANK_TRANSFER',invoiceReference:'A1'}}),null);
  assert.equal(ownerSupplierProofError({mimeType:'image/jpeg',proof:null}),null);
});

test('ambiguous printed payment fields are not used to reject a payment',()=>{
  const ambiguous='Ποσό πληρωμής: 1,00 €\nΠοσό πληρωμής: 2,00 €\nΤρόπος πληρωμής: Μετρητά';
  assert.equal(parseSupplierProofText(ambiguous),null);
  assert.equal(parseSupplierProofText('Αναφορά 1,00 € χωρίς σαφή στοιχεία').amount,null);
});

test('P05 deposit PDF yields the printed amount, never a prefilled form amount',async()=>{
  assert.equal(await readBankDepositProofPdf(await fixture('g5-p05-bank-deposit.pdf')),0.10);
  assert.equal(await readBankDepositProofPdf(Buffer.from('%PDF- unreadable')),null);
  assert.equal(await readBankDepositProofPdf(await fixture('g5-p09-bank-transfer.pdf')),null);
});

test('initial deposit persists the PDF amount and provenance in the same transaction',async()=>{
 const source=await readFile(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8');
 const start=source.indexOf('router.post("/stores/:storeId/bank-deposits"');
 const end=source.indexOf('router.get(',start);
 let handler;
 const calls=[];
 const tx={
  $queryRaw:async(strings,...values)=>{
   const sql=strings.join('?');
   if(sql.includes('SELECT "id" FROM "StoreTransaction"'))return [];
   if(sql.includes('INSERT INTO "StoreTransaction"'))return [{id:'deposit'}];
   assert.match(sql,/INSERT INTO "BankLedgerEntry".*"proofAmount"/);
   calls.push(values);
   return [{id:'ledger',status:values[5]}];
  },
  $executeRaw:async(strings,...values)=>{
   assert.match(strings.join('?'),/BANK_DEPOSIT_PROOF_UPLOADED/);
   calls.push(JSON.parse(values.at(-1)));
  }
 };
 const deps={router:{post:(_path,route)=>{handler=route}},route:fn=>fn,
  assertStoreAccess:()=>{},ownedStore:async()=>({id:'s'}),z:(await import('zod')).z,
  parseAttachment:attachment=>attachment?{...attachment,mimeType:'application/pdf'}:null,
  readBankDepositProofPdf,requestTerminal:async()=>'MAIN',paymentId:()=> 'deposit',
  prisma:{$transaction:fn=>fn(tx)},virtualBankAccount:async()=>({id:'account',bankName:'TEST'}),
  crypto:{randomUUID:()=> 'id'},normalize:row=>row};
 new Function(...Object.keys(deps),source.slice(start,end))(...Object.values(deps));
 const dataUrl='data:application/pdf;base64,'+(await fixture('g5-p05-bank-deposit.pdf')).toString('base64');
 let response;
 await handler({params:{storeId:'s'},user:{companyId:'c',id:'u'},body:{amount:1,depositedAt:'2026-12-01T08:00:00Z',depositor:'TEST',attachment:{dataUrl,filename:'proof.pdf'},idempotencyKey:'test-deposit'}},
  {status(code){assert.equal(code,201);return this},json(value){response=value}});
 assert.equal(response.status,'DISCREPANCY');
 assert(calls[0].includes(0.10));
 assert.deepEqual(calls[1],{bankLedgerEntryId:'ledger',transactionId:'deposit',expectedAmount:1,proofAmount:0.10,difference:-0.90,proofSource:'PDF_TEXT'});
});
