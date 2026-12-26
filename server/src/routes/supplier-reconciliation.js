// 26/12/2026 — Έλεγχος προμηθευτών ανά μήνα: MyWorkStation έναντι myDATA, πληρωμές και υπόλοιπα. Μόνο Ιδιοκτήτης/Super Admin.
import {prisma} from "../prisma.js";
import {computeSupplierReconciliation, supplierEmailCandidates} from "../services/supplier-reconciliation.js";
import {readSupplierBalances} from "./supplier-global-reports.js";
import {statementPlan, sendStatementRequests} from "../services/supplier-statements.js";
import {createAutomaticReportSmtpTransport} from "../services/mail.js";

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

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/, ID_RE = /^[A-Za-z0-9_-]{1,180}$/;
async function scopedStore(db, req, storeId) {
  if (!ID_RE.test(storeId)) return null;
  const [store] = await db.$queryRaw`SELECT "id","name" FROM "Store" WHERE "id"=${storeId} AND "companyId"=${req.user.companyId} LIMIT 1`;
  return store || null;
}
export function createStatementPlanHandler({db = prisma} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || ""), month = String(req.query.month || "");
    if (!MONTH_RE.test(month)) return res.status(400).json({error: "Μη έγκυρος μήνας (YYYY-MM)."});
    const store = await scopedStore(db, req, storeId);
    if (!store) return res.sendStatus(404);
    const {reconciliation, ...plan} = await statementPlan(db, {companyId: req.user.companyId, storeId, month});
    res.json({ok: true, storeName: store.name, ...plan});
  } catch (e) {next(e)}};
}
export function createStatementSendHandler({db = prisma, send = message => createAutomaticReportSmtpTransport({companyId: message.companyId, storeId: message.storeId}).sendMail({to: message.to, subject: message.subject, text: message.text, ...(message.replyTo ? {replyTo: message.replyTo} : {})})} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const body = req.body || {}, storeId = String(body.storeId || ""), month = String(body.month || "");
    const ids = Array.isArray(body.supplierIds) ? body.supplierIds.map(String).filter(x => ID_RE.test(x)) : [];
    if (!MONTH_RE.test(month) || !ids.length || ids.length > 200) return res.status(400).json({error: "Μη έγκυρο αίτημα."});
    const store = await scopedStore(db, req, storeId);
    if (!store) return res.sendStatus(404);
    res.json({ok: true, storeName: store.name, ...(await sendStatementRequests(db, {companyId: req.user.companyId, storeId, month, supplierIds: [...new Set(ids)], send, actorId: req.user.id || null}))});
  } catch (e) {next(e)}};
}

export function createStatementResultsHandler({db = prisma} = {}) {
  return async (req, res, next) => {try {
    if (!allowed(req)) return res.status(403).json({error: "Μόνο για τον Ιδιοκτήτη."});
    const storeId = String(req.query.storeId || ""), month = String(req.query.month || "");
    if (!MONTH_RE.test(month)) return res.status(400).json({error: "Μη έγκυρος μήνας (YYYY-MM)."});
    const store = await scopedStore(db, req, storeId);
    if (!store) return res.sendStatus(404);
    const rows = await db.$queryRaw`SELECT "eventType","createdAt","details" FROM "StoreOperatorAudit" WHERE "companyId"=${req.user.companyId} AND "storeId"=${storeId}
      AND "eventType" IN ('SUPPLIER_STATEMENT_REQUESTED','SUPPLIER_STATEMENT_RECEIVED') AND "details"->>'month'=${month} ORDER BY "createdAt" LIMIT 1000`;
    const received = new Map(rows.filter(r => r.eventType === "SUPPLIER_STATEMENT_RECEIVED").map(r => [r.details.token, r]));
    const requests = rows.filter(r => r.eventType === "SUPPLIER_STATEMENT_REQUESTED").map(r => {
      const got = received.get(r.details.token);
      return {supplierId: r.details.supplierId, supplierName: r.details.supplierName, to: r.details.to, requestedAt: r.createdAt, sendStatus: r.details.emailStatus,
        reply: got ? {receivedAt: got.createdAt, from: got.details.from, attachment: got.details.attachment, outcome: got.details.outcome, ok: got.details.ok, comparison: got.details.comparison} : null};
    });
    res.json({ok: true, storeName: store.name, month, requests, answered: requests.filter(r => r.reply).length, waiting: requests.filter(r => !r.reply).length});
  } catch (e) {next(e)}};
}
