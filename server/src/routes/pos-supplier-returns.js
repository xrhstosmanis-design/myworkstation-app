import {assertLifecycleMutation} from "../services/store-lifecycle-generation.js";
import {lifecycleContext} from "../services/store-lifecycle-context.js";
import {Router} from 'express';
import {prisma} from '../prisma.js';
import {authorizePosSupplierReturns,requireSupplierReturnModules,createPosSupplierReturn,readPosSupplierReturn,finalizePosSupplierReturn} from '../services/pos-supplier-returns.js';
import {readDispatchExchange,linkDispatchExchange,postDispatchStock} from '../services/dispatch-exchange.js';
const inTransaction=tx=>new Proxy(tx,{get(target,key){if(key==='$transaction')return fn=>fn(tx);const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value}});
export function createPosSupplierReturnsRouter({db=prisma,checkModules=requireSupplierReturnModules}={}){
 const router=Router();
 const handle=fn=>async(req,res,next)=>{try{
  const queryId=req.query?.storeId,bodyId=req.body?.storeId,storeId=String(queryId||bodyId||'');
  if(!storeId||[queryId,bodyId].some(id=>id!==undefined&&(typeof id!=='string'||id!==storeId)))return res.status(403).json({error:'Επίλεξε το σωστό κατάστημα.',code:'POS_SUPPLIER_RETURNS_STORE_DENIED'});
  const result=await db.$transaction(async tx=>{
   const scope=await authorizePosSupplierReturns(tx,req.user,storeId,{req});await checkModules(tx,scope);
   if(req.method!=='GET')await assertLifecycleMutation(tx,scope,lifecycleContext()[storeId]??'0');
   const output=await fn(tx,scope,req);await checkModules(tx,scope);return output;
  },{timeout:15000});
  res.set('Cache-Control','private, no-store');res.json(result);
 }catch(error){if(error?.name==='ZodError')return res.status(400).json({error:'Έλεγξε τα στοιχεία επιστροφής προμηθευτή.',code:'POS_SUPPLIER_RETURNS_INVALID'});if(error.status)return res.status(error.status).json({error:error.message,code:error.code});next(error)}};
 router.get('/suppliers',handle(async(tx,scope)=>tx.$queryRaw`SELECT "id","name","taxId","address","city" FROM "Supplier" WHERE "companyId"=${scope.companyId} AND "active"=true ORDER BY "name"`));
 router.get('/supplier-return-drafts',handle(async(tx,scope)=>({storeId:scope.storeId,items:await tx.$queryRaw`SELECT d."id",d."documentNumber",d."supplierId",d."recipientName",d."status",d."fiscalStatus",d."createdAt",COUNT(l."id")::int AS "lineCount" FROM "DispatchNote" d LEFT JOIN "DispatchNoteLine" l ON l."dispatchNoteId"=d."id" WHERE d."companyId"=${scope.companyId} AND d."storeId"=${scope.storeId} AND d."direction"='OUTBOUND' AND d."supplierId" IS NOT NULL GROUP BY d."id" ORDER BY d."createdAt" DESC,d."id" LIMIT 200`})));
 router.post('/supplier-return-drafts',handle((tx,scope,req)=>createPosSupplierReturn(tx,scope,req.body)));
 router.get('/supplier-return-drafts/:noteId',handle((tx,scope,req)=>readPosSupplierReturn(tx,scope,req.params.noteId)));
 router.post('/supplier-return-drafts/:noteId/finalize',handle((tx,scope,req)=>finalizePosSupplierReturn(tx,scope,req.params.noteId)));
 router.get('/supplier-return-drafts/:noteId/exchange',handle(async(tx,scope,req)=>{await readPosSupplierReturn(tx,scope,req.params.noteId);return {storeId:scope.storeId,noteId:req.params.noteId,...await readDispatchExchange(tx,{...scope,noteId:req.params.noteId})}}));
 router.post('/supplier-return-drafts/:noteId/exchange',handle(async(tx,scope,req)=>{await readPosSupplierReturn(tx,scope,req.params.noteId);return {storeId:scope.storeId,noteId:req.params.noteId,...await linkDispatchExchange(inTransaction(tx),{...scope,noteId:req.params.noteId},req.body?.lineIds)}}));
 // No verifier is accepted from JSON or installed here: missing actual provider is always a refusal.
 router.post('/supplier-return-drafts/:noteId/issue-with-stock',handle(async(tx,scope,req)=>{await readPosSupplierReturn(tx,scope,req.params.noteId);return postDispatchStock(inTransaction(tx),{...scope,noteId:req.params.noteId})}));
 // Do not fall through to unguarded legacy POS handlers or management routes.
 router.use((_req,res)=>res.status(403).json({error:'Η ενέργεια δεν ανήκει στις επιστροφές προμηθευτή POS.',code:'POS_SUPPLIER_RETURNS_ACTION_DENIED'}));
 return router;
}
export default createPosSupplierReturnsRouter();
