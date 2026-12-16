import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {nextNetlinkProviderRequestId as candidate,assertNetlinkProviderRequestId} from '../src/integrations/netlink/provider-request-id.js';

function isolated(){
  try{
    const url=new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV==='test'&&['localhost','127.0.0.1','postgres'].includes(url.hostname)&&/test/i.test(url.pathname);
  }catch{return false;}
}
const sequence='"NetlinkPaidProviderRequestSeq"';
const base='CREATE SEQUENCE '+sequence+' AS INTEGER MINVALUE 1 MAXVALUE 2147483647 START WITH 1790000000 NO CYCLE';
const state=async tx=>(await tx.$queryRawUnsafe('SELECT last_value::text AS last,is_called AS called FROM '+sequence))[0];
const rejectInvalid=async(tx)=>assert.rejects(candidate(tx),err=>err?.code==='NETLINK_PROVIDER_REQUEST_ID_INVALID'&&err?.status===409);
test('runtime owner contract rejects drift without allocating; low reset cannot produce a provider ID',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const admin=new PrismaClient();
  const schema='netlink_allocator_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set('schema',schema);
  url.searchParams.set('connection_limit','1');
  const db=new PrismaClient({datasourceUrl:url.href});
  try{
    await admin.$executeRawUnsafe('CREATE SCHEMA "'+schema+'"');
    const variants=[
      'AS BIGINT','MAXVALUE 2147483646','MINVALUE 2','START WITH 1790000001',
      'INCREMENT BY 2','CACHE 16','CYCLE','OWNED BY synthetic_owner.id'
    ];
    for(const alter of variants){
      // Strictly synthetic fixture: drift detection is runtime-only and never
      // automatically changes the owner sequence.
      await db.$transaction(async tx=>{
        await tx.$executeRawUnsafe('CREATE TABLE synthetic_owner(id integer)');
        await tx.$executeRawUnsafe(base);
        await tx.$executeRawUnsafe('ALTER SEQUENCE '+sequence+' '+alter);
        const before=await state(tx);
        await rejectInvalid(tx);
        assert.deepEqual(await state(tx),before,alter+' must not consume a counter');
        await tx.$executeRawUnsafe('DROP SEQUENCE '+sequence);
        await tx.$executeRawUnsafe('DROP TABLE synthetic_owner');
      });
    }
    await db.$transaction(async tx=>{
      await tx.$executeRawUnsafe(base);
      await tx.$queryRawUnsafe("SELECT setval('" + sequence + "',10,true)");
      const before=await state(tx);
      await rejectInvalid(tx);
      assert.deepEqual(await state(tx),before);
      await tx.$executeRawUnsafe('DROP SEQUENCE '+sequence);
    });
    await db.$transaction(async tx=>{
      await tx.$executeRawUnsafe(base);
      await tx.$executeRawUnsafe('ALTER SEQUENCE '+sequence+' RESTART WITH 10');
      assert.deepEqual(await state(tx),{last:'10',called:false});
      // An uncalled restarted counter has no pg_sequence_last_value.
      // The first allocation must reject rather than expose the low value.
      await rejectInvalid(tx);
      assert.deepEqual(await state(tx),{last:'10',called:true});
      await rejectInvalid(tx);
      assert.deepEqual(await state(tx),{last:'10',called:true});
      await tx.$executeRawUnsafe('DROP SEQUENCE '+sequence);
    });
    await db.$transaction(async tx=>{
      await tx.$executeRawUnsafe(base);
      assert.deepEqual(await state(tx),{last:'1790000000',called:false});
      assert.equal(await candidate(tx),'1790000000');
      assert.equal(await candidate(tx),'1790000001');
      assert.deepEqual(await state(tx),{last:'1790000001',called:true});
      assert.equal(assertNetlinkProviderRequestId('10'),'10');
      await tx.$executeRawUnsafe('DROP SEQUENCE '+sequence);
    });
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE');}
    finally{await admin.$disconnect();}
  }
});

test('read-only database proof cannot consume the provider sequence; concurrent allocation never duplicates rolled-back reservations',{skip:!isolated()},async()=>{
  const {PrismaClient}=await import('@prisma/client');
  const admin=new PrismaClient();
  const schema='netlink_allocator_concurrent_'+randomUUID().replaceAll('-','');
  const url=new URL(process.env.DATABASE_URL);
  url.searchParams.set('schema',schema);url.searchParams.set('connection_limit','10');
  const db=new PrismaClient({datasourceUrl:url.href});
  try{
    await admin.$executeRawUnsafe('CREATE SCHEMA "'+schema+'"');
    await db.$executeRawUnsafe(base);
    const before=await state(db);
    await assert.rejects(db.$transaction(async tx=>{
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      assert.equal((await tx.$queryRawUnsafe("SELECT current_setting('transaction_read_only') AS readonly"))[0].readonly,'on');
      return candidate(tx);
    }),err=>err?.meta?.code==='25006');
    assert.deepEqual(await state(db),before);
    const allocations=await Promise.all(Array.from({length:8},()=>db.$transaction(async tx=>{
      const ids=[];
      for(let i=0;i<4;i++)ids.push(Number(await candidate(tx)));
      return ids;
    },{timeout:15000})));
    const ids=allocations.flat();
    assert.equal(ids.length,32);assert.equal(new Set(ids).size,32);
    assert.deepEqual(ids.sort((a,b)=>a-b),Array.from({length:32},(_,i)=>1790000000+i));
    let rolled;
    await assert.rejects(db.$transaction(async tx=>{
      rolled=Number(await candidate(tx));
      throw Error('INTENTIONAL_SYNTHETIC_ROLLBACK');
    }),/INTENTIONAL_SYNTHETIC_ROLLBACK/);
    const next=Number(await candidate(db));
    assert.equal(rolled,1790000032);assert.equal(next,1790000033);
    assert.deepEqual(await state(db),{last:'1790000033',called:true});
  }finally{
    await db.$disconnect();
    try{await admin.$executeRawUnsafe('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE');}
    finally{await admin.$disconnect();}
  }
});
