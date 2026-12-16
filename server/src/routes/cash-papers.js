import {z} from 'zod';
import {posCashPapersEnabled} from '../services/cash-paper-pos-submission.js';
import {walletActivityFromRequest} from '../services/ai-wallet-activity.js';
import {Router} from 'express';
import {prisma} from '../prisma.js';
import {companyModuleState,effectiveModuleEnabled} from '../middleware/module-access.js';
import {readCashChatEvidence} from '../services/cash-chat-evidence.js';
import {createCashPaperRepository} from '../services/cash-paper-repository.js';
import {createCashPaperReader} from '../services/cash-paper-reader.js';
import {createCashPaperProvider} from '../services/cash-paper-provider.js';
import {paperRequest,paperError} from '../services/cash-paper-contract.js';
import {readPosCashPaperSubmission} from '../services/cash-paper-pos-submission.js';
import {automaticPaperRequest,createAutomaticPaperRunner,boundAutomaticPaperDiscovery} from '../services/cash-paper-automatic.js';

export async function authorizeCashPaper(db,user,storeId,{pos=false}={}){
  if(!user?.id||user.tokenType==='STORE_OPERATOR'||user.tokenType==='STORE_CHAT_OPERATOR')throw paperError('CASH_PAPER_ACCESS_DENIED',403);
  const actor=await db.user.findUnique({where:{id:user.id},select:{id:true,fullName:true,role:true,companyId:true,mustChangePassword:true}});
  if(!actor||actor.mustChangePassword||!['SUPER_ADMIN','OWNER'].includes(actor.role))throw paperError('CASH_PAPER_ACCESS_DENIED',403);
  const store=await db.store.findUnique({where:{id:storeId},select:{id:true,companyId:true,active:true,company:{select:{active:true}}}});
  if(!store?.active||!store.company?.active)throw paperError('CASH_PAPER_NOT_FOUND',404);
  if(actor.role!=='SUPER_ADMIN'){
    if(user.companyId!==store.companyId)throw paperError('CASH_PAPER_NOT_FOUND',404);
    if(actor.companyId!==store.companyId){
      const access=await db.$queryRaw`SELECT "ownerId" FROM "OwnerCompanyAccess" WHERE "ownerId"=${actor.id} AND "companyId"=${store.companyId} LIMIT 1`;
      if(!access.length)throw paperError('CASH_PAPER_NOT_FOUND',404);
    }
    const licence=await companyModuleState(store.companyId,{db});
    if(!licence?.licenseAllowed)throw paperError('CASH_PAPER_ACCESS_DENIED',403);
    for(const moduleKey of pos?['CASH_CONTROL','AI_READER']:['CASH_CONTROL','STORE_CHAT','AI_READER']){
      const rows=await db.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule" WHERE "storeId"=${store.id} AND "moduleKey"=${moduleKey} LIMIT 1`;
      if(!effectiveModuleEnabled(licence.activeModules.includes(moduleKey),rows[0]?{...rows[0],configured:true}:{configured:false}))throw paperError('CASH_PAPER_ACCESS_DENIED',403);
    }
  }
  return {scope:{companyId:store.companyId,storeId:store.id},actor};
}
const errorResponse=(res,error)=>{
  const allowed=new Set(['CASH_PAPER_RETRY_UNAVAILABLE','CASH_PAPER_ACCESS_DENIED','CASH_PAPER_NOT_FOUND','CASH_PAPER_UNSUPPORTED','CASH_PAPER_SOURCE_CHANGED','CASH_PAPER_PROVIDER_UNAVAILABLE','CASH_PAPER_BUSY','CASH_PAPER_REREAD_UNAVAILABLE','STORE_LIFECYCLE_STALE_GENERATION','STORE_LIFECYCLE_MAINTENANCE']);
  const code=allowed.has(error?.code)?error.code:'CASH_PAPER_UNAVAILABLE';
  const messages={CASH_PAPER_RETRY_UNAVAILABLE:'Η επανάληψη δεν είναι διαθέσιμη. Ανανέωσε την προβολή.',CASH_PAPER_ACCESS_DENIED:'Δεν υπάρχει πρόσβαση στην ανάγνωση χειρόγραφων.',CASH_PAPER_NOT_FOUND:'Δεν βρέθηκε το κατάστημα ή το συνημμένο.',CASH_PAPER_UNSUPPORTED:'Το συνημμένο δεν μπορεί να διαβαστεί με ασφάλεια.',CASH_PAPER_SOURCE_CHANGED:'Το συνημμένο άλλαξε. Ανανέωσε τα στοιχεία.',CASH_PAPER_PROVIDER_UNAVAILABLE:'Η ανάγνωση δεν είναι διαθέσιμη αυτή τη στιγμή.',CASH_PAPER_BUSY:'Εκτελούνται ήδη αναγνώσεις. Δοκίμασε ξανά αργότερα.',CASH_PAPER_REREAD_UNAVAILABLE:'Η νέα ανάγνωση διατίθεται για συνημμένα με ολοκληρωμένη πρώτη ανάγνωση.',STORE_LIFECYCLE_STALE_GENERATION:'Η κατάσταση καταστήματος άλλαξε. Ανανέωσε τα στοιχεία.',STORE_LIFECYCLE_MAINTENANCE:'Το κατάστημα βρίσκεται σε συντήρηση.'};
  const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<=503?error.status:503;
  res.status(status).json({error:messages[code]||'Δεν ολοκληρώθηκε η ανάγνωση. Το αίτημα χρειάζεται έλεγχο πριν επαναληφθεί.',code});
};
export function createPosCashPaperView({db,provider,repository=createCashPaperRepository(db),authorize=authorizeCashPaper}){
  return async(req,res)=>{try{
    if(!posCashPapersEnabled(req.params.storeId))throw paperError('CASH_PAPER_NOT_FOUND',404);
    const {scope,actor}=await authorize(db,req.user,req.params.storeId,{pos:true});scope.generation=await repository.generation(scope);
    res.setHeader('Cache-Control','private, no-store');
    const cashDay=req.query.cashDay;
    if(cashDay===undefined)return res.json({available:true,storeId:scope.storeId});
    const parsed=typeof cashDay==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(cashDay)?Date.parse(cashDay+'T00:00:00Z'):NaN;
    if(!Number.isFinite(parsed)||new Date(parsed).toISOString().slice(0,10)!==cashDay){
      return res.status(400).json({error:'Επίλεξε έγκυρη ημερομηνία.'});
    }
    const submission=await readPosCashPaperSubmission(db,scope,cashDay);
    const photos=await Promise.all((submission?.photos??[]).map(async photo=>{
      const source=await repository.source(scope,photo.messageId,photo.checksum);
      const reading=await repository.get(scope,photo.checksum);
      let retry=null;
      if(provider&&reading.reason==='READING_UNCERTAIN'&&!reading.retryUsed){
        retry=await repository.retryInfo(scope,actor,photo.messageId,photo.checksum,provider.retryModel?.(scope,photo.messageId)).catch(()=>null);
      }
      return {...photo,data:source.bytes.toString('base64'),reading,...(retry?{retry}:{})};
    }));
    await authorize(db,req.user,req.params.storeId,{pos:true});
    if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
    res.setHeader('Cache-Control','private, no-store');res.json({storeId:scope.storeId,cashDay,generation:scope.generation,photos});
  }catch(error){errorResponse(res,error);}};
}
export function createCashPaperRouter({db=prisma,provider=createCashPaperProvider(),authorize=authorizeCashPaper}={}){
  const router=Router(),repository=createCashPaperRepository(db),reader=createCashPaperReader({repository,provider});
  const automatic=createAutomaticPaperRunner({repository,reader,discover:async scope=>boundAutomaticPaperDiscovery(await readCashChatEvidence(db,scope))});
  router.post('/stores/:storeId/read-next',async(req,res)=>{try{
    const parsed=automaticPaperRequest.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Επίλεξε έγκυρη περίοδο και κατάσταση καταστήματος.',code:'CASH_PAPER_INVALID_REQUEST'});
    const {scope,actor}=await authorize(db,req.user,req.params.storeId);scope.generation=parsed.data.generation;
    scope.activity=walletActivityFromRequest({...req,user:{...req.user,companyId:scope.companyId}},{storeId:scope.storeId,purpose:'CASH_PAPER_READING'});
    const result=await automatic.readNext(scope,actor,parsed.data.period);
    await authorize(db,req.user,req.params.storeId);
    if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
    res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){errorResponse(res,error);}});
  router.get('/stores/:storeId/pos-submission',createPosCashPaperView({db,provider,repository,authorize}));
  router.get('/stores/:storeId',async(req,res)=>{try{
    const {scope}=await authorize(db,req.user,req.params.storeId);scope.generation=await repository.generation(scope);
    const discovery=await readCashChatEvidence(db,scope);
    const sources=[];
    for(const source of discovery.sources){const reading=source.checksum?await repository.get(scope,source.checksum):{status:'REQUIRES_REVIEW'};sources.push({...source,reading});}
    await authorize(db,req.user,req.params.storeId);
    if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
    res.setHeader('Cache-Control','private, no-store');res.json({...discovery,sources,storeId:scope.storeId,generation:scope.generation});
  }catch(error){errorResponse(res,error);}});
  const retryRequest=paperRequest.extend({confirmCharge:z.literal(true),messageId:z.string().startsWith('pos-cash-paper:').max(180)});
  const readAttachment=reread=>async(req,res)=>{try{
    const parsed=(reread==='retry'?retryRequest:paperRequest).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Μη έγκυρα στοιχεία συνημμένου.',code:'CASH_PAPER_INVALID_REQUEST'});
    const options={pos:parsed.data.messageId.startsWith('pos-cash-paper:')};
    const {scope,actor}=await authorize(db,req.user,req.params.storeId,options);scope.generation=parsed.data.generation;scope.activity=walletActivityFromRequest({...req,user:{...req.user,companyId:scope.companyId}},{storeId:scope.storeId,purpose:'CASH_PAPER_READING'});
    const result=await (reread==='retry'?reader.retry(scope,actor,parsed.data):reread?reader.reread(scope,actor,parsed.data):reader.read(scope,actor,parsed.data));
    await authorize(db,req.user,req.params.storeId,options);
    if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
    res.setHeader('Cache-Control','private, no-store');res.json({...result,storeId:scope.storeId,checksum:parsed.data.checksum,generation:scope.generation});
  }catch(error){errorResponse(res,error);}};
  router.post('/stores/:storeId/read',readAttachment(false));
  router.post('/stores/:storeId/reread',readAttachment(true));
  router.post('/stores/:storeId/retry',readAttachment('retry'));
  return router;
}
export default createCashPaperRouter();
