import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {z} from 'zod';
import {bankDepositProofReview} from '../src/routes/supplier-proof-pdf-check.js';

const source=fs.readFileSync(new URL('../src/routes/store-transactions.js',import.meta.url),'utf8').replace(/^import .*;\n/gm,'').replace(/^export default .*;\n/gm,'');
const owner={id:'owner',fullName:'Synthetic owner',companyId:'company',role:'OWNER'};
const pdf={dataUrl:'data:application/pdf;base64,'+Buffer.from('%PDF-1.4 synthetic'.padEnd(200)).toString('base64'),filename:'proof.pdf'};
const jpeg=Buffer.alloc(200);jpeg.set([0xff,0xd8,0xff,0xe0]);
const photo={dataUrl:'data:image/jpeg;base64,'+jpeg.toString('base64'),filename:'proof.jpg'};

// The actual registered route; only authentication, startup DDL and PDF text are supplied.
async function deposit(attachment,pdfAmount){
  const routes=new Map(),inserts=[];
  const db={store:{findFirst:async()=>({id:'store',companyId:'company',active:true})},$executeRaw:async()=>1,$executeRawUnsafe:async()=>1,$transaction:async fn=>fn(db),
    $queryRaw:async(strings,...values)=>{
      const sql=strings.join('?');
      if(sql.includes('FROM "BankAccount"'))return [{id:'bank',name:'Ταμείο Τράπεζας',bankName:'Εικονικό'}];
      if(sql.includes('INSERT INTO "StoreTransaction"'))return [{id:'deposit',amount:'100'}];
      if(sql.includes('INSERT INTO "BankLedgerEntry"')){
        const columns=[...sql.split('VALUES')[0].matchAll(/"([^"]+)"/g)].map(m=>m[1]).slice(1);
        const literals=sql.split('VALUES')[1].split(')')[0].replace('(','').split(',').map(v=>v.trim());
        let at=0;const row=Object.fromEntries(columns.map((name,i)=>[name,literals[i]==='?'?values[at++]:literals[i]]));
        inserts.push(row);return [{id:row.id,status:row.status}];
      }
      return [];
    }};
  const Router=()=>({use(){},...Object.fromEntries(['get','post'].map(method=>[method,(path,...handlers)=>routes.set(method+path,handlers.at(-1))]))});
  new Function('Router','prisma','crypto','z','auth','executeHotTableBootstrap','readBankDepositProofPdf','bankDepositProofReview',source)(Router,db,crypto,z,()=>{},async()=>{},async()=>pdfAmount,bankDepositProofReview);
  const result=await new Promise((resolve,reject)=>{
    let status=200;
    const req={method:'POST',user:owner,params:{storeId:'store'},query:{},headers:{},body:{amount:100,depositedAt:'2026-12-24T10:00:00Z',depositor:'Synthetic depositor',attachment,idempotencyKey:'synthetic-key-1'}};
    const res={status(value){status=value;return this},json(data){resolve({status,data})}};
    Promise.resolve(routes.get('post/stores/:storeId/bank-deposits')(req,res,reject)).catch(reject);
  });
  return {...result,ledger:inserts[0]};
}

test('a new deposit is confirmed only by an amount read from its proof',async()=>{
  for(const [attachment,pdfAmount,status,proofAmount] of [[null,null,'PENDING_PROOF',null],[photo,null,'PENDING_REVIEW',null],[pdf,null,'PENDING_REVIEW',null],[pdf,100,'CONFIRMED',100],[pdf,80,'DISCREPANCY',80]]){
    const result=await deposit(attachment,pdfAmount);
    assert.equal(result.status,201,JSON.stringify(result.data));
    assert.equal(result.data.status,status);
    assert.equal(result.ledger.status,status);
    assert.equal(result.ledger.proofAmount,proofAmount);
    assert.equal(result.ledger.amount,100);
    assert.equal(result.ledger.type,"'CASH_DEPOSIT'");
  }
});

test('a later upload keeps the same rule, including a declared amount',()=>{
  assert.equal(bankDepositProofReview({amount:'100.00',declaredAmount:100}).status,'CONFIRMED');
  assert.equal(bankDepositProofReview({amount:'100.00',parsedAmount:100,declaredAmount:90}).status,'DISCREPANCY');
  assert.equal(bankDepositProofReview({amount:'100.00',declaredAmount:70}).note,'Διαφορά ποσού: κατάθεση 100.00 €, αποδεικτικό 70.00 €, δηλωμένο 70.00 €.');
  assert.equal(bankDepositProofReview({amount:'100.00'}).proofAmount,null);
  assert.equal(source.split('bankDepositProofReview(').length-1,2);
});
