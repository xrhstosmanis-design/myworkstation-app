// 22/12/2026: πριν από το ensure-pos-cash-paper-schema (που ελέγχει τα reviewed database guards), φέρνει τη
// συνάρτηση mws_preserve_online_transaction_actor στο reviewed σώμα (sha 2306e1c6…). Σημασιολογικά ίδια· αλλάζει μόνο η στοίχιση.
import {PrismaClient} from '@prisma/client';
import {syncOnlineActorFunction} from '../src/online-actor-function.js';
const prisma=new PrismaClient();
try{
  const r=await syncOnlineActorFunction(prisma);
  console.log(`[startup] online actor function: ${r}`);
}catch(error){
  console.warn('[startup] online actor function sync skipped:',error?.message||error);
}finally{await prisma.$disconnect().catch(()=>{})}
