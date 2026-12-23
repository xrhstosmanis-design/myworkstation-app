// 23/12/2026 — «Φύλακας κέρδους»: ανάγνωση ευρημάτων ενός καταστήματος. Μόνο Ιδιοκτήτης/Super Admin.
import {prisma} from "../prisma.js";
import {computeProfitGuard} from "../services/profit-guard.js";

const allowed = req => req.user?.staffAccess !== true && req.user?.tokenType !== "STORE_OPERATOR" && ["SUPER_ADMIN", "OWNER"].includes(req.user?.role);
export function createProfitGuardHandler({db = prisma, now = () => new Date()} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Ο Φύλακας κέρδους είναι για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || "");
    const days = Math.min(Math.max(Number.parseInt(req.query.days, 10) || 14, 1), 90);
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(storeId)) return res.status(400).json({error: "Μη έγκυρο κατάστημα."});
    const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if (!store) return res.sendStatus(404);
    const result = await computeProfitGuard(db, {companyId: req.user.companyId, storeId, days, now: now(), includeAll: req.query.all === "true"});
    res.json({ok: true, storeName: store.name, ...result, items: result.items.map(({eventIds, ...i}) => i), suspects: result.suspects.map(({eventIds, ...i}) => i)});
  } catch (e) {next(e)}};
}
