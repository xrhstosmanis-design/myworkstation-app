import {Router} from "express";
import {createHash, randomBytes, randomInt, randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";
import {z} from "zod";
import {auth} from "../middleware/auth.js";
import {isPlatformSuperAdmin} from "../middleware/module-access.js";
import {prisma} from "../prisma.js";
import {orderPhoto, readInvoicePassOrders, readInvoicePassSource, readMyDataOrders} from "../services/invoicepass-orders.js";
import {checkPhoto, codeKey, createPhotoReader, categoriesOf, kioskMatch, kmSupplier, learnCards, lineKey, matchPhoto, newItem, numberOf, photoInvoice, usedCards, withBefore, preparePhoto, searchCards, taxDigits, validTaxId, withCreated, AMOUNT_ONLY, joinPages, myDataInvoices, toPieces} from "../services/invoicepass-photos.js";
import {compareSources} from "../services/invoicepass-compare.js";
import QRCode from "qrcode";
import JSZip from "jszip";

// InvoicePass (28/12/2026, εντολή ιδιοκτήτη): το πρόγραμμα στον υπολογιστή του καταστήματος παίρνει από εδώ
// έτοιμες παρτίδες τιμολογίων αγοράς για το Kiosk Manager και στέλνει πίσω το αποτέλεσμα.
// Δεν διαβάζει και δεν αλλάζει αγορές, απόθεμα, πληρωμές ή ταμεία του MyWorkStation.
// Ανοιχτό στα καταστήματα του INVOICEPASS_STORE_IDS (προεπιλογή: ΚΑΤ). Τα υπόλοιπα τα ανοίγει ένα ένα ο Super Admin, συνδέοντας τον πρώτο υπολογιστή τους.
export const invoicePassStores = (raw = process.env.INVOICEPASS_STORE_IDS) =>
  new Set(String(raw ?? "kat-store").split(",").map(s => s.trim()).filter(Boolean));
const MAX_DEVICES = 3, MAX_LOG = 400_000;
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const hash = value => createHash("sha256").update(value).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");
const newCode = () => Array.from({length: 12}, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const cents = value => Math.round(value * 100);

const money = z.number().finite().min(0).max(1_000_000);
const text = max => z.string().trim().min(1).max(max);
const line = z.object({
  Name: text(200), Barcodes: z.array(text(120)).min(1).max(20), Qty: z.number().positive().max(1_000_000).refine(v => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6), Total: money.refine(v => v > 0),
  Exact: z.boolean().optional(), InvText: z.string().max(300).optional(), Code: z.string().max(80).optional(), NoSale: z.boolean().optional(), VatRate: z.number().min(0).max(100).optional(), OldCost: z.number().positive().max(100_000).optional(),
  Kiosk: z.boolean().optional(), OldCosts: z.array(z.object({Name: text(200), Cost: z.number().positive().max(100_000), Used: z.boolean().optional()}).strict()).max(6).optional(),
  Retail: z.number().positive().max(100).optional(), Want: z.number().int().positive().max(100_000).optional(), Before: z.object({Name: text(200), Qty: z.number().int().positive().max(100_000)}).strict().optional()
}).strict();
const invoice = z.object({
  Afm: z.string().regex(/^\d{9}$/), SupCode: z.string().regex(/^\d{1,9}$/).optional(), Label: text(200), Number: z.string().regex(/^\d{1,20}$/),
  Date: z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/), Net: money, Vat: money, Gross: money, Mark: z.string().regex(/^\d{10,20}$/).optional(), Lines: z.array(line).min(1).max(200)
}).strict().superRefine((v, ctx) => {
  const [d, m, y] = v.Date.split("/").map(Number), date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) ctx.addIssue({code: "custom", message: `${v.Label} ${v.Number}: λάθος ημερομηνία.`});
  if (v.Lines.reduce((sum, l) => sum + cents(l.Total), 0) !== cents(v.Net)) ctx.addIssue({code: "custom", message: `${v.Label} ${v.Number}: οι γραμμές δεν βγάζουν την καθαρή αξία.`});
  if (cents(v.Net) + cents(v.Vat) !== cents(v.Gross)) ctx.addIssue({code: "custom", message: `${v.Label} ${v.Number}: καθαρή αξία και ΦΠΑ δεν βγάζουν το σύνολο.`});
});
export const batchInput = z.object({
  invoices: z.array(invoice).min(1).max(40),
  fix: z.array(z.object({Name: text(200), Bad: text(200), Good: text(200)}).strict()).max(200).default([])
}).strict().superRefine((v, ctx) => {
  const keys = v.invoices.map(i => `${i.Afm}:${i.Number}`);
  if (new Set(keys).size !== keys.length) ctx.addIssue({code: "custom", message: "Το ίδιο τιμολόγιο υπάρχει δύο φορές στην παρτίδα."});
});

