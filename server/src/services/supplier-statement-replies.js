// 26/12/2026 — Απαντήσεις προμηθευτών στο αίτημα καρτέλας πελάτη (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Κάθε 30′, ΜΟΝΟ όταν υπάρχουν ανοιχτά αιτήματα, διαβάζει το κεντρικό γραμματοκιβώτιο (IMAP, μόνο ανάγνωση), βρίσκει τις απαντήσεις
// από τον κωδικό [ΚΑΡΤΕΛΑ XXXXXXXX] στο θέμα, διαβάζει την καρτέλα (PDF με κείμενο ή Excel/CSV) και τη συγκρίνει με τα
// τιμολόγια/πιστωτικά του MyWorkStation, τις πληρωμές και το υπόλοιπο. Στέλνει ΕΝΑ email στον ιδιοκτήτη με τις διαφορές.
// Δεν αλλάζει κανένα στοιχείο. Χωρίς αλλαγή σχήματος (StoreOperatorAudit SUPPLIER_STATEMENT_RECEIVED).
import {randomUUID} from 'node:crypto';
import {automationRecipients} from './automation-recipients.js';
import {withImap, imapConfig, parseMessage, parseHeaders, decodeWords, headerText} from './imap-mini.js';
import {matchDocuments, monthRange, AMOUNT_TOLERANCE} from './supplier-reconciliation.js';
import {STATEMENT_REQUESTED, TOKEN_RE, monthLabel} from './supplier-statements.js';

