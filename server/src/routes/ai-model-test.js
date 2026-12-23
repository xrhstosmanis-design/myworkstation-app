import {Router} from 'express';
import {z} from 'zod';
import {prisma} from '../prisma.js';
import {readPosInvoiceWithAssistant} from '../lib/pos-invoice-assistant-reading.js';
import {createModelTest,createModelTestRepository} from '../services/ai-model-test.js';

const startSchema=z.object({models:z.array(z.string().min(1).max(80)).min(1).max(3),sample:z.number().int(),costConfirmed:z.literal(true)}).strict();
export function createAiModelTestRoutes({db=prisma,service=createModelTest({repository:createModelTestRepository(db),read:readPosInvoiceWithAssistant})}={}){
  const router=Router();
  // A support session opened for one customer (supportContext) is not allowed.
  router.use((req,res,next)=>{
    const superAdmin=req.user?.isSuperAdmin===true&&req.user.platformRole==='SUPER_ADMIN'&&!req.user.supportContext;
    if(!superAdmin)return res.status(403).json({error:'Η δοκιμή μοντέλων είναι διαθέσιμη μόνο στον Super Admin.'});
    res.set('Cache-Control','no-store');next();
  });
  const run=work=>async(req,res,next)=>{try{res.json(await work(req))}catch(error){
    if(error instanceof z.ZodError)return res.status(400).json({error:'Έλεγξε τα μοντέλα, το πλήθος και την επιβεβαίωση κόστους.'});
    if([400,409].includes(error?.status))return res.status(error.status).json({error:error.message});
    next(error);
  }};
  router.get('/',run(async()=>service.status()));
  router.post('/start',run(async req=>{
    const input=startSchema.parse(req.body||{});
    const result=await service.start(input);
    await db.authAudit.create({data:{userId:req.user.id,email:req.user.email||'super-admin',event:'AI_MODEL_TEST_STARTED',success:true,deviceName:`${input.models.join(', ')} · ${input.sample} τιμολόγια`.slice(0,190)}}).catch(()=>console.error('AI_MODEL_TEST_AUDIT_FAILED'));
    return result;
  }));
  router.post('/cancel',run(async()=>service.cancel()));
  return router;
}
export default createAiModelTestRoutes();