export async function ensureInvoicePassSchema(db) {
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassDevice" (
    "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "name" TEXT NOT NULL,
    "pairingHash" TEXT UNIQUE, "pairingExpiresAt" TIMESTAMPTZ NOT NULL, "deviceHash" TEXT UNIQUE,
    "version" TEXT, "lastSeenAt" TIMESTAMPTZ, "revokedAt" TIMESTAMPTZ, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassBatch" (
    "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY' CHECK ("status" IN ('READY','RUNNING','DONE','PARTIAL','CANCELLED')),
    "payload" JSONB NOT NULL, "invoiceCount" INTEGER NOT NULL, "grossCents" BIGINT NOT NULL,
    "createdBy" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "deviceId" TEXT, "startedAt" TIMESTAMPTZ,
    "finishedAt" TIMESTAMPTZ, "doneCount" INTEGER, "log" TEXT)`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "InvoicePassBatch_store_idx" ON "InvoicePassBatch" ("storeId","createdAt")`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassRead" (
    "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READY' CHECK ("status" IN ('READY','RUNNING','DONE','FAILED','CANCELLED')),
    "what" TEXT NOT NULL, "createdBy" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "deviceId" TEXT,
    "startedAt" TIMESTAMPTZ, "finishedAt" TIMESTAMPTZ, "counts" JSONB, "data" JSONB, "log" TEXT)`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassClient" (
    "id" TEXT PRIMARY KEY, "name" TEXT NOT NULL, "taxId" TEXT NOT NULL, "active" BOOLEAN NOT NULL DEFAULT TRUE,
    "createdBy" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "changedAt" TIMESTAMPTZ)`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassStart" (
    "storeId" TEXT PRIMARY KEY, "startDate" TEXT NOT NULL, "changedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassPhoto" (
    "id" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "storeId" TEXT NOT NULL, "source" TEXT NOT NULL, "hash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NEW' CHECK ("status" IN ('NEW','READING','READ','FAILED','DISMISSED')),
    "images" JSONB, "result" JSONB, "usage" JSONB, "error" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "readAt" TIMESTAMPTZ, UNIQUE ("storeId","hash"))`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassPhone" (
    "storeId" TEXT PRIMARY KEY, "companyId" TEXT NOT NULL, "token" TEXT NOT NULL UNIQUE, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassItem" (
    "storeId" TEXT NOT NULL, "companyId" TEXT NOT NULL, "name" TEXT NOT NULL, "barcode" TEXT NOT NULL, "needsBarcode" BOOLEAN NOT NULL, "category" TEXT NOT NULL, "sub" TEXT NOT NULL,
    "vat" DOUBLE PRECISION NOT NULL, "cost" DOUBLE PRECISION NOT NULL, "sale" DOUBLE PRECISION NOT NULL, "staff" DOUBLE PRECISION, "supplier" TEXT, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("storeId","name"))`);
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "InvoicePassChoice" (
    "storeId" TEXT NOT NULL, "companyId" TEXT NOT NULL, "supplierTaxId" TEXT NOT NULL, "lineKey" TEXT NOT NULL, "lineCode" TEXT NOT NULL, "lineName" TEXT NOT NULL,
    "card" TEXT, "cardCode" TEXT, "pieces" INTEGER NOT NULL, "changedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY ("storeId","supplierTaxId","lineKey"))`);
  await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "InvoicePassRead_store_idx" ON "InvoicePassRead" ("storeId","createdAt")`);
}

// Το πρόγραμμα των Windows, όπως είναι σε αυτή την έκδοση του server. Οι υπολογιστές ενημερώνονται μόνοι τους από εδώ.
const RELEASE_FILES = ["InvoicePass.ps1", "perasma.ps1", "syndesi.ps1"];
export function invoicePassRelease(root = new URL("../../../tools/windows-invoicepass/", import.meta.url)) {
  const files = RELEASE_FILES.map(name => {
    // Τα Windows PowerShell 5.1 θέλουν BOM για τα ελληνικά
    const bytes = Buffer.from("\ufeff" + readFileSync(new URL(name, root), "utf8").replace(/^\ufeff/, "").replace(/\r?\n/g, "\r\n"), "utf8");
    return {name, sha256: hash(bytes), content: bytes.toString("base64")};
  });
  const version = readFileSync(new URL("syndesi.ps1", root), "utf8").match(/^\$IpVersion = '(\d{1,4}\.\d{1,4})'\s*$/m)?.[1];
  if (!version) throw new Error("InvoicePass: λείπει η έκδοση του προγράμματος.");
  return {version, files};
}

// Η εγκατάσταση για νέο υπολογιστή: τα ίδια αρχεία με την ενημέρωση, μαζί με την εκκίνηση και το EGKATASTASI
export async function invoicePassSetup(root = new URL("../../../tools/windows-invoicepass/", import.meta.url)) {
  const {version, files} = invoicePassRelease(root), zip = new JSZip(), dir = zip.folder("InvoicePass-Setup"), win = name => readFileSync(new URL(name, root), "utf8").replace(/^\ufeff/, "").replace(/\r?\n/g, "\r\n");
  for (const f of files) dir.file(f.name, Buffer.from(f.content, "base64"));
  for (const name of ["ekkinisi.ps1", "egkatastasi.ps1"]) dir.file(name, "\ufeff" + win(name));
  dir.file("EGKATASTASI.cmd", win("EGKATASTASI.cmd"));
  return {version, name: "InvoicePass-Setup.zip", content: (await zip.generateAsync({type: "nodebuffer", compression: "DEFLATE"})).toString("base64")};
}

// Διάβασμα από το Kiosk Manager: πίνακες όπως τους δείχνει το πρόγραμμα (στήλες και γραμμές), χωρίς καμία αλλαγή εκεί
// mydata: τα παραστατικά myDATA που έχει κατεβάσει το ίδιο το Kiosk Manager, και ποια δεν έχουν περαστεί
export const READ_SETS = ["history", "items", "mydata"];
const table = z.object({cols: z.array(text(80)).min(1).max(60), rows: z.array(z.array(z.string().max(400)).max(60)).max(30_000)}).strict()
  .refine(t => t.rows.every(row => row.length === t.cols.length), "Οι γραμμές δεν ταιριάζουν με τις στήλες.");
const readResult = z.object({ok: z.boolean(), log: z.string().max(MAX_LOG), data: z.object({history: table.optional(), items: table.optional(), mydata: table.optional()}).strict().default({})}).strict();
const readSummary = r => ({readId: r.id, status: r.status, what: r.what.split(","), counts: r.counts ?? null, createdAt: r.createdAt, startedAt: r.startedAt ?? null, finishedAt: r.finishedAt ?? null});
const plain = value => String(value).normalize("NFD").replace(/\p{Mn}/gu, "").toUpperCase();

const summary = b => ({batchId: b.id, status: b.status, invoiceCount: b.invoiceCount, gross: Number(b.grossCents) / 100, doneCount: b.doneCount ?? null,
  createdAt: b.createdAt, startedAt: b.startedAt ?? null, finishedAt: b.finishedAt ?? null});
// Πελάτες μόνο του InvoicePass (εντολή ιδιοκτήτη 29/12/2026): έχουν δική τους λίστα και δεν ανοίγουν κατάστημα στο MyWorkStation.
// Τους ανοίγει και τους κλείνει μόνο ο Super Admin. Κλειστός πελάτης δεν παίρνει ούτε ξεκινά τίποτα, αλλά στέλνει το αποτέλεσμα όσων έτρεχαν.
const CLIENT = /^ipc_[a-f0-9]{32}$/, CLIENT_COMPANY = "invoicepass-clients";
const clientView = c => ({storeId: c.id, startDate: c.day ?? null, name: c.name, taxId: c.taxId, active: c.active, createdAt: c.createdAt, devices: c.devices ?? 0, lastSeenAt: c.lastSeenAt ?? null, invoicesDone: c.invoicesDone ?? 0});
const issue = error => error.issues?.[0]?.message || "Μη έγκυρα στοιχεία.";

export function createInvoicePassRouter({db = prisma, authenticate = auth, stores = invoicePassStores, release = invoicePassRelease, readPhoto = createPhotoReader(), publicOrigin = process.env.INVOICEPASS_PUBLIC_ORIGIN || "https://myworkstation-app.onrender.com"} = {}) {
  const router = Router();
  let ready;
  const ensure = () => (ready ||= ensureInvoicePassSchema(db).catch(error => {ready = undefined; throw error;}));
  let cached;
  const current = () => (cached ||= release());
  const run = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);
  router.use((_req, res, next) => {res.set("Cache-Control", "private, no-store"); next();});

  // --- Πελάτες μόνο του InvoicePass: μόνο Super Admin ---
  const clients = Router();
  clients.use(authenticate, run(async (req, res, next) => {
    if (req.user?.staffAccess || req.user?.tokenType === "STORE_OPERATOR" || !isPlatformSuperAdmin(req.user)) return res.status(403).json({error: "Τους πελάτες του InvoicePass τους διαχειρίζεται μόνο ο Super Admin."});
    await ensure(); next();
  }));
  clients.get("/", run(async (_req, res) => {
    const rows = await db.$queryRaw`SELECT k.*,(SELECT t."startDate" FROM "InvoicePassStart" t WHERE t."storeId"=k."id") AS "day",(SELECT COUNT(*)::integer FROM "InvoicePassDevice" d WHERE d."storeId"=k."id" AND d."deviceHash" IS NOT NULL AND d."revokedAt" IS NULL) AS "devices",
      (SELECT MAX(d."lastSeenAt") FROM "InvoicePassDevice" d WHERE d."storeId"=k."id") AS "lastSeenAt",
      (SELECT COALESCE(SUM(b."doneCount"),0)::integer FROM "InvoicePassBatch" b WHERE b."storeId"=k."id") AS "invoicesDone" FROM "InvoicePassClient" k ORDER BY k."createdAt" LIMIT 1000`;
    // Καταστήματα του MyWorkStation που έχουν ή είχαν υπολογιστή InvoicePass, μαζί με όσα είναι ανοιχτά από τη ρύθμιση
    const used = (await db.$queryRaw`SELECT DISTINCT "storeId" FROM "InvoicePassDevice" WHERE "storeId" NOT LIKE 'ipc\\_%' AND "revokedAt" IS NULL`).map(d => d.storeId);
    res.json({clients: rows.map(clientView), stores: [...new Set([...stores(), ...used])]});
  }));
  clients.get("/setup", run(async (_req, res) => res.json(await invoicePassSetup())));
  clients.post("/", run(async (req, res) => {
    const input = z.object({name: text(120), taxId: z.string().regex(/^\d{9}$/)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Δώσε όνομα καταστήματος και ΑΦΜ με 9 ψηφία."});
    const {name, taxId} = input.data;
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext('invoicepass:clients'))`;
      const same = await tx.$queryRaw`SELECT "name" FROM "InvoicePassClient" WHERE "taxId"=${taxId}`;
      if (same.some(c => plain(c.name) === plain(name))) return null;
      const [r] = await tx.$queryRaw`INSERT INTO "InvoicePassClient" ("id","name","taxId","createdBy") VALUES (${"ipc_" + randomBytes(16).toString("hex")},${name},${taxId},${req.user.id ?? req.user.userId ?? null}) RETURNING *`;
      return r;
    });
    return row ? res.status(201).json(clientView(row)) : res.status(409).json({error: "Υπάρχει ήδη πελάτης με αυτό το όνομα και ΑΦΜ."});
  }));
  // Από ποια ημερομηνία τιμολογίου και μετά δουλεύει το κατάστημα (π.χ. την επόμενη της απογραφής). Ό,τι είναι παλιότερο φεύγει από τη λίστα.
  clients.post("/:clientId/start-date", run(async (req, res) => {
    const input = z.object({startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => {const t = new Date(v + "T00:00:00Z"); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;}).nullable()}).strict().safeParse(req.body); if (!input.success) return res.status(400).json({error: "Δώσε σωστή ημερομηνία."});
    const {startDate} = input.data; if (!await findClient(req.params.clientId)) return res.status(404).json({error: "Δεν βρέθηκε ο πελάτης του InvoicePass."});
    if (startDate) await db.$executeRaw`INSERT INTO "InvoicePassStart" ("storeId","startDate") VALUES (${req.params.clientId},${startDate}) ON CONFLICT ("storeId") DO UPDATE SET "startDate"=EXCLUDED."startDate","changedAt"=NOW()`;
    else await db.$executeRaw`DELETE FROM "InvoicePassStart" WHERE "storeId"=${req.params.clientId}`;
    await dropOld(req.params.clientId, startDate); return res.json({ok: true, startDate});
  }));
  clients.post("/:clientId/:to", run(async (req, res) => {
    const active = req.params.to === "open"; if (!active && req.params.to !== "close") return res.status(404).json({error: "Άγνωστη ενέργεια."});
    const n = await db.$executeRaw`UPDATE "InvoicePassClient" SET "active"=${active},"changedAt"=NOW() WHERE "id"=${req.params.clientId} AND "active"<>${active}`;
    return n ? res.json({ok: true, active}) : res.status(409).json({error: active ? "Ο πελάτης είναι ήδη ανοιχτός ή δεν υπάρχει." : "Ο πελάτης είναι ήδη κλειστός ή δεν υπάρχει."});
  }));
  // Τιμολόγια πριν από την αρχή του καταστήματος: του myDATA σβήνονται, των αυτόματων φωτογραφιών αφαιρούνται. Όσα έστειλε ο χρήστης με το χέρι μένουν.
  async function dropOld(storeId, startDate) {
    if (!startDate) return;
    await db.$executeRaw`DELETE FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"='MYDATA' AND "status"='READ' AND "result"->'photo'->>'date'<${startDate}`;
    await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='DISMISSED',"images"=NULL WHERE "storeId"=${storeId} AND "source"='VIBER' AND "status"='READ' AND "result"->'photo'->>'date'<${startDate}`;
  }
  const startOf = async storeId => (await db.$queryRaw`SELECT "startDate" FROM "InvoicePassStart" WHERE "storeId"=${storeId}`)[0]?.startDate ?? null;
  router.use("/clients", clients);
  const findClient = async id => CLIENT.test(id) ? (await db.$queryRaw`SELECT * FROM "InvoicePassClient" WHERE "id"=${id}`)[0] ?? null : null;

  // --- Διαχείριση: μόνο Super Admin ή ο Ιδιοκτήτης της εταιρείας ---
  const manage = Router({mergeParams: true});
  manage.use(authenticate, run(async (req, res, next) => {
    const user = req.user, admin = isPlatformSuperAdmin(user);
    if (user?.staffAccess || user?.tokenType === "STORE_OPERATOR" || !(admin || user?.role === "OWNER")) return res.status(403).json({error: "Το InvoicePass το διαχειρίζεται μόνο ο Ιδιοκτήτης."});
    if (admin && CLIENT.test(req.params.storeId)) {
      await ensure(); const c = await findClient(req.params.storeId); if (!c) return res.status(404).json({error: "Δεν βρέθηκε ο πελάτης του InvoicePass."});
      req.ipStore = {id: c.id, companyId: CLIENT_COMPANY, name: c.name}; return next();
    }
    const store = await db.store.findFirst({where: {id: req.params.storeId, active: true, company: {active: true}}, select: {id: true, companyId: true, name: true}});
    if (!store || (!admin && user.companyId !== store.companyId)) return res.status(404).json({error: "Το InvoicePass δεν είναι ανοιχτό σε αυτό το κατάστημα."});
    await ensure();
    if (!admin && !stores().has(store.id) && !(await db.$queryRaw`SELECT 1::integer AS "ok" FROM "InvoicePassDevice" WHERE "storeId"=${store.id} AND "deviceHash" IS NOT NULL AND "revokedAt" IS NULL LIMIT 1`).length)
      return res.status(404).json({error: "Το InvoicePass δεν είναι ανοιχτό σε αυτό το κατάστημα."});
    req.ipStore = store;
    next();
  }));
  manage.get("/overview", run(async (req, res) => {
    const {id} = req.ipStore;
    const devices = await db.$queryRaw`SELECT "id" AS "deviceId","name","version","lastSeenAt",("deviceHash" IS NOT NULL) AS "paired" FROM "InvoicePassDevice"
      WHERE "storeId"=${id} AND "revokedAt" IS NULL AND ("deviceHash" IS NOT NULL OR "pairingExpiresAt">NOW()) ORDER BY "createdAt"`;
    const batches = await db.$queryRaw`SELECT "id","status","invoiceCount","grossCents","doneCount","createdAt","startedAt","finishedAt" FROM "InvoicePassBatch"
      WHERE "storeId"=${id} ORDER BY "createdAt" DESC LIMIT 20`;
    const reads = await db.$queryRaw`SELECT "id","status","what","counts","createdAt","startedAt","finishedAt" FROM "InvoicePassRead" WHERE "storeId"=${id} ORDER BY "createdAt" DESC LIMIT 5`;
    res.json({store: req.ipStore.name, devices, batches: batches.map(summary), reads: reads.map(readSummary)});
  }));
  manage.get("/batches/:batchId", run(async (req, res) => {
    const [b] = await db.$queryRaw`SELECT * FROM "InvoicePassBatch" WHERE "id"=${req.params.batchId} AND "storeId"=${req.ipStore.id}`;
    if (!b) return res.status(404).json({error: "Δεν βρέθηκε η παρτίδα."});
    res.json({...summary(b), invoices: b.payload.Invoices.map(i => ({supplier: i.Label, number: i.Number, date: i.Date, gross: i.Gross, lines: i.Lines.length})), log: b.log ?? null});
  }));
  manage.post("/devices", run(async (req, res) => {
    const input = z.object({name: text(64)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Δώσε όνομα υπολογιστή (έως 64 χαρακτήρες)."});
    const {id, companyId} = req.ipStore, code = newCode();
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass:" + id}))`;
      const [{count}] = await tx.$queryRaw`SELECT COUNT(*)::integer AS count FROM "InvoicePassDevice"
        WHERE "storeId"=${id} AND "revokedAt" IS NULL AND ("deviceHash" IS NOT NULL OR "pairingExpiresAt">NOW())`;
      if (count >= MAX_DEVICES) return null;
      const [r] = await tx.$queryRaw`INSERT INTO "InvoicePassDevice" ("id","companyId","storeId","name","pairingHash","pairingExpiresAt")
        VALUES (${randomUUID()},${companyId},${id},${input.data.name},${hash(code)},NOW()+INTERVAL '30 minutes') RETURNING "id","name","pairingExpiresAt"`;
      return r;
    });
    if (!row) return res.status(409).json({error: `Το κατάστημα έχει ήδη ${MAX_DEVICES} υπολογιστές InvoicePass. Αποσύνδεσε πρώτα έναν.`});
    res.status(201).json({deviceId: row.id, name: row.name, pairingCode: code.match(/.{4}/g).join("-"), expiresAt: row.pairingExpiresAt});
  }));
  manage.post("/devices/:deviceId/revoke", run(async (req, res) => {
    const n = await db.$executeRaw`UPDATE "InvoicePassDevice" SET "revokedAt"=NOW(),"pairingHash"=NULL,"deviceHash"=NULL
      WHERE "id"=${req.params.deviceId} AND "storeId"=${req.ipStore.id} AND "revokedAt" IS NULL`;
    return n ? res.json({ok: true}) : res.status(404).json({error: "Δεν βρέθηκε ο υπολογιστής."});
  }));
  const taken = async (tx, storeId, keys, states) => (await tx.$queryRaw`SELECT "payload" FROM "InvoicePassBatch" WHERE "storeId"=${storeId} AND "status"=ANY(${states}::text[])`)
    .flatMap(b => b.payload.Invoices).filter(i => keys.has(`${i.Afm}:${i.Number}`));
  const waiting = i => ({error: `${i.Label} ${i.Number} (${i.Date}): περιμένει ήδη σε άλλη παρτίδα.`});
  async function createBatch(req, res, body, store = req.ipStore, by = req.user?.id ?? req.user?.userId ?? null) {
    const input = batchInput.safeParse(body);
    if (!input.success) return res.status(400).json({error: issue(input.error)});
    const {id, companyId} = store, {invoices, fix} = input.data, keys = new Set(invoices.map(i => `${i.Afm}:${i.Number}`));
    const gross = invoices.reduce((sum, i) => sum + cents(i.Gross), 0);
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass:" + id}))`;
      const [twice] = await taken(tx, id, keys, ["READY", "RUNNING"]);
      if (twice) return {twice};
      // Όσα διαλέγει ο χρήστης ένα ένα στο InvoicePass μαζεύονται στην ίδια παρτίδα που περιμένει, για να περνούν όλα με ένα «Ναι»
      if (String(by).startsWith("device:") && !fix?.length) {
        const [open] = await tx.$queryRaw`UPDATE "InvoicePassBatch" SET "payload"=jsonb_set("payload",'{Invoices}',("payload"->'Invoices')||${JSON.stringify(invoices)}::jsonb),"invoiceCount"="invoiceCount"+${invoices.length}::integer,"grossCents"="grossCents"+${BigInt(gross)}::bigint
          WHERE "id"=(SELECT "id" FROM "InvoicePassBatch" WHERE "storeId"=${id} AND "status"='READY' AND "createdBy"=${by} AND "invoiceCount"+${invoices.length}::integer<=40 AND jsonb_array_length(COALESCE("payload"->'Fix','[]'::jsonb))=0 ORDER BY "createdAt" LIMIT 1) AND "status"='READY' RETURNING *`;
        if (open) return {row: open};
      }
      const [row] = await tx.$queryRaw`INSERT INTO "InvoicePassBatch" ("id","companyId","storeId","payload","invoiceCount","grossCents","createdBy")
        VALUES (${randomUUID()},${companyId},${id},${JSON.stringify({Fix: fix, Invoices: invoices})}::jsonb,${invoices.length},${BigInt(gross)},${by}) RETURNING *`;
      return {row};
    });
    return result.twice ? res.status(409).json(waiting(result.twice)) : res.status(201).json(summary(result.row));
  }
  manage.post("/batches", run((req, res) => createBatch(req, res, req.body)));
  // Τιμολόγια αγοράς του MyWorkStation: ποια είναι έτοιμα για το Kiosk Manager και τι λείπει στα υπόλοιπα
  const DAY = /^\d{4}-\d{2}-\d{2}$/;
  manage.get("/orders", run(async (req, res) => {
    const {from, to} = req.query; if (!DAY.test(from ?? "") || !DAY.test(to ?? "")) return res.status(400).json({error: "Δώσε ημερομηνίες από και έως (YYYY-MM-DD)."});
    const all = await readInvoicePassOrders(db, {companyId: req.ipStore.companyId, storeId: req.ipStore.id, from, to});
    const sent = new Set((await taken(db, req.ipStore.id, new Set(all.filter(o => o.invoice).map(o => `${o.invoice.Afm}:${o.invoice.Number}`)), ["READY", "RUNNING", "DONE"])).map(i => `${i.Afm}:${i.Number}`));
    const head = ({invoice, why, ...o}) => o, isSent = o => o.invoice && sent.has(`${o.invoice.Afm}:${o.invoice.Number}`);
    res.json({ready: all.filter(o => o.invoice && !isSent(o)).map(head), sent: all.filter(isSent).map(head), missing: all.filter(o => !o.invoice).map(({invoice, ...o}) => o)});
  }));
  manage.post("/batches/from-orders", run(async (req, res) => {
    const input = z.object({orderIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,180}$/)).min(1).max(40)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Διάλεξε από 1 έως 40 τιμολόγια."});
    const ids = [...new Set(input.data.orderIds)], all = await readInvoicePassOrders(db, {companyId: req.ipStore.companyId, storeId: req.ipStore.id, orderIds: ids});
    if (all.length !== ids.length) return res.status(404).json({error: "Κάποιο τιμολόγιο δεν βρέθηκε σε αυτό το κατάστημα."});
    const bad = all.find(o => !o.invoice); if (bad) return res.status(409).json({error: `${bad.supplier ?? "Χωρίς προμηθευτή"} ${bad.number} (${bad.date}): ${bad.why[0]}`});
    return createBatch(req, res, {invoices: all.map(o => o.invoice)});
  }));
  // Ξανά η ίδια παρτίδα: ό,τι πέρασε την πρώτη φορά το πρόγραμμα το βρίσκει και δεν το ξαναπερνά
  manage.post("/batches/:batchId/retry", run(async (req, res) => {
    const {id} = req.ipStore;
    const result = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass:" + id}))`;
      const [b] = await tx.$queryRaw`SELECT "payload" FROM "InvoicePassBatch" WHERE "id"=${req.params.batchId} AND "storeId"=${id} AND "status"='PARTIAL'`;
      if (!b) return {};
      const [twice] = await taken(tx, id, new Set(b.payload.Invoices.map(i => `${i.Afm}:${i.Number}`)), ["READY", "RUNNING"]);
      if (twice) return {twice};
      const [row] = await tx.$queryRaw`UPDATE "InvoicePassBatch" SET "status"='READY',"deviceId"=NULL,"startedAt"=NULL,"finishedAt"=NULL,"doneCount"=NULL WHERE "id"=${req.params.batchId} RETURNING *`;
      return {row};
    });
    return result.row ? res.json(summary(result.row)) : res.status(409).json(result.twice ? waiting(result.twice) : {error: "Ξαναστέλνεται μόνο παρτίδα που έμεινε στη μέση."});
  }));
  manage.post("/batches/:batchId/cancel", run(async (req, res) => {
    const n = await db.$executeRaw`UPDATE "InvoicePassBatch" SET "status"='CANCELLED',"finishedAt"=NOW() WHERE "id"=${req.params.batchId} AND "storeId"=${req.ipStore.id} AND "status"='READY'`;
    return n ? res.json({ok: true}) : res.status(409).json({error: "Ακυρώνεται μόνο παρτίδα που δεν έχει ξεκινήσει."});
  }));
  manage.post("/reads", run(async (req, res) => {
    const input = z.object({what: z.array(z.enum(READ_SETS)).min(1).max(READ_SETS.length)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Διάλεξε τι να διαβάσει: αγορές (history), είδη (items) ή τιμολόγια myDATA (mydata)."});
    const {id, companyId} = req.ipStore, what = READ_SETS.filter(k => input.data.what.includes(k)).join(",");
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass:" + id}))`;
      const [open] = await tx.$queryRaw`SELECT "id" FROM "InvoicePassRead" WHERE "storeId"=${id} AND "status" IN ('READY','RUNNING') LIMIT 1`;
      if (open) return null;
      const [r] = await tx.$queryRaw`INSERT INTO "InvoicePassRead" ("id","companyId","storeId","what","createdBy") VALUES (${randomUUID()},${companyId},${id},${what},${req.user.id ?? req.user.userId ?? null}) RETURNING *`;
      return r;
    });
    return row ? res.status(201).json(readSummary(row)) : res.status(409).json({error: "Υπάρχει ήδη διάβασμα που περιμένει ή τρέχει."});
  }));
  manage.post("/reads/:readId/cancel", run(async (req, res) => {
    const n = await db.$executeRaw`UPDATE "InvoicePassRead" SET "status"='CANCELLED',"finishedAt"=NOW() WHERE "id"=${req.params.readId} AND "storeId"=${req.ipStore.id} AND "status" IN ('READY','RUNNING')`;
    return n ? res.json({ok: true}) : res.status(409).json({error: "Το διάβασμα έχει ήδη τελειώσει."});
  }));
  manage.get("/reads/:readId", run(async (req, res) => {
    const [r] = await db.$queryRaw`SELECT * FROM "InvoicePassRead" WHERE "id"=${req.params.readId} AND "storeId"=${req.ipStore.id}`;
    if (!r) return res.status(404).json({error: "Δεν βρέθηκε το διάβασμα."});
    const set = req.query.set;
    if (set === undefined) return res.json({...readSummary(r), columns: Object.fromEntries(Object.entries(r.data ?? {}).map(([k, t]) => [k, t.cols])), log: r.log ?? null});
    const t = [...READ_SETS, "prices"].includes(set) ? r.data?.[set] : null;
    if (!t) return res.status(404).json({error: "Αυτά τα στοιχεία δεν έχουν διαβαστεί."});
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0), limit = Math.min(1000, Math.max(1, Number.parseInt(req.query.limit, 10) || 200));
    const words = plain(req.query.q ?? "").split(/\s+/).filter(Boolean), wanted = String(req.query.cols ?? "").split("|").filter(c => t.cols.includes(c));
    const pick = (wanted.length ? wanted : t.cols).map(c => t.cols.indexOf(c));
    const rows = words.length ? t.rows.filter(row => {const x = plain(row.join(" ")); return words.every(w => x.includes(w));}) : t.rows;
    res.json({readId: r.id, set, readAt: r.finishedAt, total: rows.length, offset, cols: pick.map(i => t.cols[i]), rows: rows.slice(offset, offset + limit).map(row => pick.map(i => row[i]))});
  }));
  router.use("/stores/:storeId", manage);

  // --- Ο υπολογιστής του καταστήματος: μόνο με το δικό του κλειδί ---
  router.post("/device/pair", run(async (req, res) => {
    const code = String(req.body?.code ?? "").toUpperCase().replace(/[\s-]/g, "");
    if (!/^[A-Z0-9]{12}$/.test(code)) return res.status(400).json({error: "Ο κωδικός σύνδεσης έχει 12 γράμματα και αριθμούς."});
    await ensure();
    const token = newToken();
    const [d] = await db.$queryRaw`UPDATE "InvoicePassDevice" SET "deviceHash"=${hash(token)},"pairingHash"=NULL,"lastSeenAt"=NOW()
      WHERE "pairingHash"=${hash(code)} AND "pairingExpiresAt">NOW() AND "revokedAt" IS NULL RETURNING "storeId","name"`;
    if (!d) return res.status(410).json({error: "Ο κωδικός σύνδεσης έληξε ή έχει ήδη χρησιμοποιηθεί."});
    const store = await findClient(d.storeId) ?? await db.store.findUnique({where: {id: d.storeId}, select: {name: true}});
    res.json({deviceToken: token, name: d.name, store: store?.name ?? null});
  }));
  const device = run(async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
    if (!token) return res.status(401).json({error: "Ο υπολογιστής δεν είναι συνδεδεμένος."});
    await ensure();
    const [d] = await db.$queryRaw`SELECT d."id",d."storeId",d."companyId",COALESCE(k."taxId",c."taxId") AS "taxId",d."name",COALESCE(k."name",s."name") AS "store",(k."active"=FALSE) AS "closed" FROM "InvoicePassDevice" d
      LEFT JOIN "InvoicePassClient" k ON k."id"=d."storeId"
      LEFT JOIN "Store" s ON s."id"=d."storeId" AND s."companyId"=d."companyId" LEFT JOIN "Company" c ON c."id"=s."companyId"
      WHERE d."deviceHash"=${hash(token)} AND d."revokedAt" IS NULL AND (k."id" IS NOT NULL OR (s."active"=TRUE AND c."active"=TRUE))`;
    if (!d) return res.status(401).json({error: "Η σύνδεση αυτού του υπολογιστή δεν ισχύει."});
    if (d.closed && !req.path.endsWith("/result") && !["/device/prices", "/device/created"].includes(req.path)) return res.status(403).json({error: "Η συνδρομή του InvoicePass για αυτό το κατάστημα δεν είναι ενεργή."});
    req.ipDevice = d;
    next();
  });
  // Επιστρέφει την επόμενη παρτίδα χωρίς να τη δεσμεύει. Αν διακόπηκε στη μέση, ο ίδιος υπολογιστής την ξαναβρίσκει.
  router.post("/device/next", device, run(async (req, res) => {
    const d = req.ipDevice, version = String(req.body?.version ?? "").slice(0, 40) || null;
    await db.$executeRaw`UPDATE "InvoicePassDevice" SET "lastSeenAt"=NOW(),"version"=${version} WHERE "id"=${d.id}`;
    const [b] = await db.$queryRaw`SELECT * FROM "InvoicePassBatch" WHERE "storeId"=${d.storeId} AND ("status"='READY' OR ("status"='RUNNING' AND "deviceId"=${d.id}))
      ORDER BY ("status"='RUNNING') DESC,("createdBy"=${"device:" + d.id}) DESC,"createdAt" LIMIT 1`; // Πρώτα αυτό που μόλις πάτησε ο χρήστης στο παράθυρο, μετά όσα περιμένουν από αλλού
    const [read] = await db.$queryRaw`SELECT "id" AS "readId","status","what" FROM "InvoicePassRead" WHERE "storeId"=${d.storeId} AND ("status"='READY' OR ("status"='RUNNING' AND "deviceId"=${d.id})) ORDER BY "createdAt" LIMIT 1`;
    let latest = null;
    try {latest = current().version;} catch (error) {console.error("InvoicePass release:", error.message);}
    res.json({store: d.store, name: d.name, taxId: d.taxId ?? null, central: central(d.storeId), latest, read: read ?? null, batch: b ? {...summary(b), ...b.payload} : null});
  }));
  router.post("/device/update", device, run(async (_req, res) => {res.json(current());}));
  router.post("/device/batches/:batchId/start", device, run(async (req, res) => {
    const d = req.ipDevice;
    const n = await db.$executeRaw`UPDATE "InvoicePassBatch" SET "status"='RUNNING',"deviceId"=${d.id},"startedAt"=COALESCE("startedAt",NOW())
      WHERE "id"=${req.params.batchId} AND "storeId"=${d.storeId} AND ("status"='READY' OR ("status"='RUNNING' AND "deviceId"=${d.id}))
        AND NOT EXISTS (SELECT 1 FROM "InvoicePassBatch" o WHERE o."storeId"=${d.storeId} AND o."status"='RUNNING' AND o."deviceId"<>${d.id})`;
    return n ? res.json({ok: true}) : res.status(409).json({error: "Η παρτίδα έχει ήδη τρέξει ή τρέχει τώρα σε άλλον υπολογιστή."});
  }));
  router.post("/device/batches/:batchId/result", device, run(async (req, res) => {
    const input = z.object({done: z.number().int().min(0).max(40), log: z.string().max(MAX_LOG)}).strict().safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Μη έγκυρο αποτέλεσμα."});
    const d = req.ipDevice, {done, log} = input.data;
    // Το ίδιο αποτέλεσμα μπορεί να σταλεί ξανά αν χάθηκε η απάντηση. Κρατά το τελευταίο του ίδιου υπολογιστή.
    const n = await db.$executeRaw`UPDATE "InvoicePassBatch" SET "status"=CASE WHEN ${done}::integer>="invoiceCount" THEN 'DONE' ELSE 'PARTIAL' END,
      "doneCount"=LEAST(${done}::integer,"invoiceCount"),"log"=${log.replaceAll("\u0000", "")},"finishedAt"=NOW()
      WHERE "id"=${req.params.batchId} AND "storeId"=${d.storeId} AND "deviceId"=${d.id} AND "status" IN ('RUNNING','DONE','PARTIAL')`;
    return n ? res.json({ok: true}) : res.status(409).json({error: "Η παρτίδα δεν τρέχει σε αυτόν τον υπολογιστή."});
  }));
  // «Από myDATA»: το ίδιο το κατάστημα ζητά να διαβαστούν όσα τιμολόγια λείπουν. Αν περιμένει ήδη διάβασμα, γυρίζει αυτό.
  router.post("/device/reads", device, run(async (req, res) => {
    const d = req.ipDevice;
    // Το ίδιο κατάστημα μπορεί να είναι σε δύο υπολογιστές: στον αυτόματο έλεγχο διαβάζει μόνο ο ένας. Η ερώτηση δεν ξεκινά τίποτα.
    if (central(d.storeId)) return req.body?.peek === true ? res.json({fresh: true}) : res.status(409).json({error: "Τα τιμολόγια του myDATA έρχονται εδώ μόνα τους από το MyWorkStation. Δεν χρειάζεται διάβασμα."});
    if (req.body?.peek === true) {
      const [r] = await db.$queryRaw`SELECT 1::integer AS "x" FROM "InvoicePassRead" WHERE "storeId"=${d.storeId} AND (("status"='RUNNING' AND "startedAt">NOW()-INTERVAL '1 hour') OR ("status"='DONE' AND 'mydata'=ANY(string_to_array("what",',')) AND "finishedAt">NOW()-INTERVAL '210 minutes')) LIMIT 1`;
      return res.json({fresh: Boolean(r)});
    }
    const read = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass:" + d.storeId}))`;
      const [open] = await tx.$queryRaw`SELECT "id" AS "readId","status","what","deviceId" FROM "InvoicePassRead" WHERE "storeId"=${d.storeId} AND "status" IN ('READY','RUNNING') ORDER BY "createdAt" LIMIT 1`;
      if (open) return open.status === "RUNNING" && open.deviceId !== d.id ? null : open;
      const have = await tx.$queryRaw`SELECT 1::integer FROM "InvoicePassRead" WHERE "storeId"=${d.storeId} AND "data"->'items' IS NOT NULL LIMIT 1`;
      const [r] = await tx.$queryRaw`INSERT INTO "InvoicePassRead" ("id","companyId","storeId","what","createdBy") VALUES (${randomUUID()},${d.companyId},${d.storeId},${have.length ? "mydata" : READ_SETS.join(",")},${"device:" + d.id}) RETURNING "id" AS "readId","status","what"`;
      return r;
    });
    return read ? res.json({read: {readId: read.readId, status: read.status, what: read.what}}) : res.status(409).json({error: "Άλλος υπολογιστής διαβάζει τώρα αυτό το κατάστημα."});
  }));
  router.post("/device/reads/:readId/start", device, run(async (req, res) => {
    const d = req.ipDevice;
    const n = await db.$executeRaw`UPDATE "InvoicePassRead" SET "status"='RUNNING',"deviceId"=${d.id},"startedAt"=COALESCE("startedAt",NOW())
      WHERE "id"=${req.params.readId} AND "storeId"=${d.storeId} AND ("status"='READY' OR ("status"='RUNNING' AND "deviceId"=${d.id}))`;
    if (!n) return res.status(409).json({error: "Το διάβασμα έχει ήδη γίνει ή ακυρώθηκε."});
    // Πού έχουμε μείνει: από ποια μέρα και μετά, και ποια τιμολόγια έχουν ήδη διαβαστεί με τα είδη τους
    const have = await db.$queryRaw`SELECT "result"->>'mark' AS "mark" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "source"='MYDATA' AND "result"->>'mark' IS NOT NULL AND (jsonb_array_length("result"->'photo'->'lines')>0 AND "result"->'why'='[]'::jsonb AND jsonb_exists("result"->'photo'->'lines'->0,'known') OR "result"->>'blank'='true' OR "status"='DISMISSED') LIMIT 2000`;
    return res.json({ok: true, from: await startOf(d.storeId), have: have.map(x => x.mark)});
  }));
  router.post("/device/reads/:readId/result", device, run(async (req, res) => {
    const input = readResult.safeParse(req.body);
    if (!input.success) return res.status(400).json({error: issue(input.error)});
    const d = req.ipDevice, {ok, log, data} = input.data, counts = Object.fromEntries(Object.entries(data).map(([k, t]) => [k, t.rows.length]));
    const json = value => JSON.stringify(value).replaceAll("\\u0000", "");
    const n = await db.$executeRaw`UPDATE "InvoicePassRead" SET "status"=${ok ? "DONE" : "FAILED"},"counts"=${json(counts)}::jsonb,"data"=${json(data)}::jsonb,"log"=${log.replaceAll("\u0000", "")},"finishedAt"=NOW()
      WHERE "id"=${req.params.readId} AND "storeId"=${d.storeId} AND "deviceId"=${d.id} AND "status" IN ('RUNNING','DONE','FAILED')`;
    if (!n) return res.status(409).json({error: "Το διάβασμα δεν τρέχει σε αυτόν τον υπολογιστή."});
    // Τα στοιχεία είναι μεγάλα: κρατά τα δύο τελευταία διαβάσματα, και πάντα το πιο πρόσφατο με είδη και με αγορές, γιατί από αυτά βρίσκονται οι κάρτες
    await db.$executeRaw`UPDATE "InvoicePassRead" SET "data"=NULL WHERE "storeId"=${d.storeId} AND "what"<>'prices' AND "data" IS NOT NULL AND "id" NOT IN
      (SELECT "id" FROM "InvoicePassRead" WHERE "storeId"=${d.storeId} AND "what"<>'prices' AND "data" IS NOT NULL ORDER BY "finishedAt" DESC LIMIT 2)
      AND "id" NOT IN (SELECT DISTINCT ON (k."set") r."id" FROM "InvoicePassRead" r CROSS JOIN (VALUES ('items'),('history')) k("set") WHERE r."storeId"=${d.storeId} AND r."data"->k."set" IS NOT NULL ORDER BY k."set",r."finishedAt" DESC)`;
    if (ok && data.mydata) {await keepMyData(d, data.mydata); await dropKnown(d.storeId, d.taxId);}
    res.json({ok: true, counts});
  }));
  // Λιανικές που άλλαξε ο χρήστης από το παράθυρο του InvoicePass. Μόνο ενημέρωση, δεν αλλάζει τιμές στο MyWorkStation.
  router.post("/device/prices", device, run(async (req, res) => {
    const price = money.refine(v => v > 0), input = z.object({rows: z.array(z.object({name: text(200), from: price, to: price}).strict()).max(500), asked: z.number().int().min(1).max(500).optional(), log: z.string().max(MAX_LOG).default("")}).strict()
      .refine(v => v.rows.length || v.asked).safeParse(req.body);
    if (!input.success) return res.status(400).json({error: "Μη έγκυρες τιμές."});
    const d = req.ipDevice, table = {cols: ["Είδος", "Λιανική πριν", "Λιανική τώρα"], rows: input.data.rows.map(r => [r.name, r.from.toFixed(2), r.to.toFixed(2)])};
    await db.$executeRaw`INSERT INTO "InvoicePassRead" ("id","companyId","storeId","status","what","deviceId","startedAt","finishedAt","counts","data","log")
      SELECT ${randomUUID()},"companyId","storeId",${table.rows.length >= (input.data.asked ?? 0) ? "DONE" : "FAILED"},'prices',"id",NOW(),NOW(),${JSON.stringify({prices: table.rows.length, ...(input.data.asked ? {asked: input.data.asked} : {})})}::jsonb,
        ${JSON.stringify({prices: table})}::jsonb,${input.data.log.replaceAll("\u0000", "")} FROM "InvoicePassDevice" WHERE "id"=${d.id}`;
    res.json({ok: true});
  }));

  // --- Φωτογραφίες τιμολογίων: από τον υπολογιστή ή από κινητό με το QR του καταστήματος ---
  const PER_DAY = 100, KEEP = "60 days";
  const photosInput = z.object({images: z.array(z.string().min(100).max(9_000_000).regex(/^[A-Za-z0-9+/]+=*$/)).min(1).max(6)}).strict();
  async function addPhoto(res, {storeId, companyId, taxId}, source, body) {
    const input = photosInput.safeParse(body); if (!input.success) return res.status(400).json({error: "Στείλε από 1 έως 6 φωτογραφίες του ίδιου τιμολογίου."});
    const originals = input.data.images.map(i => Buffer.from(i, "base64")), key = hash(Buffer.concat(originals));
    let images; try {images = await Promise.all(originals.map(preparePhoto));} catch {return res.status(400).json({error: "Κάποιο αρχείο δεν είναι φωτογραφία."});}
    const row = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT 1::integer FROM pg_advisory_xact_lock(hashtext(${"invoicepass-photo:" + storeId}))`;
      const [old] = await tx.$queryRaw`SELECT "id","status" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "hash"=${key}`;
      if (old && old.status !== "FAILED") return {id: old.id, again: true};
      const [{n}] = await tx.$queryRaw`SELECT COUNT(*)::integer AS n FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"<>'MYDATA' AND "createdAt">NOW()-INTERVAL '1 day'`;
      if (n >= PER_DAY) return {full: true};
      const data = JSON.stringify(images.map(b => b.toString("base64")));
      if (old) {await tx.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='NEW',"error"=NULL,"images"=${data}::jsonb,"createdAt"=NOW() WHERE "id"=${old.id}`; return {id: old.id};}
      const id = randomUUID();
      await tx.$executeRaw`INSERT INTO "InvoicePassPhoto" ("id","companyId","storeId","source","hash","images") VALUES (${id},${companyId},${storeId},${source},${key},${data}::jsonb)`;
      await tx.$executeRawUnsafe(`UPDATE "InvoicePassPhoto" SET "images"=NULL WHERE "images" IS NOT NULL AND "createdAt"<NOW()-INTERVAL '${KEEP}'`);
      return {id};
    });
    if (row.full) return res.status(429).json({error: `Έφτασαν ήδη ${PER_DAY} φωτογραφίες σήμερα. Συνέχισε αύριο.`});
    if (!row.again) readOne(row.id, storeId, taxId).catch(error => console.error("InvoicePass photo:", error.message));
    return res.status(row.again ? 200 : 202).json({photoId: row.id, again: Boolean(row.again)});
  }
  // Ό,τι λείπει από το Kiosk Manager μπαίνει στη λίστα μαζί με τις φωτογραφίες. Ό,τι στο μεταξύ περάστηκε φεύγει. Όσα αφαίρεσε ο χρήστης δεν ξαναμπαίνουν.
  async function keepMyData({storeId, companyId, taxId}, table) {
    const start = await startOf(storeId);
    for (const v of myDataInvoices(table, taxId)) {
      if (start && v.photo.date && v.photo.date < start) continue;
      const key = hash("mydata:" + v.key);
      // Περασμένο, με τα είδη του: δεν φαίνεται στη λίστα, μένει για να μάθει ποια κάρτα πήρε κάθε κωδικός προμηθευτή. Αν σβηστεί από το Kiosk Manager, ξαναφαίνεται ότι λείπει.
      if (v.state === "ΛΕΙΠΕΙ") await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='READ',"result"="result"-'past' WHERE "storeId"=${storeId} AND "hash"=${key} AND "source"='MYDATA' AND "status"='DISMISSED' AND "result"->>'past'='true'`;
      else {
        if (v.photo.lines.length || v.blank) await db.$executeRaw`INSERT INTO "InvoicePassPhoto" ("id","companyId","storeId","source","hash","status","result","readAt") VALUES (${randomUUID()},${companyId},${storeId},'MYDATA',${key},'DISMISSED',${JSON.stringify({photo: v.photo, why: v.why, mark: v.mark, blank: v.blank, past: true}).replaceAll("\\u0000", "")}::jsonb,NOW()) ON CONFLICT ("storeId","hash") DO NOTHING`;
        await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='DISMISSED',"result"="result"||'{"past":true}'::jsonb WHERE "storeId"=${storeId} AND "hash"=${key} AND "source"='MYDATA' AND "status"='READ' AND jsonb_array_length("result"->'photo'->'lines')>0`;
      }
      if (v.state === "ΠΕΡΑΣΜΕΝΟ") await db.$executeRaw`DELETE FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "hash"=${key} AND "source"='MYDATA' AND "status"='READ'`;
      if (v.state !== "ΛΕΙΠΕΙ") continue;
      const result = JSON.stringify({photo: v.photo, why: v.why, mark: v.mark, blank: v.blank}).replaceAll("\\u0000", "");
      await db.$executeRaw`INSERT INTO "InvoicePassPhoto" ("id","companyId","storeId","source","hash","status","result","readAt") VALUES (${randomUUID()},${companyId},${storeId},'MYDATA',${key},'READ',${result}::jsonb,NOW())
        ON CONFLICT ("storeId","hash") DO UPDATE SET "result"=EXCLUDED."result","readAt"=NOW() WHERE "InvoicePassPhoto"."status"='READ' AND (jsonb_array_length(EXCLUDED."result"->'photo'->'lines')>0 OR (jsonb_array_length("InvoicePassPhoto"."result"->'photo'->'lines')=0 AND NOT ("InvoicePassPhoto"."result"->>'blank' IS NOT DISTINCT FROM 'true' AND EXCLUDED."result"->>'blank'='false')))`;
    }
  }
  // Από τις φωτογραφίες που ήρθαν μόνες τους από το Viber μένει μόνο ό,τι δεν δίνει το myDATA. Όσες έστειλε κάποιος με το χέρι δεν πειράζονται.
  async function dropKnown(storeId, taxId = null) {
    let shots = await db.$queryRaw`SELECT "id","result"->'photo' AS "f" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"='VIBER' AND "status"='READ' ORDER BY "createdAt","id"`; if (!shots.length) return;
    const key = f => numberOf(f?.number) && taxDigits(f.supplierTaxId) ? passKey(f) : null, half = f => f.gross === null || f.net === null, gone = new Set();
    // Σελίδες του ίδιου τιμολογίου που ήρθαν χωριστά: όσο κάποια δεν έχει τα τελικά σύνολα, ενώνονται σε ένα
    for (const p of shots) {
      if (gone.has(p.id) || !key(p.f)) continue;
      const pages = shots.filter(x => !gone.has(x.id) && key(x.f) === key(p.f)); if (pages.length < 2 || !pages.some(x => half(x.f))) continue;
      p.f = joinPages(pages.map(x => x.f)); for (const x of pages) if (x !== p) gone.add(x.id);
      await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "result"=${JSON.stringify({photo: p.f, why: checkPhoto(p.f, {taxId})}).replaceAll("\\u0000", "")}::jsonb WHERE "id"=${p.id} AND "status"='READ'`;
    }
    shots = shots.filter(p => !gone.has(p.id));
    // Η ίδια φωτογραφία από δύο υπολογιστές, ή το ίδιο τιμολόγιο φωτογραφημένο δύο φορές: μένει η πρώτη
    const others = await db.$queryRaw`SELECT "source","result"->'photo' AS "f" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"<>'VIBER' AND "status"='READ'`, have = new Set(others.filter(p => p.source !== "MYDATA" || p.f?.lines?.length).map(p => key(p.f)).filter(Boolean));
    // Το ίδιο τιμολόγιο ακόμα κι αν στη φωτογραφία διαβάστηκε λάθος το ΑΦΜ: ίδιος αριθμός, ημερομηνία και σύνολο
    const same = f => f?.gross && numberOf(f.number) ? `${bare(numberOf(f.number))}|${f.date}|${Number(f.gross).toFixed(2)}` : null, sure = new Set(others.filter(p => p.source === "MYDATA" && p.f?.lines?.length).map(p => same(p.f)).filter(Boolean));
    const table = await lastRead(storeId, "mydata"), known = new Set((table ? myDataInvoices(table, null) : []).filter(v => v.state === "ΠΕΡΑΣΜΕΝΟ" || (v.state === "ΛΕΙΠΕΙ" && v.photo.lines.length)).map(v => passKey(v.photo)));
    for (const p of shots) {const k = key(p.f); if ((k && (have.has(k) || known.has(k))) || (same(p.f) && sure.has(same(p.f)))) gone.add(p.id); else if (k) have.add(k);}
    await dropOld(storeId, await startOf(storeId));
    if (gone.size) await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='DISMISSED',"images"=NULL WHERE "id"=ANY(${[...gone]}::text[]) AND "status"='READ'`;
  }
  // Κατάστημα του MyWorkStation: τα τιμολόγια του myDATA είναι ήδη εκεί, ελεγμένα. Μπαίνουν στη λίστα χωρίς φωτογραφία και χωρίς διάβασμα από το Kiosk Manager.
  const central = storeId => !CLIENT.test(storeId), synced = new Map();
  async function keepOrders({storeId, companyId, taxId}) {
    if (!central(storeId) || Date.now() - (synced.get(storeId) ?? 0) < 60_000) return; synced.set(storeId, Date.now());
    const orders = await readInvoicePassSource(db, {companyId, storeId, days: 14}), sent = await passState(storeId);
    for (const o of orders) {
      const photo = orderPhoto(o, taxId), key = hash("order:" + o.id), state = sent.get(passKey(photo));
      if (state === "DONE") {await db.$executeRaw`DELETE FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "hash"=${key} AND "source"='MYDATA'`; continue;}
      await db.$executeRaw`INSERT INTO "InvoicePassPhoto" ("id","companyId","storeId","source","hash","status","result","readAt") VALUES (${randomUUID()},${companyId},${storeId},'MYDATA',${key},'READ',${JSON.stringify({photo, why: checkPhoto(photo, {taxId})}).replaceAll("\\u0000", "")}::jsonb,NOW())
        ON CONFLICT ("storeId","hash") DO UPDATE SET "result"=EXCLUDED."result","readAt"=NOW() WHERE "InvoicePassPhoto"."status"='READ'`;
    }
    await dropKnown(storeId, taxId);
  }
  // Κακοδιαβασμένο ΑΦΜ: το παίρνει από άλλο τιμολόγιο με το ίδιο ακριβώς όνομα προμηθευτή, μόνο όταν όλα συμφωνούν σε ένα ΑΦΜ
  async function taxIdByName(name) {
    const want = lineKey(name); if (want.length < 6) return null;
    const rows = await db.$queryRaw`SELECT DISTINCT "result"->'photo'->>'supplierName' AS "name","result"->'photo'->>'supplierTaxId' AS "afm" FROM "InvoicePassPhoto" WHERE "result" IS NOT NULL LIMIT 20000`;
    const hit = new Set(rows.filter(x => lineKey(x.name) === want).map(x => taxDigits(x.afm)).filter(validTaxId)); return hit.size === 1 ? [...hit][0] : null;
  }
  async function readOne(id, storeId, taxId) {
    // Μία φορά η καθεμία: το διάβασμα πληρώνεται. Αν έκλεισε ο server στη μέση, ξαναπιάνεται μετά από 5 λεπτά.
    const [p] = await db.$queryRaw`UPDATE "InvoicePassPhoto" SET "status"='READING',"readAt"=NOW() WHERE "id"=${id} AND "images" IS NOT NULL AND ("status"='NEW' OR ("status"='READING' AND "readAt"<NOW()-INTERVAL '5 minutes')) RETURNING "images"`;
    if (!p) return;
    try {
      const {photo: raw, usage} = await readPhoto(p.images.map(i => Buffer.from(i, "base64")));
      const photo = toPieces(raw);
      if (!validTaxId(taxDigits(photo.supplierTaxId))) photo.supplierTaxId = await taxIdByName(photo.supplierName) ?? photo.supplierTaxId;
      await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='READ',"readAt"=NOW(),"error"=NULL,"usage"=${JSON.stringify(usage)}::jsonb,"result"=${JSON.stringify({photo, why: checkPhoto(photo, {taxId})}).replaceAll("\\u0000", "")}::jsonb WHERE "id"=${id}`;
      await dropKnown(storeId, taxId).catch(error => console.error("InvoicePass photo:", error.message));
    } catch (error) {await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='FAILED',"error"=${"retry" in error ? error.message : "Το διάβασμα απέτυχε. Ξαναδοκίμασε."} WHERE "id"=${id}`; if (!("retry" in error)) throw error;}
  }
  // Πού βρίσκεται κάθε τιμολόγιο που στάλθηκε για πέρασμα: η τελευταία παρτίδα που το έχει
  // Παρτίδα που έμεινε στη μέση: ό,τι είδε ο τελικός έλεγχος στα τιμολόγια του Kiosk Manager έχει περάσει, και δεν ξαναπροτείνεται
  const passState = async storeId => {
    const out = new Map();
    for (const b of await db.$queryRaw`SELECT b."status",i->>'Afm' AS "afm",i->>'Number' AS "number",i->>'Date' AS "date",CASE WHEN b."status"='PARTIAL' THEN split_part(b."log",'ΤΕΛΙΚΟΣ ΕΛΕΓΧΟΣ ΣΤΑ ΤΙΜΟΛΟΓΙΑ:',2) END AS "seen" FROM "InvoicePassBatch" b, jsonb_array_elements(b."payload"->'Invoices') i WHERE b."storeId"=${storeId} AND b."status"<>'CANCELLED' ORDER BY b."createdAt"`) {
      const key = `${b.afm}:${bare(b.number)}`, day = String(b.date ?? "").replace(/^0/, "").replace("/0", "/");
      const done = b.status === "DONE" || Boolean(b.seen && day && String(b.seen).split(/\r?\n/).some(l => l.includes(` ${b.number} ${day} `) && l.includes(" | ")));
      if (out.get(key) !== "DONE") out.set(key, done ? "DONE" : b.status);
    }
    return out;
  };
  const bare = n => String(n ?? "").replace(/^0+(?=.)/, ""), passKey = f => `${taxDigits(f?.supplierTaxId)}:${bare(numberOf(f?.number))}`;
  const photoHead = p => {const f = p.result?.photo; return {photoId: p.id, status: p.status, source: p.source, at: new Date(p.createdAt).toLocaleString("el-GR", {timeZone: "Europe/Athens", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit", hour12: false}), error: p.error ?? null,
    supplier: f?.supplierName ?? null, number: f?.number ?? null, date: f?.date ?? null, gross: f?.gross ?? null, lines: f?.lines?.length ?? 0, why: p.result?.why ?? [], pass: p.pass ?? null};};
  async function listPhotos(storeId, taxId, limit, companyId = null) {
    if (companyId) await keepOrders({storeId, companyId, taxId}).catch(error => console.error("InvoicePass orders:", error.message));
    const rows = await db.$queryRaw`SELECT "id","status","source","createdAt","readAt","error","result" FROM (SELECT *,ROW_NUMBER() OVER (PARTITION BY "source"='MYDATA' ORDER BY CASE WHEN "source"='MYDATA' THEN "result"->'photo'->>'date' END DESC NULLS LAST,"createdAt" DESC) AS "n"
      FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "status"<>'DISMISSED') x WHERE "n"<=${limit}::integer ORDER BY ("source"='MYDATA'),"n"`;
    for (const p of rows) if (p.status === "NEW" || p.status === "READING") readOne(p.id, storeId, taxId).catch(error => console.error("InvoicePass photo:", error.message));
    const passed = rows.length ? await passState(storeId) : new Map(); for (const p of rows) p.pass = passed.get(passKey(p.result?.photo)) ?? null;
    // Το ίδιο τιμολόγιο και στο myDATA με μόνο ποσό και σε φωτογραφία: μένει η φωτογραφία, που έχει τα είδη
    const shot = new Set(rows.filter(p => p.source !== "MYDATA" && p.status === "READ" && p.result?.photo?.lines?.length).map(p => passKey(p.result.photo)));
    return rows.filter(p => !(p.source === "MYDATA" && p.result?.photo?.lines?.length === 0 && shot.has(passKey(p.result.photo))));
  }
  const madeItems = storeId => db.$queryRaw`SELECT "name","barcode","needsBarcode","category","sub","vat","cost","sale","staff","supplier","createdAt" FROM "InvoicePassItem" WHERE "storeId"=${storeId} ORDER BY "createdAt"`;
  const pickRead = async (storeId, set) => {const t = await lastRead(storeId, set); return set === "items" && t ? withCreated(t, await madeItems(storeId)) : t;};
  const lastRead = async (storeId, set) => (await db.$queryRaw`SELECT "data"->${set}::text AS "t" FROM "InvoicePassRead" WHERE "storeId"=${storeId} AND "data"->${set}::text IS NOT NULL ORDER BY "finishedAt" DESC LIMIT 1`)[0]?.t;
  // Ό,τι διάλεξε το κατάστημα στο InvoicePass, και για καταστήματα του MyWorkStation όσα έχουν ήδη αντιστοιχιστεί εκεί με κάρτα του Kiosk Manager
  async function readChoices(storeId, taxId, history) {
    if (!/^\d{9}$/.test(taxId ?? "")) return [];
    const own = await db.$queryRaw`SELECT "lineKey" AS "key","lineCode" AS "code","lineName" AS "name","card","cardCode","pieces" FROM "InvoicePassChoice" WHERE "storeId"=${storeId} AND "supplierTaxId"=${taxId}`;
    if (!history?.cols) return own;
    if (storeId.startsWith("ipc_")) {
      const past = await db.$queryRaw`SELECT "result"->'photo' AS "f" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"='MYDATA' AND "status"='DISMISSED' AND "result"->>'past'='true' AND "result"->'photo'->>'supplierTaxId'=${taxId} ORDER BY "result"->'photo'->>'date' DESC LIMIT 60`;
      const old = past.map(p => p.f).reverse(); return Object.assign([...own, ...learnCards(old, history)], {before: learnCards(old, history, true)});
    }
    const [id, name] = ["ID", "Περιγραφή είδους"].map(c => history.cols.indexOf(c)), cards = new Map(history.rows.map(r => [r[id], r[name]]));
    const old = await db.$queryRaw`SELECT DISTINCT ON (l."description") l."description" AS "name",l."supplierCode" AS "code",p."sku",l."stockUnitsPerInvoiceUnit"::float8 AS "pieces" FROM "PurchaseOrderLine" l
      JOIN "PurchaseOrder" o ON o."id"=l."orderId" JOIN "Supplier" s ON s."id"=o."supplierId" JOIN "Product" p ON p."id"=l."productId"
      WHERE o."storeId"=${storeId} AND s."taxId"=${taxId} AND o."status"::text NOT IN ('ARCHIVED','NEW') AND l."description" IS NOT NULL ORDER BY l."description",o."createdAt" DESC LIMIT 3000`;
    return [...own, ...old.map(l => ({key: lineKey(l.name), code: codeKey(l.code), name: l.name, card: cards.get(/^KAT-(\d+)$/.exec(l.sku ?? "")?.[1]), cardCode: null, pieces: Number.isInteger(l.pieces) && l.pieces > 0 ? l.pieces : 1, by: "MWS"})).filter(l => l.card)];
  }
  async function matched(storeId, f, reads = null) {
    const history = reads ? reads.history : await pickRead(storeId, "history"), items = reads ? reads.items : await pickRead(storeId, "items");
    const choices = await readChoices(storeId, taxDigits(f.supplierTaxId), history);
    return {history, items, match: withBefore(f, matchPhoto(f, {history, items}, choices), choices.before)};
  }
  async function photoDetail(storeId, photoId) {
    const [p] = await db.$queryRaw`SELECT "id","status","source","createdAt","error","result" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "id"=${photoId}`; if (!p) return null;
    const f = p.result?.photo, match = f ? kioskMatch(f, (await matched(storeId, f)).match, p.result.mark) : [];
    if (f) p.pass = (await passState(storeId)).get(passKey(f)) ?? null;
    return {...photoHead(p), photo: f ? {...f, lines: f.lines.map((l, i) => ({...l, ...match[i]}))} : null};
  }
  // Αναφορά: ποια τιμολόγια υπάρχουν μόνο σε φωτογραφία, μόνο στο myDATA ή και στα δύο
  async function compare({storeId, companyId, taxId, store}, days) {
    const back = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10), start = await startOf(storeId), from = start && start > back ? start : back, passed = await passState(storeId), pass = f => passed.get(passKey(f)) ?? null;
    const photos = (await db.$queryRaw`SELECT "status","result"->'photo' AS "f" FROM "InvoicePassPhoto" WHERE "storeId"=${storeId} AND "source"<>'MYDATA' AND "result" IS NOT NULL ORDER BY "createdAt" LIMIT 5000`).map(p => ({f: p.f, gone: p.status === "DISMISSED", pass: p.f ? pass(p.f) : null}));
    let digital;
    if (central(storeId)) digital = (await readMyDataOrders(db, {companyId, storeId, from})).map(f => ({f, pass: pass(f)}));
    else {const table = await lastRead(storeId, "mydata"); digital = table ? myDataInvoices(table, taxId).filter(v => v.state !== "ΟΧΙ ΤΙΜΟΛΟΓΙΟ ΑΓΟΡΑΣ" && v.photo.kind === "INVOICE").map(v => ({f: v.photo, pass: v.state === "ΠΕΡΑΣΜΕΝΟ" ? "DONE" : pass(v.photo)})) : null;}
    return compareSources({photos, digital, from, store});
  }
  const daysOf = v => Math.min(60, Math.max(1, Number.parseInt(v, 10) || 30));
  router.post("/device/compare", device, run(async (req, res) => res.json(await compare(req.ipDevice, daysOf(req.body?.days)))));
  manage.get("/compare", run(async (req, res) => res.json(await compare({storeId: req.ipStore.id, companyId: req.ipStore.companyId, store: req.ipStore.name, taxId: null}, daysOf(req.query.days)))));
  const phoneUrl = token => `${publicOrigin}/api/invoicepass/foto#k=${token}`;
  router.post("/device/photos", device, run(async (req, res) => {const d = req.ipDevice; res.json({photos: (await listPhotos(d.storeId, d.taxId, 60, d.companyId)).map(photoHead)});}));
  router.post("/device/photos/add", device, run((req, res) => {const {source, ...body} = req.body ?? {}; return addPhoto(res, req.ipDevice, source === "VIBER" ? "VIBER" : "COMPUTER", body);}));
  router.post("/device/photos/qr", device, run(async (req, res) => {
    const d = req.ipDevice, fresh = newToken();
    const [p] = req.body?.renew === true
      ? await db.$queryRaw`INSERT INTO "InvoicePassPhone" ("storeId","companyId","token") VALUES (${d.storeId},${d.companyId},${fresh}) ON CONFLICT ("storeId") DO UPDATE SET "token"=EXCLUDED."token","createdAt"=NOW() RETURNING "token"`
      : await db.$queryRaw`INSERT INTO "InvoicePassPhone" ("storeId","companyId","token") VALUES (${d.storeId},${d.companyId},${fresh}) ON CONFLICT ("storeId") DO UPDATE SET "token"="InvoicePassPhone"."token" RETURNING "token"`;
    res.json({store: d.store, url: phoneUrl(p.token), png: (await QRCode.toBuffer(phoneUrl(p.token), {width: 720, margin: 3, errorCorrectionLevel: "M"})).toString("base64")});
  }));
  router.post("/device/photos/:photoId", device, run(async (req, res) => {const p = await photoDetail(req.ipDevice.storeId, req.params.photoId); return p ? res.json(p) : res.status(404).json({error: "Δεν βρέθηκε η φωτογραφία."});}));
  router.post("/device/photos/:photoId/dismiss", device, run(async (req, res) => {
    const n = await db.$executeRaw`UPDATE "InvoicePassPhoto" SET "status"='DISMISSED',"images"=NULL WHERE "id"=${req.params.photoId} AND "storeId"=${req.ipDevice.storeId} AND "status"<>'READING'`;
    return n ? res.json({ok: true}) : res.status(409).json({error: "Η φωτογραφία διαβάζεται ακόμα."});
  }));
  // Το κατάστημα διαλέγει μία φορά την κάρτα κάθε γραμμής και το θυμάται για τον ίδιο προμηθευτή. card κενό = θέλει νέο είδος.
  const chooseInput = z.object({line: z.number().int().min(0).max(199), card: z.string().min(1).max(400).nullable(), cardCode: z.string().max(80).nullable().default(null), pieces: z.number().int().min(1).max(10_000)}).strict();
  router.post("/device/photos/:photoId/choose", device, run(async (req, res) => {
    const input = chooseInput.safeParse(req.body), d = req.ipDevice; if (!input.success) return res.status(400).json({error: "Διάλεξε κάρτα και γράψε πόσα τεμάχια έχει η μονάδα."});
    const [p] = await db.$queryRaw`SELECT "result" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "id"=${req.params.photoId} AND "status"='READ'`, f = p?.result?.photo, l = f?.lines?.[input.data.line], key = lineKey(l?.name);
    if (!l || !key) return res.status(404).json({error: "Δεν βρέθηκε η γραμμή."});
    const supplier = taxDigits(f.supplierTaxId); if (!validTaxId(supplier)) return res.status(409).json({error: "Δεν διαβάστηκε το ΑΦΜ του προμηθευτή, οπότε δεν μπορώ να το θυμάμαι. Βγάλε πιο καθαρή φωτογραφία."});
    const {card, cardCode, pieces} = input.data;
    if (card) {
      const items = await pickRead(d.storeId, "items"), [n, c] = ["Περιγραφή", "Εσωτ. κωδικός"].map(x => items?.cols.indexOf(x) ?? -1), history = items ? null : await pickRead(d.storeId, "history"), h = history?.cols.indexOf("Περιγραφή είδους") ?? -1;
      if (!(items ? items.rows.some(r => r[n] === card && (!cardCode || r[c] === cardCode)) : history?.rows.some(r => r[h] === card))) return res.status(409).json({error: "Αυτή η κάρτα δεν υπάρχει στο τελευταίο διάβασμα του Kiosk Manager."});
    }
    await db.$executeRaw`INSERT INTO "InvoicePassChoice" ("storeId","companyId","supplierTaxId","lineKey","lineCode","lineName","card","cardCode","pieces") VALUES (${d.storeId},${d.companyId},${supplier},${key},${codeKey(l.code)},${l.name},${card},${card ? cardCode : null},${pieces})
      ON CONFLICT ("storeId","supplierTaxId","lineKey") DO UPDATE SET "lineCode"=EXCLUDED."lineCode","lineName"=EXCLUDED."lineName","card"=EXCLUDED."card","cardCode"=EXCLUDED."cardCode","pieces"=EXCLUDED."pieces","changedAt"=NOW()`;
    return res.json({ok: true});
  }));
  // Από φωτογραφία σε παρτίδα. Δεν περνάει κάτι από εδώ: το πρόγραμμα ρωτά πρώτα το κατάστημα, όπως σε κάθε παρτίδα.
  router.post("/device/photos/:photoId/pass", device, run(async (req, res) => {
    const d = req.ipDevice, [p] = await db.$queryRaw`SELECT "result" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "id"=${req.params.photoId} AND "status"='READ'`, f = p?.result?.photo;
    if (!f) return res.status(404).json({error: "Δεν βρέθηκε η φωτογραφία."});
    if ((await passState(d.storeId)).get(passKey(f)) === "DONE") return res.status(409).json({error: "Αυτό το τιμολόγιο έχει ήδη περαστεί."});
    const {items, why, ask, invoice} = await toInvoice(d, p.result);
    if (!items) return res.status(409).json({error: "Πρώτα πρέπει να διαβαστούν τα είδη του Kiosk Manager."});
    if (!invoice) return res.status(409).json({error: `Δεν μπορεί να περαστεί ακόμα: ${why.slice(0, 3).join(", ")}.`});
    if (ask.length && req.body?.sure !== true) return res.json({ok: false, ask});
    return createBatch(req, res, {invoices: [invoice]}, {id: d.storeId, companyId: d.companyId}, "device:" + d.id);
  }));
  // Με sure=true (πέρασμα χωρίς «Ναι», 30/12/2026): μόνο όσα ξέρει ολόκληρα το Kiosk Manager και δεν έχουν ξαναδοκιμαστεί ποτέ. Ό,τι απέτυχε μία φορά περιμένει τον χρήστη.
  // Όλα όσα είναι έτοιμα χωρίς καμία ερώτηση, σε μία παρτίδα. Με go=false μόνο τα δείχνει. Με go=true περνούν μόνο όσα είδε ο χρήστης.
  router.post("/device/ready", device, run(async (req, res) => {
    const d = req.ipDevice, passed = await passState(d.storeId), rows = await db.$queryRaw`SELECT "id","result" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "status"='READ' AND "result" IS NOT NULL ORDER BY "result"->'photo'->>'date',"createdAt" LIMIT 200`;
    const reads = {history: await pickRead(d.storeId, "history"), items: await pickRead(d.storeId, "items")}; if (!reads.items) return res.status(409).json({error: "Πρώτα πρέπει να διαβαστούν τα είδη του Kiosk Manager."});
    const sure = req.body?.sure === true, only = req.body?.go === true ? new Set(Array.isArray(req.body.ids) ? req.body.ids.map(String) : []) : null, ready = [], seen = new Set();
    for (const p of rows) {
      const f = p.result.photo; if (!f?.lines?.length || (only && !only.has(p.id)) || (sure && passed.has(passKey(f))) || ["READY", "RUNNING", "DONE"].includes(passed.get(passKey(f)))) continue;
      const {ask, invoice} = await toInvoice(d, p.result, reads), key = invoice && `${invoice.Afm}:${invoice.Number}`; if (!invoice || ask.length || seen.has(key) || (sure && !(invoice.Mark && invoice.Lines.every(l => l.Kiosk)))) continue;
      seen.add(key); ready.push({photoId: p.id, invoice}); if (ready.length === 40) break;
    }
    if (!only) return res.json({ready: ready.map(({photoId, invoice: v}) => ({photoId, supplier: v.Label, number: v.Number, date: v.Date, gross: v.Gross}))});
    if (!ready.length) return res.status(409).json({error: "Δεν έμεινε κανένα έτοιμο τιμολόγιο."});
    return createBatch(req, res, {invoices: ready.map(r => r.invoice)}, {id: d.storeId, companyId: d.companyId}, "device:" + d.id);
  }));
  async function toInvoice(d, result, reads = null) {
    const f = result.photo, {history, items, match: raw} = await matched(d.storeId, f, reads), match = kioskMatch(f, raw, result.mark), names = match.filter(m => m.state === "FOUND").map(m => m.card.name), n = items?.cols.indexOf("Περιγραφή") ?? -1;
    if (!items) return {items};
    const count = new Map(); for (const r of items.rows) count.set(r[n], (count.get(r[n]) ?? 0) + 1);
    // Όσα άνοιξε το ίδιο το πρόγραμμα έχουν γνωστό barcode. Μετά τα barcode των καρτών που ξέρει το MyWorkStation. Στα υπόλοιπα γράφει κωδικό ή όνομα και δέχεται μόνο κάρτα με ακριβώς το ίδιο όνομα.
    const barcodes = new Map((await madeItems(d.storeId)).map(m => [m.name, [m.barcode]]));
    if (!d.storeId.startsWith("ipc_") && history?.cols) {
      const [i, h] = ["ID", "Περιγραφή είδους"].map(c => history.cols.indexOf(c)), ids = new Map(history.rows.filter(r => names.includes(r[h])).map(r => ["KAT-" + r[i], r[h]]));
      const rows = await db.$queryRaw`SELECT p."sku",b."barcode" FROM "Product" p JOIN "ProductBarcode" b ON b."productId"=p."id" AND b."unitMultiplier"=1 WHERE p."companyId"=${d.companyId} AND p."sku"=ANY(${[...ids.keys()]}::text[]) ORDER BY b."barcode"`;
      for (const r of rows) barcodes.set(ids.get(r.sku), [...(barcodes.get(ids.get(r.sku)) ?? []), r.barcode]);
    }
    const [pc] = await db.$queryRaw`SELECT "version" FROM "InvoicePassDevice" WHERE "id"=${d.id}`, [major, minor] = String(pc?.version ?? "").split(".").map(Number), kilos = major > 1 || (major === 1 && minor >= 24);
    return {items, ...photoInvoice(f, match, {kilos, used: usedCards(items), why: checkPhoto(f, {taxId: d.taxId}), barcodes, mark: result.mark ?? null, twins: new Set([...count].filter(([, c]) => c > 1).map(([name]) => name))})};
  }
  // Νέα είδη: πρόταση για κάθε γραμμή που ο χρήστης σημείωσε «θέλει νέο είδος»
  router.post("/device/photos/:photoId/new-items", device, run(async (req, res) => {
    const d = req.ipDevice, [p] = await db.$queryRaw`SELECT "result" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "id"=${req.params.photoId} AND "status"='READ'`, f = p?.result?.photo;
    if (!f) return res.status(404).json({error: "Δεν βρέθηκε η φωτογραφία."});
    const {history, items, match} = await matched(d.storeId, f); if (!items) return res.status(409).json({error: "Πρώτα πρέπει να διαβαστούν τα είδη του Kiosk Manager."});
    return res.json({supplier: f.supplierName ?? null, kmSupplier: kmSupplier(history, f.supplierName), afm: taxDigits(f.supplierTaxId), categories: categoriesOf(items), items: f.lines.map((l, line) => ({line, l, m: match[line]})).filter(x => x.m.state === "CREATE").map(({line, l, m}) => ({line, text: l.name, code: String(l.code ?? "").trim().slice(0, 80) || null, pieces: m.pieces, ...newItem(l, m.pieces, items, history, f.supplierName)}))});
  }));
  // Το πρόγραμμα άνοιξε το είδος: από εδώ και πέρα η γραμμή έχει κάρτα, και όσα πήραν barcode του Kiosk Manager μπαίνουν στη λίστα που περιμένει το κανονικό
  const price = z.number().finite().positive().max(100_000);
  const madeInput = z.object({photoId: z.string().uuid(), line: z.number().int().min(0).max(199), name: text(200), barcode: z.string().regex(/^[0-9A-Za-z-]{3,40}$/), needsBarcode: z.boolean(), category: text(200), sub: text(200), vat: z.number().min(0).max(100), cost: price, sale: price, staff: price.nullable().default(null)}).strict();
  router.post("/device/created", device, run(async (req, res) => {
    const input = z.object({items: z.array(madeInput).max(60), asked: z.number().int().min(1).max(200), log: z.string().max(MAX_LOG).default("")}).strict().safeParse(req.body), d = req.ipDevice; if (!input.success) return res.status(400).json({error: "Μη έγκυρα νέα είδη."});
    for (const m of input.data.items) {
      const [p] = await db.$queryRaw`SELECT "result" FROM "InvoicePassPhoto" WHERE "storeId"=${d.storeId} AND "id"=${m.photoId}`, f = p?.result?.photo, l = f?.lines?.[m.line], supplier = taxDigits(f?.supplierTaxId);
      await db.$executeRaw`INSERT INTO "InvoicePassItem" ("storeId","companyId","name","barcode","needsBarcode","category","sub","vat","cost","sale","staff","supplier") VALUES (${d.storeId},${d.companyId},${m.name},${m.barcode},${m.needsBarcode},${m.category},${m.sub},${m.vat}::float8,${m.cost}::float8,${m.sale}::float8,${m.staff}::float8,${f?.supplierName ?? null})
        ON CONFLICT ("storeId","name") DO NOTHING`;
      if (l && lineKey(l.name) && validTaxId(supplier)) await db.$executeRaw`UPDATE "InvoicePassChoice" SET "card"=${m.name},"changedAt"=NOW() WHERE "storeId"=${d.storeId} AND "supplierTaxId"=${supplier} AND "lineKey"=${lineKey(l.name)} AND "card" IS NULL`;
    }
    const done = input.data.items.length, {asked, log} = input.data;
    await db.$executeRaw`INSERT INTO "InvoicePassRead" ("id","companyId","storeId","status","what","deviceId","startedAt","finishedAt","counts","data","log")
      SELECT ${randomUUID()},"companyId","storeId",${done >= asked ? "DONE" : "FAILED"},'newitems',"id",NOW(),NOW(),${JSON.stringify({newitems: done, asked})}::jsonb,NULL,${log.replaceAll("\u0000", "")} FROM "InvoicePassDevice" WHERE "id"=${d.id}`;
    return res.json({ok: true});
  }));
  router.post("/device/missing-barcodes", device, run(async (req, res) => {
    const all = await madeItems(req.ipDevice.storeId); return res.json({items: all.filter(m => m.needsBarcode).map(m => ({name: m.name, barcode: m.barcode, supplier: m.supplier, sale: m.sale}))});
  }));
  router.post("/device/cards", device, run(async (req, res) => {
    const input = z.object({q: text(120)}).strict().safeParse(req.body); if (!input.success) return res.status(400).json({error: "Γράψε τι ψάχνεις."});
    const items = await pickRead(req.ipDevice.storeId, "items"); if (!items) return res.status(409).json({error: "Δεν έχουν διαβαστεί ακόμα τα είδη του Kiosk Manager."});
    return res.json({cards: searchCards(items, input.data.q)});
  }));
  manage.get("/photos", run(async (req, res) => {
    const taxId = (await findClient(req.ipStore.id))?.taxId ?? null; res.json({photos: (await listPhotos(req.ipStore.id, taxId, 60)).map(photoHead)});
  }));
  manage.get("/photos/:photoId", run(async (req, res) => {const p = await photoDetail(req.ipStore.id, req.params.photoId); return p ? res.json(p) : res.status(404).json({error: "Δεν βρέθηκε η φωτογραφία."});}));

  // Η σελίδα του κινητού. Το κλειδί μένει μετά το # και δεν φτάνει στα αρχεία καταγραφής. Στέλνει φωτογραφίες και βλέπει μόνο τι έγινε με αυτές.
  const page = name => readFileSync(new URL(name, import.meta.url), "utf8");
  router.get("/foto", (_req, res) => res.set({"Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff"}).type("html").send(page("./invoice-pass-phone.html")));
  router.get("/foto.js", (_req, res) => res.set("X-Content-Type-Options", "nosniff").type("application/javascript").send(page("./invoice-pass-phone.js.txt")));
  const phone = run(async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1]; if (!token) return res.status(401).json({error: "Σκάναρε ξανά το QR του καταστήματος."});
    await ensure();
    const [p] = await db.$queryRaw`SELECT p."storeId",p."companyId",COALESCE(k."taxId",c."taxId") AS "taxId",COALESCE(k."name",s."name") AS "store" FROM "InvoicePassPhone" p LEFT JOIN "InvoicePassClient" k ON k."id"=p."storeId"
      LEFT JOIN "Store" s ON s."id"=p."storeId" AND s."companyId"=p."companyId" LEFT JOIN "Company" c ON c."id"=s."companyId" WHERE p."token"=${token} AND ((k."id" IS NOT NULL AND k."active"=TRUE) OR (k."id" IS NULL AND s."active"=TRUE))`;
    if (!p) return res.status(401).json({error: "Αυτό το QR δεν ισχύει πια. Σκάναρε το καινούριο."});
    req.ipPhone = p; next();
  });
  router.post("/foto/send", phone, run((req, res) => addPhoto(res, req.ipPhone, "PHONE", req.body)));
  router.post("/foto/list", phone, run(async (req, res) => {
    const p = req.ipPhone; res.json({store: p.store, photos: (await listPhotos(p.storeId, p.taxId, 60)).filter(x => x.source === "PHONE").slice(0, 8).map(photoHead).map(({status, at, error, supplier, number, gross}) => ({status, at, error, supplier, number, gross}))});
  }));
  return router;
}

export default createInvoicePassRouter();