export const STATEMENT_RECEIVED = 'SUPPLIER_STATEMENT_RECEIVED';
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const clean = v => String(v ?? '').replace(/[\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim();
const eur = n => Number(n || 0).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const gr = n => Number(n).toLocaleString('el-GR', {minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false});

// ── Ανάγνωση συνημμένου σε γραμμές κειμένου ───────────────────────────────────────────────────────────────
export async function spreadsheetLines(data) {
  const XLSX = (await import('xlsx')).default;
  const wb = XLSX.read(data, {type: 'buffer', cellDates: true, cellNF: true});
  const dmy = d => `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  const cellText = c => {
    if (!c) return '';
    if (c.t === 'd' && c.v instanceof Date) return dmy(new Date(c.v.getTime() + 12 * 3600_000));
    if (c.t === 'n') {
      const z = String(c.z || '');
      if (/[dy]/i.test(z) && !/0\.0/.test(z)) {const d = XLSX.SSF.parse_date_code(c.v); return d ? `${String(d.d).padStart(2, '0')}/${String(d.m).padStart(2, '0')}/${d.y}` : String(c.v);}
      return /0\.00|0,00/.test(z) || !Number.isInteger(c.v) ? gr(c.v) : String(c.v);
    }
    return clean(c.w ?? c.v);
  };
  const lines = [];
  for (const name of wb.SheetNames.slice(0, 5)) {
    const ws = wb.Sheets[name]; if (!ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 5000); r++) {
      const cells = [];
      for (let col = range.s.c; col <= Math.min(range.e.c, range.s.c + 40); col++) cells.push(cellText(ws[XLSX.utils.encode_cell({r, c: col})]));
      const line = cells.filter(Boolean).join('\t');
      if (line) lines.push(line);
    }
  }
  return lines;
}
export async function pdfLines(data) {
  const {getDocument} = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({data: new Uint8Array(data), disableFontFace: true, useSystemFonts: true});
  try {
    const doc = await task.promise, lines = [];
    for (let n = 1; n <= Math.min(doc.numPages, 30); n++) {
      const items = (await (await doc.getPage(n)).getTextContent()).items.filter(i => i.str && i.str.trim());
      const rows = new Map();
      for (const i of items) {const y = Math.round(i.transform[5] / 3); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(i);}
      for (const y of [...rows.keys()].sort((a, b) => b - a)) lines.push(rows.get(y).sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str.trim()).join('\t'));
    }
    return lines;
  } finally {await task.destroy();}
}

// ── Καρτέλα: κινήσεις, πληρωμές, υπόλοιπο ──────────────────────────────────────────────────────────────────
const DATE = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/;
const AMOUNT = /(?<![\d.,])-?\d{1,3}(?:\.\d{3})*,\d{2}(?![\d,])|(?<![\d.,])-?\d+,\d{2}(?![\d,])/g;
const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));
const KIND = [
  ['OPENING', /(ΠΡΟΗΓ|ΑΠΟ ΜΕΤΑΦΟΡΑ|ΕΚ ΜΕΤΑΦΟΡΑΣ|ΑΡΧΙΚΟ ΥΠΟΛ|ΣΕ ΜΕΤΑΦΟΡΑ)/i],
  ['TOTAL', /(ΓΕΝΙΚΟ ΣΥΝΟΛΟ|ΣΥΝΟΛΑ|ΣΥΝΟΛΟ ΠΕΡΙΟΔΟΥ|ΣΥΝΟΛΟ ΚΙΝΗΣ|ΤΕΛΙΚΟ ΥΠΟΛΟΙΠΟ|ΥΠΟΛΟΙΠΟ ΤΕΛΟΥΣ)/i],
  ['PAYMENT', /(ΠΛΗΡΩΜ|ΕΙΣΠΡ|ΚΑΤΑΘΕΣ|ΜΕΤΡΗΤ|ΕΞΟΦΛ|ΕΜΒΑΣ|ΤΡΑΠΕΖ|ΕΠΙΤΑΓ|ΑΠΟΔΕΙΞ)/i],
  ['CREDIT', /(ΠΙΣΤΩΤ|ΠΙΣΤ\.|ΕΠΙΣΤΡΟΦ|CREDIT|ΕΚΠΤΩΣ)/i],
];
export function parseStatement(lines) {
  const entries = [];
  let closing = null;
  for (const line of lines) {
    const amounts = [...line.matchAll(AMOUNT)].map(m => num(m[0]));
    if (!amounts.length) continue;
    const kind = (KIND.find(([, re]) => re.test(line)) || ['MOVE'])[0];
    if (kind === 'TOTAL') {if (/ΥΠΟΛΟΙΠ/i.test(line) || amounts.length >= 1) closing = amounts.at(-1); continue;}
    const d = line.match(DATE);
    if (!d) {if (/ΥΠΟΛΟΙΠ/i.test(line)) closing = amounts.at(-1); continue;}
    const year = Number(d[3].length === 2 ? '20' + d[3] : d[3]);
    const date = new Date(Date.UTC(year, Number(d[2]) - 1, Number(d[1]), 10));
    if (!Number.isFinite(date.getTime()) || Number(d[2]) > 12 || Number(d[1]) > 31) continue;
    const rest = line.replace(DATE, ' ').replace(AMOUNT, ' ');
    const number = (rest.match(/[A-ZΑ-Ω0-9][A-ZΑ-Ω0-9\-\/ ]*\d{3,}/i) || [''])[0].trim();
    const balance = amounts.length >= 2 ? amounts.at(-1) : null;
    const amount = Math.abs(amounts[0]);
    if (kind === 'OPENING') {entries.push({kind, date, amount: amounts.at(-1), balance}); continue;}
    if (balance !== null) closing = balance;
    entries.push({kind: kind === 'MOVE' ? (number ? 'INVOICE' : 'OTHER') : kind, date, number: number || null, amount: r2(amount), balance: balance === null ? null : r2(balance), text: clean(line).slice(0, 160)});
  }
  return {entries, closing: closing === null ? null : r2(closing)};
}

// Σύγκριση καρτέλας μήνα με MyWorkStation.
export function compareStatement({statement, month, mws, mwsPayments, mwsBalance}) {
  const {from, to} = monthRange(month);
  const inMonth = d => d >= from && d < to;
  const docs = statement.entries.filter(e => (e.kind === 'INVOICE' || e.kind === 'CREDIT') && inMonth(e.date))
    .map((e, i) => ({id: 's' + i, vat: 'X', number: e.number, date: e.date, gross: e.amount, credit: e.kind === 'CREDIT'}));
  const ours = mws.map(d => ({...d, vat: 'X'}));
  const {pairs, unmatchedMydata, unmatchedMws} = matchDocuments(docs, ours);
  const f = x => ({number: x.number || null, date: x.date ? new Date(x.date).toISOString().slice(0, 10) : null, gross: r2(x.gross)});
  const payments = r2(statement.entries.filter(e => e.kind === 'PAYMENT' && inMonth(e.date)).reduce((s, e) => s + e.amount, 0));
  return {
    statementDocuments: docs.length, matched: pairs.length,
    missingInMws: unmatchedMydata.map(f),
    notInStatement: unmatchedMws.filter(d => inMonth(new Date(d.date))).map(f),
    amountDiffs: pairs.filter(p => Math.abs(r2(p.m.gross) - r2(p.d.gross)) > AMOUNT_TOLERANCE).map(p => ({number: p.d.number || p.m.number, statementGross: r2(p.m.gross), mwsGross: r2(p.d.gross), difference: r2(p.d.gross - p.m.gross)})),
    payments: {statement: payments, mws: r2(mwsPayments), difference: r2(mwsPayments - payments)},
    balance: {statement: statement.closing, mws: mwsBalance === null ? null : r2(mwsBalance), difference: statement.closing === null || mwsBalance === null ? null : r2(mwsBalance - statement.closing)},
  };
}
export const statementOk = c => !c.missingInMws.length && !c.notInStatement.length && !c.amountDiffs.length
  && Math.abs(c.payments.difference) <= AMOUNT_TOLERANCE && (c.balance.difference === null || Math.abs(c.balance.difference) <= AMOUNT_TOLERANCE);

export function resultEmail({storeName, supplierName, month, from, outcome, comparison, attachment}) {
  const label = monthLabel(month), d = x => x ? x.split('-').reverse().join('/') : '';
  const ok = outcome === 'COMPARED' && statementOk(comparison);
  const subject = `${clean(storeName)} · Καρτέλα ${clean(supplierName)} ${label} · ${outcome !== 'COMPARED' ? 'χρειάζεται έλεγχος' : ok ? 'συμφωνεί' : 'υπάρχουν διαφορές'}`.slice(0, 250);
  const out = [`Καρτέλα πελάτη από ${clean(supplierName)} — ${clean(storeName)}, ${label}`, `Ήρθε από: ${clean(from)}${attachment ? ` · αρχείο: ${clean(attachment)}` : ''}`, ''];
  if (outcome === 'NO_ATTACHMENT') out.push('Η απάντηση δεν είχε συνημμένο PDF ή Excel. Ανοίξτε το email ή ζητήστε από τον προμηθευτή την καρτέλα ως αρχείο.');
  else if (outcome === 'UNREADABLE') out.push('Η καρτέλα ήρθε, αλλά δεν διαβάζεται αυτόματα (π.χ. σκαναρισμένη εικόνα). Στείλτε τη στον Claude για σύγκριση ή ζητήστε Excel/PDF με κείμενο.');
  else {
    const c = comparison;
    out.push(ok ? '✅ Η καρτέλα συμφωνεί με το MyWorkStation.' : '⚠️ Υπάρχουν διαφορές:');
    for (const x of c.missingInMws.slice(0, 20)) out.push(`   - Στην καρτέλα, λείπει από το MyWorkStation: ${clean(x.number || 'χωρίς αριθμό')} της ${d(x.date)} (${eur(x.gross)})`);
    for (const x of c.notInStatement.slice(0, 20)) out.push(`   - Στο MyWorkStation, όχι στην καρτέλα: ${clean(x.number)} της ${d(x.date)} (${eur(x.gross)})`);
    for (const x of c.amountDiffs.slice(0, 20)) out.push(`   - Διαφορά ποσού στο ${clean(x.number)}: καρτέλα ${eur(x.statementGross)}, MyWorkStation ${eur(x.mwsGross)}`);
    out.push('', `Πληρωμές του μήνα: καρτέλα ${eur(c.payments.statement)}, MyWorkStation ${eur(c.payments.mws)}${Math.abs(c.payments.difference) > AMOUNT_TOLERANCE ? ` (διαφορά ${eur(c.payments.difference)})` : ''}.`);
    if (c.balance.statement !== null) out.push(`Υπόλοιπο: καρτέλα ${eur(c.balance.statement)}${c.balance.mws !== null ? `, MyWorkStation ${eur(c.balance.mws)}${Math.abs(c.balance.difference) > AMOUNT_TOLERANCE ? ` (διαφορά ${eur(c.balance.difference)})` : ''}` : ''}.`);
    out.push(`Παραστατικά στην καρτέλα: ${c.statementDocuments} · συμφωνούν ${c.matched}.`);
  }
  out.push('', 'Τίποτα δεν άλλαξε αυτόματα. Για λεπτομέρειες ρωτήστε τον Claude: «Δείξε μου τις καρτέλες προμηθευτών του ' + clean(storeName) + '».');
  return {subject, text: out.join('\n')};
}

// ── Επεξεργασία μίας απάντησης ─────────────────────────────────────────────────────────────────────────────
async function mwsSide(db, {companyId, storeId, supplierId, month}) {
  const {from, to} = monthRange(month);
  const wFrom = new Date(from.getTime() - 120 * 86_400_000), wTo = new Date(to.getTime() + 45 * 86_400_000);
  const docs = await db.$queryRaw`SELECT "id","documentNumber","documentDate","documentType","totalGross" FROM "PurchaseDocument"
    WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "supplierId"=${supplierId} AND "status"='APPROVED' AND "documentDate">=${wFrom} AND "documentDate"<${wTo} LIMIT 3000`;
  const [pay] = await db.$queryRaw`SELECT COALESCE(SUM("amount"),0) AS "s" FROM "StoreTransaction" WHERE "companyId"=${companyId} AND "supplierId"=${supplierId}
    AND "type"='SUPPLIER_PAYMENT' AND "reversedAt" IS NULL AND "occurredAt">=${from} AND "occurredAt"<${to}`;
  const [bal] = await db.$queryRaw`SELECT
      COALESCE((SELECT SUM(CASE WHEN d."documentType"='CREDIT_NOTE' THEN -d."totalGross" ELSE d."totalGross" END) FROM "PurchaseDocument" d WHERE d."companyId"=${companyId} AND d."supplierId"=${supplierId} AND d."status"='APPROVED' AND d."documentDate"<${to}),0)
      -COALESCE((SELECT SUM(t."amount") FROM "StoreTransaction" t WHERE t."companyId"=${companyId} AND t."supplierId"=${supplierId} AND t."type"='SUPPLIER_PAYMENT' AND t."reversedAt" IS NULL AND t."occurredAt"<${to}),0) AS "b"`;
  return {mws: docs.map(d => ({id: d.id, number: d.documentNumber, date: d.documentDate, gross: Number(d.totalGross), credit: d.documentType === 'CREDIT_NOTE'})),
    mwsPayments: Number(pay?.s || 0), mwsBalance: bal ? Number(bal.b) : null};
}

export async function readStatementAttachment(attachments) {
  const pick = attachments.find(a => /\.(xlsx|xls|csv)$/i.test(a.filename) || /spreadsheet|excel|csv/.test(a.contentType))
    || attachments.find(a => /\.pdf$/i.test(a.filename) || a.contentType === 'application/pdf');
  if (!pick) return {outcome: 'NO_ATTACHMENT'};
  let lines = [];
  try {lines = /\.pdf$/i.test(pick.filename) || pick.contentType === 'application/pdf' ? await pdfLines(pick.data) : await spreadsheetLines(pick.data);} catch {lines = [];}
  const statement = parseStatement(lines);
  if (!statement.entries.some(e => e.kind !== 'OPENING')) return {outcome: 'UNREADABLE', attachment: pick.filename};
  return {outcome: 'COMPARED', attachment: pick.filename, statement};
}

export async function processReply(db, {request, message, uid, send}) {
  const parsed = parseMessage(message);
  const read = await readStatementAttachment(parsed.attachments);
  let comparison = null;
  if (read.outcome === 'COMPARED') comparison = compareStatement({statement: read.statement, month: request.month, ...(await mwsSide(db, request))});
  const id = randomUUID();
  await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
    VALUES (${id},${request.companyId},${request.storeId},NULL,'SYSTEM_SUPPLIER_STATEMENTS',${STATEMENT_RECEIVED},${JSON.stringify({token: request.token, uid, month: request.month,
      supplierId: request.supplierId, supplierName: request.supplierName, from: clean(parsed.from).slice(0, 200), attachment: read.attachment || null, outcome: read.outcome,
      ok: comparison ? statementOk(comparison) : null, comparison, emailStatus: 'ATTEMPTING'})}::jsonb)`;
  const recipients = await automationRecipients(db, {companyId: request.companyId, storeId: request.storeId});
  const mail = resultEmail({storeName: request.storeName, supplierName: request.supplierName, month: request.month, from: parsed.from, outcome: read.outcome, comparison, attachment: read.attachment});
  let accepted = 0;
  for (const to of recipients) {try {const x = await send({companyId: request.companyId, storeId: request.storeId, to, ...mail}); if (x?.accepted?.length) accepted++;} catch {/* ασαφές */}}
  await db.$executeRaw`UPDATE "StoreOperatorAudit" SET "details"="details"||jsonb_build_object('emailStatus',${!recipients.length ? 'RECIPIENT_UNAVAILABLE' : accepted === recipients.length ? 'ACCEPTED' : 'UNKNOWN'}::text) WHERE "id"=${id}`;
  return {outcome: read.outcome, ok: comparison ? statementOk(comparison) : null};
}

// Ανοιχτά αιτήματα (60 ημέρες) χωρίς απάντηση, για καταστήματα με το module.
export async function openRequests(db, {now = new Date(), moduleGate}) {
  const since = new Date(now.getTime() - 60 * 86_400_000);
  const rows = await db.$queryRaw`SELECT a."companyId",a."storeId",s."name" AS "storeName",a."createdAt",a."details"->>'token' AS "token",a."details"->>'month' AS "month",
      a."details"->>'supplierId' AS "supplierId",a."details"->>'supplierName' AS "supplierName",a."details"->>'to' AS "to"
    FROM "StoreOperatorAudit" a JOIN "Store" s ON s."id"=a."storeId"
    WHERE a."eventType"=${STATEMENT_REQUESTED} AND a."createdAt">=${since} AND a."details"->>'emailStatus' IN ('ACCEPTED','UNKNOWN')
      AND NOT EXISTS (SELECT 1 FROM "StoreOperatorAudit" r WHERE r."eventType"=${STATEMENT_RECEIVED} AND r."storeId"=a."storeId" AND r."details"->>'token'=a."details"->>'token')
    ORDER BY a."createdAt" LIMIT 2000`;
  if (!rows.length) return [];
  const on = await moduleGate.enabled([...new Set(rows.map(r => r.storeId))]);
  return rows.filter(r => on.has(r.storeId) && r.token);
}

export async function runStatementReplies(db, {send, moduleGate, config = imapConfig(), now = new Date(), imap = withImap}) {
  if (!config) return {skipped: 'IMAP_NOT_CONFIGURED'};
  const open = await openRequests(db, {now, moduleGate});
  if (!open.length) return {skipped: 'NO_OPEN_REQUESTS'};
  const byToken = new Map(open.map(r => [r.token, r]));
  const since = new Date(Math.min(...open.map(r => new Date(r.createdAt).getTime())) - 86_400_000);
  const done = [];
  await imap(config, async api => {
    const uids = (await api.searchSince(since)).slice(-500);
    for (let i = 0; i < uids.length; i += 100) for (const h of await api.headers(uids.slice(i, i + 100))) {
      const head = parseHeaders(headerText(h.header)), subject = decodeWords(head.subject || '');
      // 1) κωδικός στο θέμα· 2) αλλιώς (νέο email χωρίς τον κωδικό, π.χ. στη διεύθυνση του καταστήματος) ο αποστολέας είναι το email
      // του προμηθευτή στο οποίο στάλθηκε το ανοιχτό αίτημα.
      let token = subject.match(TOKEN_RE)?.[1];
      if (!token || !byToken.has(token)) {
        const sender = (decodeWords(head.from || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [''])[0].toLowerCase();
        token = sender ? [...byToken.values()].filter(r => String(r.to || '').toLowerCase() === sender).at(-1)?.token : null;
      }
      const request = token && byToken.get(token);
      if (!request) continue;
      byToken.delete(token);   // μία απάντηση ανά αίτημα (η πρώτη)
      const message = await api.message(h.uid);
      if (message && message.length <= 25 * 1024 * 1024) done.push({token, ...(await processReply(db, {request, message, uid: h.uid, send}))});
    }
  });
  return {processed: done.length, results: done};
}

export function createStatementRepliesScheduler({db, work, send, moduleGate, intervalMs = 30 * 60_000, now = () => new Date()}) {
  let timer = null, inflight = false;
  work.onStop(() => clearInterval(timer));
  async function sweep() {
    if (inflight || work.stopping) return;
    inflight = true;
    try {const r = await runStatementReplies(db, {send, moduleGate, now: now()}); if (r.processed) console.info('SUPPLIER_STATEMENT_REPLIES', r.processed);}
    catch (error) {console.error('SUPPLIER_STATEMENT_REPLIES_FAILED', error?.message || error);}
    finally {inflight = false;}
  }
  return {sweep, start() {
    if (timer || work.stopping) return;
    timer = setInterval(() => {if (!work.stopping && !inflight) work.track(sweep()).catch(() => console.error('SUPPLIER_STATEMENT_REPLIES_SWEEP_FAILED'));}, intervalMs);
    timer.unref?.();
  }};
}
