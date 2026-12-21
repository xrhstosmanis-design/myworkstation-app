// Ετικέτες ραφιού που εκκρεμούν (νέα είδη / αλλαγές τιμών) — βλ. services/shelf-label-tracker.js.
// GET  /api/shelf-labels/stores/:storeId/pending   Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος ή POS του ίδιου καταστήματος
// POST /api/shelf-labels/stores/:storeId/start     έναρξη παρακολούθησης (όχι POS)
// POST /api/shelf-labels/stores/:storeId/printed   {items:[{barcode,cents}], source}  — μετά την εκτύπωση
import {z} from "zod";
import {prisma} from "../prisma.js";
import {getStoreLabelSettings} from "../services/store-label-settings.js";
import {readShelfLabelState,startShelfLabelTracking,markShelfLabelsPrinted} from "../services/shelf-label-tracker.js";

const roles = new Set(["SUPER_ADMIN", "OWNER", "ADMIN", "MANAGER"]);
function allowed(user, storeId, {pos = true} = {}) {
  if (user?.staffAccess === true) return false;
  if (user?.tokenType === "STORE_OPERATOR") return pos && user.storeId === storeId;
  return roles.has(user?.role) && (!user.storeId || user.storeId === storeId);
}
async function scope(req) {
  const store = await prisma.store.findFirst({where: {id: req.params.storeId, companyId: req.user.companyId, active: true}, select: {id: true, companyId: true}});
  return store ? {companyId: store.companyId, storeId: store.id} : null;
}
const printed = z.object({items: z.array(z.object({barcode: z.string().regex(/^\d{6,18}$/), cents: z.number().int().min(1).max(99999999)}).strict()).min(1).max(500),
  source: z.enum(["POS", "BACKOFFICE", "CLAUDE", "INVOICE_LABELS"]).default("BACKOFFICE")}).strict();

export function createShelfLabelTrackerHandlers({db = prisma} = {}) {
  const guard = (fn, opts) => async (req, res, next) => {try {
    res.set("Cache-Control", "private, no-store");
    if (!allowed(req.user, req.params.storeId, opts)) return res.sendStatus(403);
    const s = await scope(req); if (!s) return res.sendStatus(404);
    return await fn(req, res, s);
  } catch (error) {next(error)}};
  return {
    pending: guard(async (req, res, s) => {
      const state = await readShelfLabelState(db, s);
      res.json({...state, settings: state.tracking ? await getStoreLabelSettings(s.companyId, s.storeId) : null});
    }),
    start: guard(async (req, res, s) => res.json(await startShelfLabelTracking(db, s, req.user)), {pos: false}),
    printed: guard(async (req, res, s) => {
      const input = printed.safeParse(req.body || {});
      if (!input.success) return res.status(400).json({error: "Έλεγξε τις ετικέτες που τυπώθηκαν."});
      const source = req.user.tokenType === "STORE_OPERATOR" ? "POS" : input.data.source;
      const r = await markShelfLabelsPrinted(db, s, req.user, {items: input.data.items, source});
      return r.ok ? res.json(r) : res.status(r.status || 409).json({error: r.error});
    })
  };
}
