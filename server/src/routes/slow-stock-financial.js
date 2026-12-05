import {staffFinancialProfile} from '../../../shared/backoffice-partner.mjs';
import {Router} from 'express';
import {z} from 'zod';
import {createHash} from 'node:crypto';
import {prisma} from '../prisma.js';
import {requireStoreModule,isPlatformSuperAdmin} from '../middleware/module-access.js';
import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {sendEmail} from '../services/mail.js';
import {readSlowStockReport,slowStockFilters,slowStockHash} from '../services/slow-stock-report.js';
import {slowStockText,slowStockLabel} from '../../../shared/slow-stock-report.mjs';
const base='/sales/financial-reports/slow-stock';
const emailSchema=z.object({storeId:z.string().min(1),from:z.string(),to:z.string(),search:z.string().max(120).default(''),maxSold:z.number().min(0).max(10000),operationId:z.string().uuid(),reportHash:z.string().regex(/^[a-f0-9]{64}$/),recipients:z.array(z.string().trim().max(254).email()).min(1).max(10)}).strict();
const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
export function createSlowStockFinancialRouter({db=prisma,moduleAccess=requireStoreModule,requireGrant=requireStaffGrant,reader=readSlowStockReport,send=sendEmail}={}){
 const router=Router();
 async function verify(req,storeId,email=false){
  const user=req.user,store=req.targetStore;if(!storeId||store?.id!==storeId||user?.tokenType==='STORE_OPERATOR')throw staffError();
  if(user?.supportContext&&(user.supportContext.companyId!==store.companyId||user.supportContext.storeId&&user.supportContext.storeId!==storeId))throw staffError();
  if(user?.staffAccess){
   const cap=email?'financial-slow-stock.email':'financial-slow-stock.read';
   if(user.storeId!==storeId||user.companyId!==store.companyId||req.staffGrant?.capability!==cap)throw staffError();
   if(!staffFinancialProfile((await requireGrant(db,user,storeId,'financial-slow-stock.read')).grant.profile))throw staffError();
   if(email&&!staffFinancialProfile((await requireGrant(db,user,storeId,cap)).grant.profile))throw staffError();
  }else if(!isPlatformSuperAdmin(user)&&(user?.role!=='OWNER'||user.companyId!==store.companyId||user.supportContext))throw staffError();
 }
 async function report(req,input,email=false){
  await verify(req,input.storeId,email);
  const filters=slowStockFilters(input);
  const data=await db.$transaction(tx=>reader(tx,{companyId:req.targetStore.companyId,storeId:input.storeId,filters}),{isolationLevel:'RepeatableRead',timeout:30000});
  if(data.storeId!==input.storeId||data.companyId!==req.targetStore.companyId)throw staffError();
  await verify(req,input.storeId,email);
  const name=req.targetStore.name||(await db.store.findFirst({where:{id:input.storeId,companyId:req.targetStore.companyId},select:{name:true}}))?.name;
  if(!name)throw staffError();
  const result={...data,storeName:String(name).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,200)};
  return {...result,reportHash:slowStockHash(result),canEmail:!req.user.staffAccess};
 }
 router.get(base,moduleAccess('LOW_VALUE_PRODUCTS'),async(req,res,next)=>{try{
  res.set('Cache-Control','private, no-store');
  const data=await report(req,req.query);
  if(req.user.staffAccess){try{data.canEmail=staffFinancialProfile((await requireGrant(db,req.user,req.query.storeId,'financial-slow-stock.email')).grant.profile)}catch{data.canEmail=false}}
  await verify(req,req.query.storeId);
  res.json(data);
 }catch(error){next(error)}});
 router.post(base+'/email',moduleAccess('LOW_VALUE_PRODUCTS'),async(req,res,next)=>{try{
  res.set('Cache-Control','private, no-store');const input=emailSchema.parse(req.body);
  const data=await report(req,input,true);
  if(data.reportHash!==input.reportHash)throw Object.assign(Error('Η αναφορά άλλαξε. Υπολόγισέ την ξανά πριν την αποστολή.'),{status:409});
  if(!req.user.id)throw staffError();
  const recipients=[...new Set(input.recipients.map(x=>x.toLowerCase()))].sort();
  const text=slowStockText(data);if(Buffer.byteLength(text,'utf8')>1000000)throw Object.assign(Error('Η αναφορά υπερβαίνει το όριο email. Περιόρισε την αναζήτηση.'),{status:413});
  const id='slow-stock-mail:'+hash([data.companyId,data.storeId,req.user.id,input.operationId]);
  const payload=hash([input.reportHash,recipients]);
  const scope={companyId:data.companyId,storeId:data.storeId,actorUserId:req.user.id,entityType:'SLOW_STOCK_MAIL',entityId:input.reportHash};
  const existing=async()=>{const a=await db.workforceAuditLog.findUnique({where:{id}});if(!a)return null;if(a.afterJson?.payload!==payload)throw Object.assign(Error('Το αίτημα αποστολής έχει ήδη χρησιμοποιηθεί.'),{status:409});return (await db.workforceAuditLog.findUnique({where:{id:id+':result'}}))?.afterJson||{status:'PENDING'}};
  const prior=await existing();if(prior)return res.json(prior);
  await verify(req,input.storeId,true);
  const claim=await db.workforceAuditLog.createMany({data:[{id,...scope,action:'SLOW_STOCK_MAIL_ATTEMPT',afterJson:{payload,recipients}}],skipDuplicates:true});
  if(!claim.count)return res.json(await existing());
  let outcome;
  try{const sent=await send({companyId:data.companyId,storeId:data.storeId,to:recipients,subject:`${slowStockLabel} · ${data.storeName} · ${data.from} έως ${data.to}`,text,includeDeliveryResult:true});
   const accepted=(sent.accepted||[]).filter(x=>recipients.includes(x));outcome={status:accepted.length===recipients.length?'SENT':accepted.length?'PARTIAL':'UNKNOWN',accepted,messageId:sent.messageId||null};
  }catch{outcome={status:'UNKNOWN'}}
  await db.workforceAuditLog.create({data:{id:id+':result',...scope,action:'SLOW_STOCK_MAIL_RESULT',afterJson:outcome}});
  res.json(outcome);
 }catch(error){next(error)}});
 return router;
}
export default createSlowStockFinancialRouter();
