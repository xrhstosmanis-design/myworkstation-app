import {posCashPapersEnabled} from '../services/cash-paper-pos-submission.js';
import {Router} from 'express';
import {prisma} from '../prisma.js';
import {companyModuleState,effectiveModuleEnabled} from '../middleware/module-access.js';
import {cashPaperBusinessDay} from '../services/cash-chat-evidence.js';
import {paperError} from '../services/cash-paper-contract.js';
import {createCashPaperProvider} from '../services/cash-paper-provider.js';
import {createCashPaperReader} from '../services/cash-paper-reader.js';
import {createCashPaperRepository} from '../services/cash-paper-repository.js';
import {parsePosCashPapers,readPosCashPaperSubmission,savePosCashPaperSubmission} from '../services/cash-paper-pos-submission.js';
import {walletActivityFromRequest} from '../services/ai-wallet-activity.js';

const router=Router();
const repository=createCashPaperRepository(prisma);
const reader=createCashPaperReader({repository,provider:createCashPaperProvider()});

async function authorize(req){
  const {companyId,tokenType,operatorId,id,permissions}=req.user??{};
  const {storeId}=req.params;
  if(tokenType!=='STORE_OPERATOR'||storeId!==req.user.storeId||!companyId||!(operatorId||id)||!permissions?.includes('POS_CASH')){
    throw paperError('CASH_PAPER_ACCESS_DENIED',403);
  }
  const store=await prisma.store.findFirst({where:{id:storeId,companyId,active:true,company:{active:true}},select:{id:true}});
  if(!store)throw paperError('CASH_PAPER_NOT_FOUND',404);
  const scope={companyId,storeId};
  const license=await companyModuleState(companyId,{db:prisma});
  if(!license?.licenseAllowed)throw paperError('CASH_PAPER_ACCESS_DENIED',403);
  for(const moduleKey of ['CASH_CONTROL','AI_READER']){
    const [override]=await prisma.$queryRaw`SELECT "active","startsAt","endsAt" FROM "StorePaidModule"
      WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "moduleKey"=${moduleKey} LIMIT 1`;
    if(!effectiveModuleEnabled(license.activeModules.includes(moduleKey),override?{...override,configured:true}:{configured:false})){
      throw paperError('CASH_PAPER_ACCESS_DENIED',403);
    }
  }
  scope.generation=await repository.generation(scope);
  const day=new Date(cashPaperBusinessDay(Date.now())+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()-1);
  return {scope,cashDay:day.toISOString().slice(0,10),actor:{id:operatorId||id,fullName:req.user.fullName}};
}

const handler=action=>async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(!posCashPapersEnabled(req.params.storeId))return res.status(404).json({available:false});
  try{
    const context=await authorize(req);
    return res.json(await action(req,context));
  }catch(error){
    const messages={
      CASH_PAPER_ACCESS_DENIED:'Δεν υπάρχει πρόσβαση στα χειρόγραφα.',
      CASH_PAPER_DAY_CHANGED:'Η ημερομηνία άλλαξε. Άνοιξε ξανά την υποβολή.',
      CASH_PAPER_REFRESH:'Άλλαξε η υποβολή. Ανανέωσε το POS για να δεις τις φωτογραφίες.',
      CASH_PAPER_LIMIT:'Χωρούν έως πέντε φωτογραφίες ανά ημέρα.',
      CASH_PAPER_ALREADY_SUBMITTED:'Υπάρχει ήδη οριστική υποβολή για την ημέρα.',
      CASH_PAPER_DUPLICATE_PHOTO:'Η ίδια φωτογραφία προστέθηκε δύο φορές.',
      CASH_PAPER_UNSUPPORTED:'Επίλεξε έως πέντε φωτογραφίες JPG, PNG ή WebP, συνολικά έως 3 MB.'
    };
    return res.status(error.status>=400&&error.status<=503?error.status:503)
      .json({error:messages[error.code]||'Δεν ολοκληρώθηκε το αίτημα χειρογράφων.'});
  }
};

async function view(scope,cashDay,submission){
  const reading=await Promise.all((submission?.photos??[]).map(photo=>repository.get(scope,photo.checksum)));
  if(await repository.generation(scope)!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
  return {storeId:scope.storeId,generation:scope.generation,cashDay,submitted:Boolean(submission),reading:reading.map(result=>result.status)};
}

router.get('/stores/:storeId/cash-papers',handler(async(req,{scope,cashDay})=>
  view(scope,cashDay,await readPosCashPaperSubmission(prisma,scope,cashDay))
));

router.post('/stores/:storeId/cash-papers',handler(async(req,{scope,cashDay,actor})=>{
  const input=parsePosCashPapers(scope,req.body,cashDay);
  if(input.generation!==scope.generation)throw paperError('STORE_LIFECYCLE_STALE_GENERATION');
  const submission=await savePosCashPaperSubmission(prisma,scope,actor.id,input);
  for(const photo of submission.photos.slice(input.appendAfter??0)){
    try{
      scope.activity=walletActivityFromRequest(req,{storeId:scope.storeId,purpose:'CASH_PAPER_READING',documentId:photo.messageId});
      await reader.read(scope,actor,photo);
    }catch{
      // The upload is durable. A retry reuses it and resumes any unclaimed readings.
    }
  }
  return view(scope,cashDay,submission);
}));

export default router;
