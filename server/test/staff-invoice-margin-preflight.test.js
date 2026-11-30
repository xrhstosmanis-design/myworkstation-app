import assert from 'node:assert/strict';
import {once} from 'node:events';
import test from 'node:test';
import express from 'express';
import router from '../src/routes/purchase-orders.js';
import {prisma} from '../src/prisma.js';

test('invoice margin preflight allows live staff grant locks and keeps ordinary reads read-only',async()=>{
  const original={transaction:prisma.$transaction,execute:prisma.$executeRawUnsafe,query:prisma.$queryRaw};
  const staff={id:'staff',companyId:'c',storeId:'s',staffAccess:true,tokenType:'BACKOFFICE_USER',role:'EMPLOYEE',sessionId:'session',sessionVersion:0};
  let user=staff, authorized=true;
  const snapshots=[];
  prisma.$executeRawUnsafe=async()=>0;
  prisma.$queryRaw=async()=>[];
  prisma.$transaction=async(callback,options)=>{
    const snapshot={readOnly:false,locks:0,options};
    snapshots.push(snapshot);
    return callback({
      company:{findUnique:async()=>({active:true,licenseStatus:'ACTIVE',modules:['INVENTORY','DOCUMENTS'].map(moduleKey=>({moduleKey,active:true}))})},
      $executeRawUnsafe:async sql=>{
        assert.match(sql,/^SET /);
        if(sql==='SET TRANSACTION READ ONLY')snapshot.readOnly=true;
      },
      $queryRaw:async(strings,...values)=>{
        const sql=strings.join('?');
        if(sql.includes('FOR SHARE')){
          if(snapshot.readOnly)throw Error('cannot execute SELECT FOR SHARE in a read-only transaction');
          snapshot.locks++;
        }
        if(sql.includes('FROM "PurchaseOrder" o')){
          assert.deepEqual(values,['o','c','s']);
          return [{id:'o',companyId:'c',storeId:'s',supplierId:'sup',status:'NEW'}];
        }
        if(sql.includes('FROM "BackofficeStaffAccount"'))return authorized?[{mustChangePassword:false}]:[];
        if(sql.includes('FROM "BackofficeStaffGrant"'))return [{profile:'AUDITOR',capabilities:['invoices.read']}];
        return [];
      },
    });
  };
  const app=express();
  app.use((req,_res,next)=>{req.user=user;req.staffGrant={capability:'invoices.read'};next()});
  app.use('/orders',router);
  app.use((error,_req,res,_next)=>res.status(error.status||500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const request=store=>fetch(`http://127.0.0.1:${server.address().port}/orders/o/detail?marginCheck=true&storeId=${store}`);
  try{
    const response=await request('s');
    assert.equal(response.status,200,await response.text());
    assert.equal(snapshots[0].locks,2);
    assert.equal(snapshots[0].options.isolationLevel,'RepeatableRead');
    assert.equal((await request('other')).status,403);
    assert.equal(snapshots.length,1);
    authorized=false;
    assert.equal((await request('s')).status,401);
    user={id:'owner',companyId:'c',role:'OWNER'};
    assert.equal((await request('s')).status,200);
    assert.equal(snapshots.at(-1).readOnly,true);
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    prisma.$transaction=original.transaction;
    prisma.$executeRawUnsafe=original.execute;
    prisma.$queryRaw=original.query;
  }
});
