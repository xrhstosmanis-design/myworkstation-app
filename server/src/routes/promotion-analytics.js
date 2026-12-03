import {Router} from 'express';
import {prisma} from '../prisma.js';
import {requireStaffAction} from '../services/backoffice-staff-access.js';
import {isPlatformSuperAdmin,requireStoreModule} from '../middleware/module-access.js';
import {promotionAnalyticsFilters,readPromotionAnalytics} from '../services/promotion-analytics.js';
import {exportPromotionAnalytics} from '../services/promotion-analytics-export.js';

const staffCapability = 'promotions.advanced.read';

function requireAnalyticsRole(req,res,next) {
  const user = req.user;
  const managerAllowed = user?.staffAccess === true && req.staffGrant?.capability === staffCapability && user.storeId === req.params.storeId;
  const directAllowed = !user?.staffAccess && (user?.role === 'OWNER' || isPlatformSuperAdmin(user));
  if (user?.tokenType === 'STORE_OPERATOR' || (!managerAllowed && !directAllowed)) {
    return res.status(403).json({error:'Δεν επιτρέπεται η πρόσβαση στις Προηγμένες Αναλύσεις Προσφορών.'});
  }
  next();
}

export function createPromotionAnalyticsRouter({
  db = prisma,
  moduleAccess = requireStoreModule,
  readReport = readPromotionAnalytics,
  exportReport = exportPromotionAnalytics,
  verifyStaff = requireStaffAction
} = {}) {
  const router = Router();
  router.get('/stores/:storeId', requireAnalyticsRole, moduleAccess('OFFERS_ADVANCED'), async (req,res,next) => {
    res.set('Cache-Control','private, no-store');
    try {
      const store = req.targetStore;
      const support = req.user.supportContext;
      if (store?.id !== req.params.storeId ||
          (!isPlatformSuperAdmin(req.user) && req.user.companyId !== store.companyId) ||
          (support && (support.companyId !== store.companyId || (support.storeId && support.storeId !== store.id)))) {
        return res.status(404).json({error:'Δεν βρέθηκε κατάστημα.'});
      }
      const filters = promotionAnalyticsFilters(req.query);
      const target = await db.store.findFirst({
        where:{id:store.id,companyId:store.companyId,active:true},
        select:{id:true,companyId:true,name:true}
      });
      if (!target) return res.status(404).json({error:'Δεν βρέθηκε ενεργό κατάστημα.'});
      const report = await readReport(db,target,filters);
      const result = filters.format ? await exportReport(report,filters.format) : report;
      await verifyStaff(db,req,store.id,staffCapability);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });
  return router;
}

export default createPromotionAnalyticsRouter();
