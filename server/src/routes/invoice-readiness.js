// 23/12/2026 — «Έτοιμα τιμολόγια»: ανάγνωση της εικόνας ενός καταστήματος. Μόνο Ιδιοκτήτης/Super Admin.
import {prisma} from "../prisma.js";
import {invoiceReadiness} from "../services/invoice-readiness.js";

const allowed = req => req.user?.staffAccess !== true && req.user?.tokenType !== "STORE_OPERATOR" && ["SUPER_ADMIN", "OWNER"].includes(req.user?.role);
export function createInvoiceReadinessHandler({db = prisma, now = () => new Date()} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(storeId)) return res.status(400).json({error: "Μη έγκυρο κατάστημα."});
    const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if (!store) return res.sendStatus(404);
    res.json({ok: true, storeName: store.name, ...await invoiceReadiness(db, {companyId: req.user.companyId, storeId, now: now()})});
  } catch (e) {next(e)}};
}
