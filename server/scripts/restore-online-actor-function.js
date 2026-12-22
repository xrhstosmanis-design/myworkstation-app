// Startup, before the lifecycle guard check (ensure-pos-cash-paper-schema.js):
// restore the reviewed body of mws_preserve_online_transaction_actor() if a
// previous start left a different one (22/12/2026: deploy blocked by
// "Changed reviewed database guard: StoreTransaction.mws_preserve_online_transaction_actor_trg").
// CREATE OR REPLACE FUNCTION takes no table lock; it is skipped when already identical.
import {PrismaClient} from '@prisma/client';
import {ONLINE_ACTOR_FUNCTION_SQL} from '../src/online-actor-function.js';
const body=ONLINE_ACTOR_FUNCTION_SQL.slice(ONLINE_ACTOR_FUNCTION_SQL.indexOf('$$')+2,ONLINE_ACTOR_FUNCTION_SQL.lastIndexOf('$$'));
const prisma=new PrismaClient();
try{
  const rows=await prisma.$queryRaw`SELECT p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname=current_schema() AND p.proname='mws_preserve_online_transaction_actor' AND p.pronargs=0`;
  if(rows.length===1&&rows[0].prosrc!==body){
    await prisma.$executeRawUnsafe(ONLINE_ACTOR_FUNCTION_SQL);
    console.log('[startup] online actor function restored to the reviewed definition');
  }
}catch(error){console.warn('[startup] online actor function check skipped:',error?.message||error)}
finally{await prisma.$disconnect()}
