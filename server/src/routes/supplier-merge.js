// 21/12/2026 (§4β): προεπισκόπηση και εκτέλεση συγχώνευσης διπλού προμηθευτή. Μόνο Ιδιοκτήτης/Super Admin.
import {z} from "zod";
import {prisma} from "../prisma.js";
import {planSupplierMerge, applySupplierMerge} from "../services/supplier-merge.js";

const allowed = req => req.user?.staffAccess !== true && req.user?.tokenType !== "STORE_OPERATOR" && ["SUPER_ADMIN", "OWNER"].includes(req.user?.role);
const ids = {storeId: z.string().min(1).max(180), targetId: z.string().min(1).max(180), sourceId: z.string().min(1).max(180)};
const previewBody = z.object(ids).strict();
const applyBody = z.object({...ids, reason: z.string().trim().min(5).max(300)}).strict();

async function storeOf(db, companyId, storeId) {
  const [s] = await db.$queryRaw`SELECT "id" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${companyId} LIMIT 1`;
  return s;
}
export function createSupplierMergeHandlers({db = prisma} = {}) {
  return {
    preview: async (req, res, next) => {try {
      if (!allowed(req)) return res.sendStatus(403);
      const b = previewBody.parse(req.body || {});
      if (!await storeOf(db, req.user.companyId, b.storeId)) return res.sendStatus(404);
      res.json(await planSupplierMerge(db, {companyId: req.user.companyId, targetId: b.targetId, sourceId: b.sourceId}));
    } catch (e) {next(e)}},
    apply: async (req, res, next) => {try {
      if (!allowed(req)) return res.sendStatus(403);
      const b = applyBody.parse(req.body || {});
      if (!await storeOf(db, req.user.companyId, b.storeId)) return res.sendStatus(404);
      const r = await applySupplierMerge(db, {companyId: req.user.companyId, targetId: b.targetId, sourceId: b.sourceId, reason: b.reason,
        actorId: req.user.id, operatorId: req.user.operatorId || null, storeId: b.storeId});
      res.status(r.ok ? 200 : 409).json(r);
    } catch (e) {next(e)}},
  };
}
