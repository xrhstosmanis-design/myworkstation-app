import {Router} from 'express';
import {z} from 'zod';
import {prisma} from '../prisma.js';
import {requireStoreModule,companyModuleState,isCurrentlyActive} from '../middleware/module-access.js';
import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {readLifecycleGeneration,assertLifecycleMutation} from '../services/store-lifecycle-generation.js';
import {lifecycleContext} from '../services/store-lifecycle-context.js';
import {readTicketSnapshot,ticketProductOptions,ticketPaymentOptions,recordTicketOperation,ticketFail,readFareSales} from '../services/ticket-ledger.js';
import {greeceRangeDate} from '../../../shared/greece-time.mjs';

const roles=new Set(['SUPER_ADMIN','OWNER','ADMIN','MANAGER']);
export function ticketRequestGeneration(storeId,generation){
 if((lifecycleContext()[storeId]??'0')!==generation)throw Object.assign(new Error('Η φόρμα ανήκει σε προηγούμενη κατάσταση του καταστήματος. Κάνε ανανέωση πριν από νέα καταχώριση.'),{status:409,code:'STORE_LIFECYCLE_STALE_GENERATION'});
 return generation;
}
export async function authorizeTicketLedger(tx,req,scope,write=false){
 const u=req.user,capability=write?'payments.tickets-manage':'payments.read';
 if(!u?.id||u.tokenType==='STORE_OPERATOR')ticketFail(403,'Απαιτείται πρόσβαση BackOffice.');
 if(u.supportContext&&(u.supportContext.companyId!==scope.companyId||u.supportContext.storeId&&u.supportContext.storeId!==scope.storeId))ticketFail(403,'Το κατάστημα δεν ανήκει στην πρόσβαση υποστήριξης.');
 if(u.staffAccess){
  if(u.storeId!==scope.storeId||u.companyId!==scope.companyId||req.staffGrant?.capability!==capability)ticketFail(403,'Δεν υπάρχει δικαίωμα εισιτηρίων στο επιλεγμένο κατάστημα.');
  await requireStaffGrant(tx,u,scope.storeId,capability);
 }else{
  const [live]=await tx.$queryRaw`SELECT "id","role"::text,"companyId" FROM "User" WHERE "id"=${u.id} FOR SHARE`;
  if(!live||!roles.has(live.role)||!roles.has(u.role))ticketFail(403,'Δεν υπάρχει δικαίωμα διαχείρισης εισιτηρίων.');
  if(live.role!=='SUPER_ADMIN'&&live.companyId!==scope.companyId){
   if(live.role!=='OWNER'||u.ownerCompanyId!==scope.companyId)ticketFail(403,'Δεν υπάρχει πρόσβαση στην εταιρεία.');
   const access=await tx.$queryRaw`SELECT "ownerId" FROM "OwnerCompanyAccess" WHERE "ownerId"=${u.id} AND "companyId"=${scope.companyId} FOR SHARE`;
   if(!access.length)ticketFail(403,'Η πρόσβαση στην εταιρεία έχει αφαιρεθεί.');
  }
  if(live.role!=='SUPER_ADMIN'){
   await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id"=${scope.companyId} FOR SHARE`;
   const state=await companyModuleState(scope.companyId,{db:tx});
   const [override]=await tx.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "moduleKey"='CASH_CONTROL' FOR SHARE`;
   if(!state?.licenseAllowed||!(override?isCurrentlyActive(override):state.activeModules.includes('CASH_CONTROL')))ticketFail(403,'Η λειτουργία πληρωμών δεν είναι ενεργή.');
  }
 }
 const [store]=await tx.$queryRaw`SELECT "id","companyId","name" FROM "Store" WHERE "id"=${scope.storeId} AND "companyId"=${scope.companyId} AND "active"=true FOR SHARE`;
 if(!store)ticketFail(404,'Δεν βρέθηκε ενεργό κατάστημα.');
 return store;
}
export function createTicketLedgerRouter({db=prisma,moduleGuard=requireStoreModule,authorize=authorizeTicketLedger}={}){
 const router=Router();
 router.use('/stores/:storeId',moduleGuard('CASH_CONTROL'));
 router.get('/stores/:storeId',async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const scope={companyId:req.targetStore.companyId,storeId:req.params.storeId};
   const result=await db.$transaction(async tx=>{
    const store=await authorize(tx,req,scope);
    const lifecycle=await readLifecycleGeneration(tx,scope);
    const snapshot=await readTicketSnapshot(tx,{...scope,lifecycleGeneration:lifecycle.generation});
    return {...scope,store,snapshot,actorId:req.user.id,lifecycleGeneration:lifecycle.generation,canManage:!req.user.staffAccess};
   },{isolationLevel:'RepeatableRead',timeout:20000});
   // Read permission does not imply write permission; consult the live grant.
   if(req.user.staffAccess){
    try{await db.$transaction(tx=>requireStaffGrant(tx,req.user,scope.storeId,'payments.tickets-manage'));result.canManage=true}catch{result.canManage=false}
   }
   res.json(result);
  }catch(error){next(error)}
 });
 router.get('/stores/:storeId/products',async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const search=z.string().trim().max(100).parse(req.query.q||''),scope={companyId:req.targetStore.companyId,storeId:req.params.storeId};
   const products=await db.$transaction(async tx=>{await authorize(tx,req,scope);return ticketProductOptions(tx,scope,search)});
   res.json({...scope,products});
  }catch(error){next(error)}
 });
 // 24/12/2026: πωλήσεις εισιτηρίων σε διάστημα ώρας Ελλάδας (έως 48 ώρες), για τη σύγκριση με το μηχάνημα ΟΑΣΑ.
 router.get('/stores/:storeId/fare-sales',async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const stamp=z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/);
   const q=z.object({from:stamp,to:stamp}).parse({from:req.query.from,to:req.query.to});
   const from=greeceRangeDate(q.from),to=greeceRangeDate(q.to);
   if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||from>=to||to-from>48*3600000)ticketFail(400,'Μη έγκυρο διάστημα.');
   const scope={companyId:req.targetStore.companyId,storeId:req.params.storeId};
   const rows=await db.$transaction(async tx=>{await authorize(tx,req,scope);return readFareSales(tx,scope,{from,to})},{timeout:20000});
   res.json({...scope,from:q.from,to:q.to,timeZone:'Europe/Athens',fares:rows.map(r=>({name:r.name,quantity:Number(r.quantity),amount:Number(r.amount)}))});
  }catch(error){next(error)}
 });
 router.get('/stores/:storeId/payments',async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const scope={companyId:req.targetStore.companyId,storeId:req.params.storeId};
   const payments=await db.$transaction(async tx=>{await authorize(tx,req,scope);return ticketPaymentOptions(tx,scope)});
   res.json({...scope,payments});
  }catch(error){next(error)}
 });
 router.post('/stores/:storeId/events',async(req,res,next)=>{
  res.set('Cache-Control','private, no-store');
  try{
   const scope={companyId:req.targetStore.companyId,storeId:req.params.storeId};
   const result=await db.$transaction(tx=>recordTicketOperation(tx,scope,req.user,req.body,{
    authorize:(current,write)=>authorize(current,req,scope,write),
    lifecycle:(current,generation)=>assertLifecycleMutation(current,scope,ticketRequestGeneration(scope.storeId,generation))
   }),{timeout:20000});
   res.status(result.replayed?200:201).json({...scope,...result});
  }catch(error){next(error)}
 });
 return router;
}
export default createTicketLedgerRouter();
