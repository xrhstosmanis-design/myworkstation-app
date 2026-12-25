// 26/12/2026 — Έλεγχος προμηθευτών ανά μήνα: MyWorkStation έναντι myDATA, πληρωμές και υπόλοιπα. Μόνο Ιδιοκτήτης/Super Admin.
import {prisma} from "../prisma.js";
import {computeSupplierReconciliation, supplierEmailCandidates} from "../services/supplier-reconciliation.js";
import {readSupplierBalances} from "./supplier-global-reports.js";

const allowed = req => req.user?.staffAccess !== true && req.user?.tokenType !== "STORE_OPERATOR" && ["SUPER_ADMIN", "OWNER"].includes(req.user?.role);
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const lastDay = month => {const [y, m] = month.split("-").map(Number); return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;};

export async function supplierReconciliationReport(db, {companyId, storeId, month}) {
  const result = await computeSupplierReconciliation(db, {companyId, storeId, month});
  const balances = await readSupplierBalances(companyId, {from: `${month}-01`, to: lastDay(month)}, {db});
  const byId = new Map(balances.items.map(b => [b.supplierId, b]));
  const digits = v => String(v ?? "").replace(/[^0-9]/g, "");
  const byVat = new Map(balances.items.filter(b => digits(b.taxId)).map(b => [digits(b.taxId), b]));
  const items = result.items.map(i => {
    const b = (i.supplierId && byId.get(i.supplierId)) || (i.vat && byVat.get(i.vat)) || null;
    return {...i, supplierId: i.supplierId || b?.supplierId || null, paymentsInMonth: b ? r2(b.payments) : null, balance: b ? r2(b.balance) : null};
  });
  return {...result, items};
}

export function createSupplierReconciliationHandler({db = prisma} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Ο έλεγχος προμηθευτών είναι για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || ""), month = String(req.query.month || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(storeId)) return res.status(400).json({error: "Μη έγκυρο κατάστημα."});
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({error: "Μη έγκυρος μήνας (YYYY-MM)."});
    const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if (!store) return res.sendStatus(404);
    res.json({ok: true, storeName: store.name, ...(await supplierReconciliationReport(db, {companyId: req.user.companyId, storeId, month}))});
  } catch (e) {next(e)}};
}

export function createSupplierEmailCandidatesHandler({db = prisma} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || "");
    if (!/^[A-Za-z0-9_-]{1,180}$/.test(storeId)) return res.status(400).json({error: "Μη έγκυρο κατάστημα."});
    const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
    if (!store) return res.sendStatus(404);
    res.json({ok: true, storeName: store.name, ...(await supplierEmailCandidates(db, {companyId: req.user.companyId, storeId}))});
  } catch (e) {next(e)}};
}
