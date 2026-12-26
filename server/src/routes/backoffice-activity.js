import express from 'express';
import {acknowledgeNotice, getActivitySettings, pendingNotice, previewActivity, setActivitySettings} from '../services/backoffice-activity.js';

// Εργαζόμενος: μόνο η ενημέρωση και το σήμα ανοιχτής σελίδας. Τα στοιχεία τα διαβάζει μόνο ο ιδιοκτήτης (authorizeStaffAdmin).
export function createBackofficeActivityRouter({db, authenticate, moduleGate}) {
  const router = express.Router();
  const run = fn => async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {res.json(await fn(req));} catch (error) {
      if (!error?.status) console.error('BACKOFFICE_ACTIVITY_FAILED', error?.message || error);
      res.status(error?.status || 500).json({error: error?.status ? error.message : 'Δεν ολοκληρώθηκε η ενέργεια.', code: error?.code || null});
    }
  };
  router.get('/activity-notice', authenticate, run(req => pendingNotice(db, req.user, {moduleGate})));
  router.post('/activity-notice', authenticate, run(req => acknowledgeNotice(db, req.user, {moduleGate})));
  router.post('/activity-presence', authenticate, run(async () => ({ok: true})));
  router.get('/admin/stores/:storeId/activity-report', authenticate, run(req => getActivitySettings(db, req.user, req.params.storeId, {moduleGate})));
  router.put('/admin/stores/:storeId/activity-report', authenticate, run(req => setActivitySettings(db, req.user, req.params.storeId, req.body, {moduleGate})));
  router.get('/admin/stores/:storeId/activity-report/preview', authenticate, run(req => previewActivity(db, req.user, req.params.storeId, {moduleGate})));
  return router;
}
