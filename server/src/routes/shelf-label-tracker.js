// Ετικέτες ραφιού που εκκρεμούν (νέα είδη / αλλαγές τιμών) — βλ. services/shelf-label-tracker.js.
// GET  /api/shelf-labels/stores/:storeId/pending   Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος ή POS του ίδιου καταστήματος
// POST /api/shelf-labels/stores/:storeId/start     έναρξη παρακολούθησης (όχι POS)
// POST /api/shelf-labels/stores/:storeId/printed   {items:[{barcode,cents}], source}  — μετά την εκτύπωση
// GET  /api/shelf-labels/stores/:storeId/promotions  ταμπελάκια προσφορών (ενεργές + επόμενες 14 ημέρες), ίδια πρόσβαση με pending
// 22/12/2026: μόνο με ενεργό Price Checker· η παρακολούθηση ξεκινά αυτόματα στην πρώτη ανάγνωση μετά την ενεργοποίησή του.
import {z} from "zod";
import {prisma} from "../prisma.js";
import {getStoreLabelSettings} from "../services/store-label-settings.js";
import {requireStaffAction} from "../services/backoffice-staff-access.js";
import {readPromoShelfTags} from "../services/promo-shelf-tags.js";
import {readShelfLabelState,startShelfLabelTracking,markShelfLabelsPrinted,priceCheckerActive} from "../services/shelf-label-tracker.js";

const roles = new Set(["SUPER_ADMIN", "OWNER", "ADMIN", "MANAGER"]);
function allowed(user, storeId, {pos = true, staff = false, grant} = {}) {
  // Προσωπικό: μόνο με το δικαίωμα «Εκτύπωση ειδών και ετικετών» στο ίδιο κατάστημα (η αντιστοίχιση γίνεται στο staffRequestCapability).
  if (user?.staffAccess === true) return staff && grant?.capability === "products.print" && user.storeId === storeId;
  if (user?.tokenType === "STORE_OPERATOR") return pos && user.storeId === storeId;
  return roles.has(user?.role) && (!user.storeId || user.storeId === storeId);
}
async function scope(req, db) {
  const store = await db.store.findFirst({where: {id: req.params.storeId, companyId: req.user.companyId, active: true}, select: {id: true, companyId: true}});
  return store ? {companyId: store.companyId, storeId: store.id} : null;
}
const printed = z.object({items: z.array(z.object({barcode: z.string().regex(/^\d{6,18}$/), cents: z.number().int().min(1).max(99999999)}).strict()).min(1).max(500),
  source: z.enum(["POS", "BACKOFFICE", "CLAUDE", "INVOICE_LABELS"]).default("BACKOFFICE")}).strict();

const notTracked = {tracking: false, priceCheckerRequired: true, total: 0, pending: [], withoutBarcode: [], invalidBarcode: [], withoutPrice: [], settings: null};
const PRICE_CHECKER_REQUIRED = {error: "Οι ετικέτες ραφιού είναι μέρος του Price Checker, που δεν είναι ενεργό στο κατάστημα.", code: "PRICE_CHECKER_REQUIRED"};

export function createShelfLabelTrackerHandlers({db = prisma, priceCheckerEnabled = scope => priceCheckerActive(db, scope), labelSettings = getStoreLabelSettings} = {}) {
  const guard = (fn, opts) => async (req, res, next) => {try {
    res.set("Cache-Control", "private, no-store");
    if (!allowed(req.user, req.params.storeId, {...opts, grant: req.staffGrant})) return res.sendStatus(403);
    const s = await scope(req, db); if (!s) return res.sendStatus(404);
    return await fn(req, res, s);
  } catch (error) {next(error)}};
  return {
    pending: guard(async (req, res, s) => {
      if (!await priceCheckerEnabled(s)) return res.json(notTracked);
      let state = await readShelfLabelState(db, s);
      if (!state.tracking) {
        await startShelfLabelTracking(db, s, req.user);
        state = await readShelfLabelState(db, s);
      }
      res.json({...state, settings: state.tracking ? await labelSettings(s.companyId, s.storeId) : null});
    }, {staff: true}),
    // 27/12/2026: ταμπελάκια προσφορών· δεν εξαρτάται από το Price Checker.
    promotions: guard(async (req, res, s) => res.json({tags: await readPromoShelfTags(db, s), settings: await labelSettings(s.companyId, s.storeId)}), {staff: true}),
    start: guard(async (req, res, s) => await priceCheckerEnabled(s) ? res.json(await startShelfLabelTracking(db, s, req.user)) : res.status(403).json(PRICE_CHECKER_REQUIRED), {pos: false}),
    printed: guard(async (req, res, s) => {
      const input = printed.safeParse(req.body || {});
      if (!input.success) return res.status(400).json({error: "Έλεγξε τις ετικέτες που τυπώθηκαν."});
      const source = req.user.tokenType === "STORE_OPERATOR" ? "POS" : req.user.staffAccess === true ? "BACKOFFICE" : input.data.source;
      if (req.user.staffAccess === true) await requireStaffAction(db, req, s.storeId, "products.print");
      const r = await markShelfLabelsPrinted(db, s, req.user, {items: input.data.items, source});
      return r.ok ? res.json(r) : res.status(r.status || 409).json({error: r.error});
    }, {staff: true})
  };
}
