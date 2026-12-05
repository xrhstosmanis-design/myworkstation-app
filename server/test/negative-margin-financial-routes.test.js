import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createNegativeMarginFinancialRouter} from '../src/routes/negative-margin-financial.js';
test('financial margin HTTP checks manager grant twice and denies foreign/unsupported roles before source',async()=>{
 let user,capability,checks=0,reads=0,revoked=false,profile='MANAGER';
 const app=express();app.use((req,res,next)=>{req.user=user;req.staffGrant={capability};next()});
 app.use(createNegativeMarginFinancialRouter({db:{},moduleAccess:()=> (req,res,next)=>{req.targetStore={id:'s',companyId:'c'};next()},requireGrant:async()=>{checks++;if(revoked&&checks%2===0)throw Object.assign(Error('revoked'),{status:403});return {grant:{profile}}},reader:async(_db,args)=>{reads++;assert.equal(args.companyId,'c');assert.equal(args.storeId,'s');assert.equal(args.financial,true);return {storeId:'s',total:0,items:[]}}}));
 app.use((e,req,res,next)=>res.status(e.status||400).json({error:e.message}));const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const url=`http://127.0.0.1:${server.address().port}/negative-margin?storeId=s`;
 try{
  for(const actor of [{role:'OWNER',companyId:'c'},{role:'OWNER',companyId:'c',isSuperAdmin:true,supportContext:{companyId:'c',storeId:'s'}}]){user=actor;assert.equal((await fetch(url)).status,200)}
  for(const actor of [{role:'OWNER',companyId:'foreign'},{role:'EMPLOYEE',companyId:'c',tokenType:'STORE_OPERATOR'},{role:'MANAGER',companyId:'c'},{role:'OWNER',companyId:'c',isSuperAdmin:true,supportContext:{companyId:'c',storeId:'other'}}]){user=actor;const before=reads;assert.equal((await fetch(url)).status,403);assert.equal(reads,before)}
  user={role:'EMPLOYEE',staffAccess:true,companyId:'c',storeId:'s'};capability='financial-negative-margin.read';checks=0;assert.equal((await fetch(url)).status,200);assert.equal(checks,2);
  profile='PARTNER';checks=0;assert.equal((await fetch(url)).status,200);assert.equal(checks,2);
  profile='AUDITOR';const beforeAuditor=reads;assert.equal((await fetch(url)).status,403);assert.equal(reads,beforeAuditor);profile='PARTNER';
  checks=0;revoked=true;assert.equal((await fetch(url)).status,403);capability='inventory.read';const before=reads;assert.equal((await fetch(url)).status,403);assert.equal(reads,before);
 }finally{server.closeAllConnections?.();await new Promise(r=>server.close(r))}
});
