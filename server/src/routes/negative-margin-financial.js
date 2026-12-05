import {staffFinancialProfile} from '../../../shared/backoffice-partner.mjs';
import {Router} from 'express';
import {prisma} from '../prisma.js';
import {requireStoreModule,isPlatformSuperAdmin} from '../middleware/module-access.js';
import {requireStaffGrant,staffError} from '../services/backoffice-staff-access.js';
import {readNegativeMarginSnapshot} from '../services/negative-margin-warnings.js';
import {z} from 'zod';
import {negativeMarginCapability} from '../../../shared/negative-margin-report.mjs';

export function createNegativeMarginFinancialRouter({db=prisma,moduleAccess=requireStoreModule,requireGrant=requireStaffGrant,reader=readNegativeMarginSnapshot}={}){
  const router=Router();
  for(const [report,{capability}] of Object.entries({'negative-margin':{capability:negativeMarginCapability}})){
    router.get(`/${report}`,moduleAccess('INVENTORY'),async(req,res,next)=>{
      res.set('Cache-Control','private, no-store');
      try{
        const storeId=req.query.storeId,store=req.targetStore,user=req.user;
        if(typeof storeId!=='string'||!storeId||store?.id!==storeId)throw staffError();
        const verify=async()=>{
          if(user?.tokenType==='STORE_OPERATOR')throw staffError();
          if(user?.supportContext&&(user.supportContext.companyId!==store.companyId||user.supportContext.storeId&&user.supportContext.storeId!==storeId))throw staffError();
          if(user?.staffAccess){
            if(user.storeId!==storeId||user.companyId!==store.companyId||req.staffGrant?.capability!==capability)throw staffError();
            if(!staffFinancialProfile((await requireGrant(db,user,storeId,capability)).grant.profile))throw staffError();
          }else if(!isPlatformSuperAdmin(user)&&(user?.role!=='OWNER'||user.companyId!==store.companyId||user.supportContext))throw staffError();
        };
        await verify();
        const filters=z.object({storeId:z.string().min(1),page:z.coerce.number().int().min(1).max(10000).default(1),search:z.string().trim().max(120).default('')}).strict().parse(req.query);
        const result=await reader(db,{companyId:store.companyId,storeId,page:filters.page,search:filters.search,financial:true});
        await verify();
        res.json(result);
      }catch(error){next(error)}
    });
  }
  return router;
}
export default createNegativeMarginFinancialRouter();
