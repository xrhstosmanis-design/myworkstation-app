import {recordNetlinkPrepaymentProof} from '../integrations/netlink/prepayment-proof.js';
import {assertNetlinkPrepaymentLimits,readNetlinkLimits} from '../integrations/netlink/prepayment-limits.js';
import {issueVodafoneReplacement} from '../integrations/netlink/vodafone-replacement-issue.js';
import {assertVodafoneReplacementEligible,quoteVodafoneReplacement,readVodafoneCashSettlement} from '../integrations/netlink/vodafone-replacement.js';
import {readNetlinkNativeEvidence} from '../integrations/netlink/paid-native-evidence.js';
import {netlinkCheckoutTerminal} from '../integrations/netlink/paid-checkout-readiness.js';
import {recordNetlinkVoucherDelivery} from '../integrations/netlink/voucher-delivery.js';
import {readReviewedRecoveryAccess} from '../integrations/netlink/paid-recovery-access.js';
import {createNetlinkPaidRecovery,readReversedRecoveryIds,recoveryFingerprint} from '../integrations/netlink/paid-recovery.js';
import {Router} from 'express';
import {z} from 'zod';
import {createNetlinkPaidStore} from '../integrations/netlink/paid-issuance-store.js';
const scopeSchema=z.object({storeId:z.string().trim().min(1).max(200)});
const requestId=z.string().uuid();
export function createPaidNetlinkRouter({db,provider,storeFor,prepareCheckout}){
 const router=Router(),store=createNetlinkPaidStore({db,provider}),recovery=createNetlinkPaidRecovery({db,provider});
 const privileged=user=>['OWNER','ADMIN','MANAGER'].includes(user?.role);
 const storeOperator=(user,tenant)=>user?.tokenType==='STORE_OPERATOR'&&['EMPLOYEE','MANAGER'].includes(user.role)&&user.storeId===tenant.storeId;
 async function authorized(req,tenant,id,{reviewedRecovery=false,receipt=false,nativeCheckout=false}={}){
  const row=await store.load(tenant,id);if(!row)throw Object.assign(new Error('Δεν βρέθηκε η κάρτα.'),{status:404});
  if(nativeCheckout&&row.checkoutContext?.kind==='RBS_NATIVE_COMMIT'&&await netlinkCheckoutTerminal(db,tenant,req)!==row.checkoutContext.terminalPos)throw Object.assign(new Error('Η κάρτα ανήκει σε διαφορετικό POS.'),{status:409,code:'NETLINK_CHECKOUT_TERMINAL'});
  if(row.operatorId===req.user.id||privileged(req.user))return row;
  if((reviewedRecovery||receipt)&&storeOperator(req.user,tenant)){
   const access=(await readReviewedRecoveryAccess(db,tenant,req.user.id,id))[0];
   if(access&&(access.handledByActor||reviewedRecovery&&access.ready))return row;
  }
  throw Object.assign(new Error('Η κάρτα ανήκει σε διαφορετικό χειριστή.'),{status:403});
 }
 const enabled=()=>{if(process.env.NETLINK_ENABLE_EXECUTE!=='true')throw Object.assign(new Error('Η έκδοση καρτών δεν έχει ενεργοποιηθεί κεντρικά.'),{status:409,code:'NETLINK_EXECUTE_LOCKED'})};
 async function scope(req,input){const {storeId}=scopeSchema.parse(input);await storeFor(req,storeId);return {companyId:req.user.companyId,storeId}}
 // Read-only selected station projection. No intent creation, payment or provider dispatch.
 router.get('/issuance-limits',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');const tenant=await scope(req,req.query);
  const balances=await readNetlinkLimits(provider(tenant));
  res.json({...balances,asOf:new Date().toISOString()});
 }catch(e){next(e)}});
 router.get('/issuance-intents',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');const tenant=await scope(req,req.query),isPos=storeOperator(req.user,tenant);
  const shared=isPos&&!privileged(req.user)?await readReviewedRecoveryAccess(db,tenant,req.user.id):[];
  const items=(await store.list(tenant,privileged(req.user)?null:req.user.id,shared.map(x=>x.requestId))).filter(item=>item.status!=='CANCELLED_UNISSUED');
  const reversed=new Set(await readReversedRecoveryIds(db,tenant,items.filter(item=>item.status==='RECOVERY_READY').map(item=>item.requestId)));
  res.json({items:items.map(item=>({...item,reversed:reversed.has(item.requestId),canArchive:privileged(req.user)&&reversed.has(item.requestId)})),canAuthorizeRecovery:privileged(req.user),canReprintIssued:privileged(req.user),canCompleteReviewedRecovery:privileged(req.user)||isPos,recoveryStationId:privileged(req.user)?(await recovery.reviewContext(tenant).catch(()=>null))?.stationId||null:null,recoveryEnabled:process.env.NETLINK_ENABLE_PAID_RECOVERY==='true'});
 }catch(e){next(e)}});
 router.get('/issuance-intents/:requestId/vodafone-replacement-preview',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');
  const tenant=await scope(req,req.query),id=requestId.parse(req.params.requestId);
  const original=await authorized(req,tenant,id);
  assertVodafoneReplacementEligible(original);
  const proof=await readNetlinkNativeEvidence(db,tenant,original);
  recoveryFingerprint(original,proof);
  const [saleState]=await db.$queryRaw`SELECT
   COALESCE(to_jsonb(s)->>'reversalState','') AS "reversalState",
   EXISTS(SELECT 1 FROM "Sale" reversal
    WHERE reversal."companyId"=s."companyId" AND reversal."storeId"=s."storeId"
      AND to_jsonb(reversal)->>'originalSaleId'=s."id" AND reversal."status" NOT IN ('CANCELLED','VOIDED')) AS "hasLinkedSale"
   FROM "Sale" s WHERE s."companyId"=${tenant.companyId} AND s."storeId"=${tenant.storeId} AND s."id"=${proof.sale.id}`;
  const settlement=saleState&&!saleState.reversalState?await readVodafoneCashSettlement(db,tenant,original):null;
  if(!saleState||saleState.reversalState||saleState.hasLinkedSale&&!settlement){
   throw Object.assign(new Error('Η αρχική πώληση έχει ήδη συνδεδεμένη αλλαγή ή επιστροφή.'),{status:409,code:'NETLINK_REPLACEMENT_ALREADY_LINKED'});
  }
  res.json({...quoteVodafoneReplacement(original,await provider(tenant).menu()),cashRecorded:Boolean(settlement),saleProductId:original.saleProductId});
 }catch(e){next(e)}});
 router.post('/issuance-intents/:requestId/vodafone-replacement-issue',async(req,res,next)=>{try{
  enabled();
  res.set('Cache-Control','no-store');
  const body=scopeSchema.extend({fulfillExistingPaidPurchase:z.literal(true)}).strict().parse(req.body);
  const tenant=await scope(req,body),originalId=requestId.parse(req.params.requestId);
  if(!storeOperator(req.user,tenant))throw Object.assign(new Error('Η αντικατάσταση εκδίδεται από το POS του καταστήματος.'),{status:403});
  await authorized(req,tenant,originalId);
  res.json(await issueVodafoneReplacement({db,scope:tenant,originalId,actor:req.user,provider:provider(tenant)}));
 }catch(e){next(e)}});
 router.post('/issuance-intents',async(req,res,next)=>{try{
  enabled();const body=z.object({storeId:scopeSchema.shape.storeId,requestId,checkoutId:requestId,productId:z.string().trim().min(1).max(160)}).strict().parse(req.body);const tenant=await scope(req,body);
  const checkoutContext=prepareCheckout?await prepareCheckout(db,tenant,body.checkoutId,req):undefined;
  res.status(201).json(await store.create(tenant,{...body,checkoutContext,actorId:req.user.id,actorName:req.user.fullName||null}));
 }catch(e){next(e)}});
 router.post('/issuance-checkouts/:checkoutId/check-limits',async(req,res,next)=>{
  try{
   enabled();
   res.set('Cache-Control','no-store');
   const body=scopeSchema.extend({requestIds:z.array(requestId).min(1).max(50).refine(ids=>new Set(ids).size===ids.length)}).strict().parse(req.body);
   const tenant=await scope(req,body),checkoutId=requestId.parse(req.params.checkoutId);
   const cards=[];
   for(const id of body.requestIds){
    const row=await authorized(req,tenant,id,{nativeCheckout:true});
    if(row.checkoutId!==checkoutId||row.status!=='READY_FOR_PAYMENT'||row.saleId||!(Date.parse(row.expiresAt)>Date.now())){
     throw Object.assign(new Error('Η κάρτα δεν είναι διαθέσιμη για τη συγκεκριμένη πληρωμή. Επίλεξέ την ξανά.'),{status:409,code:'NETLINK_INTENT_NOT_READY'});
    }
    cards.push(String(row.amount));
   }
   try{await assertNetlinkPrepaymentLimits(provider(tenant),cards)}catch(error){
    await recordNetlinkPrepaymentProof(db,tenant,{checkoutId,requestIds:body.requestIds,actorId:req.user.id,operatorId:req.user.operatorId},Date.now(),false);
    throw error;
   }
   await recordNetlinkPrepaymentProof(db,tenant,{checkoutId,requestIds:body.requestIds,actorId:req.user.id,operatorId:req.user.operatorId});
   res.json({allowed:true});
  }catch(error){next(error)}
 });
 router.post('/issuance-checkouts/:checkoutId/cash-received',async(req,res,next)=>{try{
  enabled();const body=scopeSchema.extend({received:z.literal(true),amount:z.number().positive(),requestIds:z.array(requestId).min(1).max(50).refine(ids=>new Set(ids).size===ids.length)}).strict().parse(req.body);
  const tenant=await scope(req,body),checkoutId=requestId.parse(req.params.checkoutId);
  for(const id of body.requestIds){const row=await authorized(req,tenant,id,{nativeCheckout:true});if(row.checkoutId!==checkoutId)throw Object.assign(new Error('Οι κάρτες δεν ανήκουν στο ίδιο καλάθι.'),{status:409})}
  res.json(await store.cashReceived(tenant,checkoutId,{requestIds:body.requestIds,actorId:req.user.id,amount:body.amount}));
 }catch(e){next(e)}});
 router.post('/issuance-intents/:requestId/issue',async(req,res,next)=>{try{enabled();res.set('Cache-Control','no-store');const tenant=await scope(req,req.body),id=requestId.parse(req.params.requestId);await authorized(req,tenant,id,{nativeCheckout:true});res.json(await store.issue(tenant,id))}catch(e){next(e)}});
 // Recovery is separately gated: reviewing provider evidence never purchases a card.
 router.post('/issuance-intents/:requestId/nonexecution-review',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');const body=scopeSchema.extend({confirmedNotExecuted:z.literal(true),expectedStationId:z.string().regex(/^[0-9]{1,20}$/),providerReference:z.string().trim().min(10).max(500),confirmedAt:z.string().datetime({offset:true}),expectedUpdatedAt:z.string().datetime({offset:true})}).strict().parse(req.body);
  const tenant=await scope(req,body),id=requestId.parse(req.params.requestId);if(!privileged(req.user))throw Object.assign(new Error('Ο έλεγχος παρόχου απαιτεί υπεύθυνο καταστήματος.'),{status:403});await authorized(req,tenant,id);
  res.json(await recovery.authorize(tenant,id,{...body,actorId:req.user.id}));
 }catch(e){next(e)}});
 router.post('/issuance-intents/:requestId/archive-unissued',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');
  const tenant=await scope(req,scopeSchema.strict().parse(req.body)),id=requestId.parse(req.params.requestId);
  if(!privileged(req.user))throw Object.assign(new Error('Η διαγραφή από τις εκκρεμότητες απαιτεί υπεύθυνο καταστήματος.'),{status:403});
  await authorized(req,tenant,id);
  res.json(await recovery.archive(tenant,id,{actorId:req.user.id}));
 }catch(e){next(e)}});
 router.post('/issuance-intents/:requestId/recover-paid',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');const body=scopeSchema.extend({fulfillExistingPaidPurchase:z.literal(true)}).strict().parse(req.body),tenant=await scope(req,body),id=requestId.parse(req.params.requestId);
  if(!privileged(req.user)&&!storeOperator(req.user,tenant))throw Object.assign(new Error('Η ολοκλήρωση απαιτεί είσοδο στο POS του καταστήματος.'),{status:403});await authorized(req,tenant,id,{reviewedRecovery:true});
  if(process.env.NETLINK_ENABLE_PAID_RECOVERY!=='true')throw Object.assign(new Error('Η ολοκλήρωση πληρωμένων καρτών δεν έχει ενεργοποιηθεί.'),{status:409,code:'NETLINK_RECOVERY_LOCKED'});
  res.json(await recovery.fulfill(tenant,id,{actorId:req.user.id}));
 }catch(e){next(e)}});
 router.post('/issuance-intents/:requestId/receipt',async(req,res,next)=>{try{
  res.set('Cache-Control','no-store');const tenant=await scope(req,req.body),id=requestId.parse(req.params.requestId);await authorized(req,tenant,id,{receipt:true});const receipt=await store.receipt(tenant,id);
  const delivery=await recordNetlinkVoucherDelivery({db,scope:tenant,requestId:id,actorId:req.user.id,operatorId:req.user.operatorId||req.user.id,role:req.user.role,allowReprint:privileged(req.user)});
  res.json({...receipt,...delivery});
 }catch(e){next(e)}});
 return router;
}
