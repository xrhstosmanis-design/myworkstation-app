// 23/12/2026 — «Φθηνότερος προμηθευτής»: ανάγνωση ευρημάτων ενός καταστήματος. Μόνο Ιδιοκτήτης/Super Admin.
import {prisma} from "../prisma.js";
import {computeCheaperSuppliers} from "../services/cheaper-supplier.js";

const allowed = req => req.user?.staffAccess !== true && req.user?.tokenType !== "STORE_OPERATOR" && ["SUPER_ADMIN", "OWNER"].includes(req.user?.role);
export function createCheaperSupplierHandler({db = prisma, now = () => new Date()} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(storeId)) return res.status(400).json({error: "Μη έγκυρο κατάστημα."});
    const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if (!store) return res.sendStatus(404);
    const r = await computeCheaperSuppliers(db, {companyId: req.user.companyId, storeId, now: now()});
    res.json({ok: true, storeName: store.name, ...r, items: r.items.map(({key, ...i}) => i)});
  } catch (e) {next(e)}};
}
