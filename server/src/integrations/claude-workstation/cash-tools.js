import {fail} from './errors.js';
import {claudeEnabledFor} from './module-gate.js';
import {machineFromReadings, handwrittenTickets, compareByUnitPrice, machineWindow} from '../../services/cash-ticket-machine.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_STORES = 20, MAX_DAYS = 62, MAX_PHOTOS = 8;
export const n2 = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100;
export const athensDay = value => value ? new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(value)) : null;
// Business day (owner rule 20/12/2026): a day starts with the first morning
// shift and ends with the night shift that closes the next morning, whether the
// store has 2 or 3 shifts, is 24h or closes. A shift belongs to the business day
// on which it OPENED; shifts opened before DAY_START_HOUR (after midnight) belong
// to the previous day.
export const DAY_START_HOUR = 4;
export const businessDay = value => value ? athensDay(Date.parse(new Date(value).toISOString()) - DAY_START_HOUR * 3_600_000) : null;
export const nextDay = day => new Date(Date.parse(day + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
export const athensTime = value => value ? new Intl.DateTimeFormat('el-GR', {timeZone: 'Europe/Athens', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false}).format(new Date(value)) : null;
const norm = text => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

export function only(obj, keys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
}
export function period(args) {
  if (typeof args.from !== 'string' || typeof args.to !== 'string' || !DATE.test(args.from) || !DATE.test(args.to) || args.from > args.to) fail('MWS_INVALID_ARGUMENTS', 422);
  const days = (Date.parse(args.to + 'T00:00:00Z') - Date.parse(args.from + 'T00:00:00Z')) / 86_400_000 + 1;
  if (!Number.isFinite(days) || days > MAX_DAYS) fail('MWS_INVALID_ARGUMENTS', 422);
  return {from: args.from, to: args.to};
}
export const storeSelector = {
  storeId: {type: 'string', description: 'Ένα κατάστημα'},
  storeIds: {type: 'array', items: {type: 'string'}, maxItems: MAX_STORES, description: 'Πολλά καταστήματα'},
  all: {type: 'boolean', description: 'true = όλα τα επιτρεπτά καταστήματα'},
};
export const periodSchema = {from: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Από (ώρα Ελλάδας)'}, to: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Έως (ώρα Ελλάδας)'}};

export async function call(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

async function allowedStores(grant, ctx) {
  const list = await allowedStoresAll(grant, ctx);
  const on = await claudeEnabledFor(grant, ctx, list.map(s => s.storeId));
  const open = on ? list.filter(s => on.has(s.storeId)) : list;
  // «Όλα τα καταστήματα»: μόνο όσα έχουν ανοιχτές τις αναφορές.
  if (!ctx.controls || grant.kind === 'SUPER_ADMIN') return open;
  const allowed = await ctx.controls.permissions(open.map(s => s.storeId));
  return open.filter(s => allowed.get(s.storeId)?.has('REPORTS'));
}
async function allowedStoresAll(grant, ctx) {
  if (grant.kind === 'SUPER_ADMIN') return (await ctx.platform.listStores()).map(s => ({storeId: s.storeId, name: s.storeName, company: s.companyName}));
  if (grant.kind === 'STAFF') {
    const me = await ctx.native(grant, {method: 'GET', path: '/api/backoffice-staff/me'});
    if (!me.ok) fail('MWS_NATIVE_UNAVAILABLE', 503);
    return (me.data?.stores || []).map(s => ({storeId: s.id, name: s.name}));
  }
  const r = await ctx.native(grant, {method: 'GET', path: '/api/stores'});
  if (!r.ok) fail('MWS_NATIVE_UNAVAILABLE', 503);
  return (Array.isArray(r.data) ? r.data : []).filter(s => s.active !== false).map(s => ({storeId: s.id, name: s.name}));
}

// storeId | storeIds[] | all:true. Unknown ids are rejected by the native route.
export async function resolveStores(grant, ctx, args) {
  const picked = [args.storeId !== undefined, args.storeIds !== undefined, args.all === true].filter(Boolean).length;
  if (picked !== 1) fail('MWS_INVALID_ARGUMENTS', 422);
  if (args.all === true) {
    const stores = await allowedStores(grant, ctx);
    if (stores.length > MAX_STORES) fail('MWS_TOO_MANY_STORES', 422);
    return stores;
  }
  const ids = args.storeId !== undefined ? [args.storeId] : args.storeIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_STORES || ids.some(id => typeof id !== 'string' || !ID.test(id)) || new Set(ids).size !== ids.length) fail('MWS_INVALID_ARGUMENTS', 422);
  return ids.map(storeId => ({storeId, name: null}));
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {
    while (next < items.length) {const i = next++; out[i] = await fn(items[i], i);}
  }));
  return out;
}

const failure = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Δεν υπάρχει δικαίωμα για αυτό το κατάστημα ή το module Ελέγχου ταμείων δεν είναι ενεργό.'
  : r.status === 404 ? 'Δεν βρέθηκε το κατάστημα.' : 'Το MyWorkStation δεν επέστρεψε στοιχεία.', ...(r.message ? {nativeMessage: r.message} : {})});

function shiftRow(s) {
  const awaiting = s.closeReconciliationStatus === 'AWAITING_COUNT';
  const cardSales = n2(s.cardSales), eftpos = awaiting ? null : n2(s.eftposTotal);
  return {sessionId: s.id, terminalPos: s.terminalPos ?? null, shiftLabel: s.shiftLabel ?? null, status: s.status ?? 'CLOSED',
    operator: s.openedByName ?? null, closedBy: s.closedByName ?? null,
    openedAt: athensTime(s.openedAt), closedAt: athensTime(s.closedAt), cashDay: businessDay(s.openedAt), closeDay: athensDay(s.closedAt), openDay: athensDay(s.openedAt),
    openedAtIso: s.openedAt ? new Date(s.openedAt).toISOString() : null, closedAtIso: s.closedAt ? new Date(s.closedAt).toISOString() : null,
    opening: {drawer: n2(s.openingDrawer), custody: n2(s.openingCustody), coins: n2(s.openingCoins), safe: n2(s.openingSafe),
      operational: n2(s.openingOperational), expectedFromPrevious: n2(s.expectedOpeningOperational), openingVariance: n2(s.openingVariance)},
    closing: {drawer: n2(s.closingDrawer), custody: n2(s.closingCustody), coins: n2(s.closingCoins), safe: n2(s.closingSafe),
      expectedOperational: n2(s.expectedOperational), actualOperational: n2(s.actualOperational), nextOpeningTotal: n2(s.nextOpeningTotal)},
    cashSales: n2(s.cashSales), cardSales, expenses: n2(s.expenses), eftposTotal: eftpos,
    cashVariance: awaiting ? null : n2(s.effectiveVariance ?? s.variance),
    // Positive = EFTPOS above POS card sales; negative = card shortage.
    cardDifference: awaiting || eftpos === null || cardSales === null ? null : n2(eftpos - cardSales),
    awaitingCount: awaiting, delivery: s.delivery === true,
    notes: [s.openingNote, s.closingNote].filter(Boolean)};
}

// Reads one extra calendar day so the night shift that closes the next morning
// is included, then keeps only shifts whose BUSINESS day is inside the period.
export async function readShifts(grant, ctx, store, p) {
  const today = athensDay(new Date()), readTo = p.to < today ? nextDay(p.to) : p.to, q = {from: p.from, to: readTo};
  const r = grant.kind === 'STAFF'
    ? await call(grant, ctx, store.storeId, {method: 'GET', path: `/api/backoffice-staff/passive/stores/${encodeURIComponent(store.storeId)}/cash-daily-summary`, query: q, maxBytes: 4 << 20})
    : await call(grant, ctx, store.storeId, {method: 'GET', path: `/api/cash/stores/${encodeURIComponent(store.storeId)}/daily-summary`,
      query: {period: 'CUSTOM', date: readTo, from: p.from, to: readTo}, maxBytes: 8 << 20});
  if (!r.ok) return {store, ok: false, failure: failure(r)};
  const d = r.data || {};
  const shifts = (d.sessions || []).map(shiftRow).filter(s => s.cashDay && s.cashDay >= p.from && s.cashDay <= p.to)
    .sort((a, b) => String(a.openedAtIso).localeCompare(String(b.openedAtIso)));
  return {store: {storeId: store.storeId, name: d.store?.name || store.name}, ok: true, data: d, shifts, partial: grant.kind === 'STAFF'};
}

// Exact time window covered by the given shifts (first opening to last closing).
export function shiftWindow(shifts) {
  const opened = shifts.map(s => s.openedAtIso).filter(Boolean).sort(), closed = shifts.map(s => s.closedAtIso).filter(Boolean).sort();
  return opened.length && closed.length ? {from: opened[0], to: closed[closed.length - 1]} : null;
}

function issueCounts(issues) {
  const out = {};
  for (const i of Array.isArray(issues) ? issues : []) out[i?.code || 'OTHER'] = (out[i?.code || 'OTHER'] || 0) + 1;
  return out;
}

// The native window reads one extra day for the night shift; keep the register days (Z) that opened inside the period.
export function receiptNumbering(source, p) {
  if (!source?.available) return null;
  const days = source.days.filter(d => {const day = athensDay(d.firstAt); return day >= p.from && day <= p.to;});
  return {days, missing: days.reduce((sum, d) => sum + d.missing, 0)};
}

function summarize(shifts) {
  const t = {shifts: shifts.length, cashSales: 0, cardSales: 0, expenses: 0, surplus: 0, shortage: 0, cardDifference: 0, awaiting: 0};
  for (const s of shifts) {
    t.cashSales += s.cashSales || 0; t.cardSales += s.cardSales || 0; t.expenses += s.expenses || 0;
    if (s.awaitingCount) t.awaiting += 1;
    if (s.cashVariance > 0) t.surplus += s.cashVariance; else if (s.cashVariance < 0) t.shortage += s.cashVariance;
    t.cardDifference += s.cardDifference || 0;
  }
  t.turnover = t.cashSales + t.cardSales;
  for (const k of ['turnover', 'cashSales', 'cardSales', 'expenses', 'surplus', 'shortage', 'cardDifference']) t[k] = n2(t[k]);
  t.net = n2(t.surplus + t.shortage);
  return t;
}

// Same person when they share a name token of 3+ letters (accent/case-insensitive,
// any order): "ΤΣΙΤΣΙΚΑ ΕΛΕΝΗ" = "Ελένη Τσιτσίκα", "ΘΕΟΦΙΛΟΣ" = "Θεόφιλος".
export function sameOperator(a, b) {
  const ta = norm(a).split(/[^A-ZΑ-Ω0-9]+/).filter(t => t.length >= 3), tb = new Set(norm(b).split(/[^A-ZΑ-Ω0-9]+/).filter(t => t.length >= 3));
  return ta.some(t => tb.has(t));
}

// Paper sheet arithmetic: storage + coins + drawer must equal "Άφησα".
const LABELS = {custody: ['ΦΥΛΑΞΗ'], coins: ['ΚΕΡΜΑΤ'], drawer: ['ΣΥΡΤΑΡ'], left: ['ΑΦΗΣΑ', 'ΑΦΗΝΩ', 'ΣΥΝΟΛΟ ΑΦΗΣ']};
const amountOf = text => {
  const m = String(text || '').replace(/\s|€/g, '').match(/-?[\d.,]*\d/);
  if (!m) return null;
  let v = m[0];
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if ((v.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(v)) v = v.replace(/\./g, '');
  const x = Number(v); return Number.isFinite(x) ? x : null;
};
export function paperArithmetic(lines = []) {
  const found = {};
  for (const line of lines) {
    const label = norm(line.label);
    for (const [key, words] of Object.entries(LABELS)) if (found[key] === undefined && words.some(w => label.includes(w))) found[key] = amountOf(line.amountText);
  }
  if ([found.custody, found.coins, found.drawer, found.left].some(v => v === null || v === undefined)) return null;
  const sum = n2(found.custody + found.coins + found.drawer);
  return {custody: found.custody, coins: found.coins, drawer: found.drawer, left: found.left, sum, difference: n2(found.left - sum), ok: Math.abs(found.left - sum) < 0.01};
}

async function readPapers(grant, ctx, storeId, cashDay, {images = false} = {}) {
  const r = await call(grant, ctx, storeId, {method: 'GET', path: `/api/cash-papers/stores/${encodeURIComponent(storeId)}/pos-submission`, query: {cashDay}, maxBytes: 30 << 20});
  if (!r.ok) return {ok: false, failure: r.status === 404 ? {ok: false, status: 404, reason: 'Τα χειρόγραφα ημέρας δεν είναι ενεργά σε αυτό το κατάστημα.'} : failure(r)};
  const photos = (r.data?.photos || []).map(p => {
    const result = p.reading?.extraction || null;
    const lines = Array.isArray(result?.lines) ? result.lines : [];
    return {messageId: p.messageId ?? null, checksum: p.checksum ?? null, filename: p.filename ?? null,
      uploadedAt: athensTime(p.uploadedAt), readingStatus: p.reading?.status ?? null, readBy: p.reading?.actorName || null, readAt: athensTime(p.reading?.readAt),
      reading: result ? {operator: result.operatorText ?? null, shift: result.shiftText ?? null, date: result.documentDate ?? result.dateText ?? null,
        lines: lines.map(l => ({kind: l.kind, label: l.label, amount: amountOf(l.amountText), amountText: l.amountText ?? null, ...(l.quantityText ? {quantityText: l.quantityText} : {}), ...(l.timeText ? {timeText: l.timeText} : {}), uncertain: l.uncertain === true})),
        notes: result.notes || [], arithmetic: paperArithmetic(lines)} : null,
      ...(images ? {data: p.data, mimeType: p.mimeType || 'image/jpeg'} : {})};
  });
  return {ok: true, cashDay, photos};
}

const prevDay = day => new Date(Date.parse(day + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
const eur = c => n2(c / 100);
const isoLocal = iso => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false}).format(new Date(iso)).replace(' ', 'T');
export async function ticketChecks(grant, ctx, store, days, papers, shifts, findings) {
  const out = {};
  if (!days.length) return out;
  let previousCloses = [];
  const before = await readPapers(grant, ctx, store.storeId, prevDay(days[0]));
  if (before.ok) previousCloses = machineFromReadings(before.photos.map(p => p.reading).filter(Boolean)).closes;
  for (const day of days) {
    const info = papers[day];
    if (!info?.available) continue;
    const machine = machineFromReadings(info.readings), hand = handwrittenTickets(info.readings);
    const close = machine.closes[machine.closes.length - 1], win = close ? machineWindow(machine, previousCloses) : null;
    previousCloses = [...previousCloses, ...machine.closes];
    let source = null, window = null, expectedCents = null;
    if (close && win) {source = 'MACHINE'; window = win; expectedCents = close.amountCents;}
    else if (hand.length === 1 && !hand[0].uncertain) {
      const w = shiftWindow(shifts.filter(s => s.cashDay === day));
      if (w) {source = 'HANDWRITTEN'; window = {from: isoLocal(w.from), to: isoLocal(w.to), exact: false}; expectedCents = hand[0].amountCents;}
    }
    if (close && !win) findings.push({rule: 'TICKET_MACHINE_WINDOW_UNKNOWN', cashDay: day, message: 'Υπάρχει απόδειξη ημερήσιου κλεισίματος ΟΑΣΑ, αλλά όχι το προηγούμενο κλείσιμο ή απόδειξη λήξης εργασίας· δεν ορίζεται το διάστημα σύγκρισης.'});
    if (hand.length > 1) findings.push({rule: 'TICKET_PAPER_AMBIGUOUS', cashDay: day, amounts: hand.map(h => eur(h.amountCents)), message: 'Περισσότερες από μία γραμμές «ΕΙΣΙΤΗΡΙΑ» στο χειρόγραφο.'});
    if (!source) continue;
    const r = await call(grant, ctx, store.storeId, {method: 'GET', path: `/api/ticket-ledger/stores/${encodeURIComponent(store.storeId)}/fare-sales`, query: {from: window.from, to: window.to}});
    if (!r.ok) {out[day] = {source, available: false, reason: r.status === 403 ? 'Χωρίς δικαίωμα ή ανενεργές Πληρωμές.' : 'Οι πωλήσεις εισιτηρίων δεν διαβάστηκαν.'}; continue;}
    const pos = (r.data?.fares || []).map(f => {const qty = Number(f.quantity) || 0, amountCents = Math.round(Number(f.amount || 0) * 100); return {name: f.name, qty, amountCents, unitCents: qty ? Math.round(amountCents / qty) : null};});
    const posCents = pos.reduce((a, p) => a + p.amountCents, 0), diffCents = expectedCents - posCents;
    const detailCents = machine.items.reduce((a, i) => a + i.amountCents, 0);
    const byPrice = source === 'MACHINE' && machine.items.length && detailCents === expectedCents ? compareByUnitPrice(machine.items, pos) : null;
    const handCents = hand.length === 1 ? hand[0].amountCents : null;
    out[day] = {source, window, machineTotal: eur(expectedCents), machineCount: source === 'MACHINE' ? close.count : null, posTotal: eur(posCents), difference: eur(diffCents),
      ...(handCents !== null ? {handwritten: eur(handCents)} : {}),
      pos: pos.map(p => ({name: p.name, quantity: p.qty, amount: eur(p.amountCents)})),
      ...(byPrice ? {byUnitPrice: byPrice.map(b => ({unitPrice: eur(b.unitCents), machine: b.machineQty, pos: b.posQty, missingOnPos: b.missingOnPos, machineNames: b.machineNames, posNames: b.posNames}))} : {}),
      ...(source === 'MACHINE' && machine.items.length && detailCents !== expectedCents ? {detailNote: 'Οι αποδείξεις λήξης εργασίας που ανέβηκαν δεν καλύπτουν όλο το ημερήσιο κλείσιμο· η σύγκριση ανά είδος παραλείπεται.'} : {})};
    if (Math.abs(diffCents) > 0) findings.push({rule: 'TICKET_MACHINE_DIFFERENCE', cashDay: day, source, machine: eur(expectedCents), pos: eur(posCents), amount: eur(diffCents),
      ...(byPrice ? {missing: byPrice.filter(b => b.missingOnPos).map(b => ({unitPrice: eur(b.unitCents), quantity: b.missingOnPos, names: b.machineNames}))} : {}),
      message: diffCents > 0 ? 'Το μηχάνημα έβγαλε περισσότερα εισιτήρια από όσα χτυπήθηκαν στο POS.' : 'Στο POS χτυπήθηκαν περισσότερα εισιτήρια από όσα έβγαλε το μηχάνημα.'});
    if (source === 'MACHINE' && handCents !== null && handCents !== expectedCents) findings.push({rule: 'TICKET_PAPER_VS_MACHINE', cashDay: day, handwritten: eur(handCents), machine: eur(expectedCents), message: 'Το «ΕΙΣΙΤΗΡΙΑ» του χειρογράφου δεν συμφωνεί με την απόδειξη κλεισίματος του μηχανήματος.'});
  }
  return out;
}

async function toImageContent(photo) {
  if (typeof photo.data !== 'string' || !photo.data) return null;
  try {
    const {default: sharp} = await import('sharp');
    const out = await sharp(Buffer.from(photo.data, 'base64'), {failOn: 'none'}).rotate()
      .resize({width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true}).jpeg({quality: 78}).toBuffer();
    return {type: 'image', data: out.toString('base64'), mimeType: 'image/jpeg'};
  } catch {return null;}
}

// Same-day surplus/shortage pairs whose absolute amounts differ by <=10% are
// treated as a counting error between shifts (owner rule 19/12/2026).
export function countingErrorPairs(shifts) {
  const pairs = [], used = new Set();
  const byDay = new Map();
  for (const s of shifts) if (s.cashVariance && Math.abs(s.cashVariance) > 0.009 && s.cashDay) (byDay.get(s.cashDay) || byDay.set(s.cashDay, []).get(s.cashDay)).push(s);
  for (const [day, rows] of byDay) {
    const plus = rows.filter(s => s.cashVariance > 0), minus = rows.filter(s => s.cashVariance < 0);
    for (const a of plus) for (const b of minus) {
      if (used.has(a.sessionId) || used.has(b.sessionId)) continue;
      const big = Math.max(a.cashVariance, -b.cashVariance), gap = Math.abs(a.cashVariance + b.cashVariance);
      if (gap <= big * 0.10 + 1e-9) {used.add(a.sessionId); used.add(b.sessionId);
        pairs.push({cashDay: day, surplus: {sessionId: a.sessionId, operator: a.operator, amount: a.cashVariance}, shortage: {sessionId: b.sessionId, operator: b.operator, amount: b.cashVariance}, net: n2(a.cashVariance + b.cashVariance)});}
    }
  }
  return pairs;
}

export const cashTools = [
  {name: 'mws_cash_shifts', title: 'Βάρδιες ταμείου', readOnly: true,
    description: 'Κλειστές βάρδιες ταμείου ανά εργάσιμη μέρα (από την πρώτη πρωινή βάρδια έως το κλείσιμο της νυχτερινής το επόμενο πρωί) για ένα, πολλά ή όλα τα καταστήματα: άνοιγμα/κλείσιμο, χειριστής, φύλαξη/κέρματα/συρτάρι/χρηματοκιβώτιο, μετρητά, κάρτα, έξοδα, αναμενόμενο/πραγματικό, διαφορά μετρητών, EFTPOS και διαφορά κάρτας (αρνητική = έλλειμμα), διαφορά έναρξης, σημειώσεις, ειδοποιήσεις. Το Προσωπικό βλέπει τα πεδία που επιτρέπει το δικαίωμά του. Έως 62 ημέρες.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to']);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      const results = await mapLimit(stores, 3, s => readShifts(grant, ctx, s, p));
      return {ok: true, from: p.from, to: p.to, timeZone: 'Europe/Athens', stores: results.map(r => r.ok
        ? {store: r.store, totals: summarize(r.shifts), shifts: r.shifts, alerts: r.data.alerts || [], expenseChecks: (r.data.expenseChecks || []).map(e => ({transactionId: e.id, sessionId: e.sessionId, status: e.status, amount: n2(e.amount), difference: n2(e.difference), supplier: e.supplierName ?? null})), ...(r.partial ? {note: 'Περιορισμένα πεδία Προσωπικού.'} : {})}
        : {store: r.store, ...r.failure})};
    }},
  {name: 'mws_cash_paper_sheets', title: 'Χειρόγραφα ημέρας', readOnly: true,
    description: 'Οι φωτογραφίες των χειρογράφων ταμείου μιας ημέρας (Ιδιοκτήτης/Super Admin), σμικρυμένες έως 1800px με σωστό προσανατολισμό, με το πότε ανέβηκαν, ποιος ζήτησε την ανάγνωση και την ήδη αποθηκευμένη ανάγνωση (γραμμές, ποσά, έλεγχος πρόσθεσης φύλαξη+κέρματα+συρτάρι=Άφησα). Έως 8 φωτογραφίες.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'cashDay'],
      properties: {storeId: {type: 'string'}, cashDay: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'}, images: {type: 'boolean', description: 'false = μόνο αναγνώσεις, χωρίς εικόνες'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'cashDay', 'images']);
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId) || typeof args.cashDay !== 'string' || !DATE.test(args.cashDay)) fail('MWS_INVALID_ARGUMENTS', 422);
      const images = args.images !== false;
      const r = await readPapers(grant, ctx, args.storeId, args.cashDay, {images});
      if (!r.ok) return r.failure;
      const shown = r.photos.slice(0, MAX_PHOTOS), content = [];
      if (images) for (const p of shown) {const img = await toImageContent(p); if (img) content.push(img);}
      return {ok: true, storeId: args.storeId, cashDay: args.cashDay, count: r.photos.length, shown: shown.length,
        photos: shown.map(({data, mimeType, ...rest}) => rest), ...(content.length ? {_content: content} : {})};
    }},
  {name: 'mws_cash_reconciliation', title: 'Συμφωνία ταμείων', readOnly: true,
    description: 'Εισιτήρια ΟΑΣΑ ανά ημέρα (tickets): απόδειξη κλεισίματος μηχανήματος ή «ΕΙΣΙΤΗΡΙΑ» χειρογράφου vs POS, και ανά τιμή μονάδας. Έτοιμη συμφωνία ανά βάρδια, χειριστή, εργάσιμη μέρα (από την πρώτη πρωινή βάρδια έως το κλείσιμο της νυχτερινής το επόμενο πρωί) και περίοδο: σύστημα (μετρητά/κάρτα/έξοδα) vs EFTPOS vs χειρόγραφο. Κανόνες: πλεόνασμα και έλλειμμα της ίδιας μέρας με διαφορά έως 10% = λάθος μέτρησης· η έναρξη πρέπει να ισούται με το κλείσιμο της προηγούμενης· λάθη πρόσθεσης στο χειρόγραφο· πωλήσεις με λογαριασμό χειριστή που δεν είχε βάρδια· χειρόγραφα που λείπουν· καταστήματα χωρίς βάρδιες. Έως 31 ημέρες.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['from', 'to'], properties: {...storeSelector, ...periodSchema}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'storeIds', 'all', 'from', 'to']);
      const p = period(args), stores = await resolveStores(grant, ctx, args);
      if ((Date.parse(p.to) - Date.parse(p.from)) / 86_400_000 + 1 > 31) fail('MWS_INVALID_ARGUMENTS', 422);
      const out = await mapLimit(stores, 2, async store => {
        const r = await readShifts(grant, ctx, store, p);
        if (!r.ok) return {store: r.store, ...r.failure};
        const shifts = r.shifts, days = [...new Set(shifts.map(s => s.cashDay).filter(Boolean))].sort(), findings = [];
        if (!shifts.length) findings.push({rule: 'NO_SHIFTS', message: 'Καμία κλειστή βάρδια στην περίοδο.'});
        for (const s of shifts) {
          if (s.opening.openingVariance && Math.abs(s.opening.openingVariance) > 0.009) findings.push({rule: 'OPENING_CONTINUITY', sessionId: s.sessionId, operator: s.operator, amount: s.opening.openingVariance, message: 'Η έναρξη δεν ισούται με το κλείσιμο της προηγούμενης βάρδιας· η διαφορά λογίζεται σε αυτή τη βάρδια.'});
          if (s.cardDifference && Math.abs(s.cardDifference) > 0.009) findings.push({rule: 'CARD_DIFFERENCE', sessionId: s.sessionId, operator: s.operator, amount: s.cardDifference});
          if (s.awaitingCount) findings.push({rule: 'AWAITING_COUNT', sessionId: s.sessionId, operator: s.operator});
        }
        const numbering = receiptNumbering(r.data.receiptNumbering, p);
        for (const day of numbering?.days || []) for (const gap of day.gaps) findings.push({rule: 'RECEIPT_NUMBER_GAP', dayId: day.dayId, ...gap, message: 'Αριθμοί απόδειξης της ταμειακής που δεν πέρασαν από το POS (ακύρωση κάρτας ή απόδειξη απευθείας στην ταμειακή). Σύγκρινε με το Ζ.'});
        const pairs = countingErrorPairs(shifts);
        for (const pair of pairs) findings.push({rule: 'COUNTING_ERROR_PAIR', ...pair, message: 'Πλεόνασμα και έλλειμμα ίδιας μέρας με διαφορά έως 10%: πιθανό λάθος μέτρησης.'});
        // Sales under an operator account that had no shift that day.
        const operatorsByDay = {};
        for (const day of days) {
          const dayShifts = shifts.filter(s => s.cashDay === day), w = shiftWindow(dayShifts);
          if (!w) {operatorsByDay[day] = null; continue;}
          const a = await call(grant, ctx, store.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', query: {storeId: store.storeId, from: w.from, to: w.to}});
          if (!a.ok) {operatorsByDay[day] = null; continue;}
          const shiftOps = dayShifts.flatMap(s => [s.operator, s.closedBy]).filter(Boolean);
          const employees = (a.data?.employees || []).map(e => ({employee: e.employee, sales: e.sales, revenue: n2(e.revenue)}));
          operatorsByDay[day] = employees;
          for (const e of employees) {
            if (!e.employee || norm(e.employee) === norm('Χωρίς εργαζόμενο')) continue;
            if (!shiftOps.some(op => sameOperator(op, e.employee)))
              findings.push({rule: 'SALES_UNDER_OTHER_OPERATOR', cashDay: day, posAccount: e.employee, sales: e.sales, revenue: e.revenue, shiftOperators: [...new Set(dayShifts.map(s => s.operator))], message: 'Πωλήσεις με λογαριασμό POS χειριστή που δεν είχε βάρδια εκείνη τη μέρα. Έλεγξε αν χτυπήθηκαν με άλλο λογαριασμό ή αν η καρτέλα εργαζομένου μετονομάστηκε χωρίς να ενημερωθεί το όνομα χειριστή (βλ. #4812).'});
          }
        }
        // Paper sheets (owner/super admin only; native decides).
        const papers = {};
        if (grant.kind !== 'STAFF') for (const day of days) {
          const pr = await readPapers(grant, ctx, store.storeId, day);
          if (!pr.ok) {papers[day] = {available: false, reason: pr.failure.reason}; if (pr.failure.status === 404) break; continue;}
          papers[day] = {available: true, photos: pr.photos.length, readings: pr.photos.map(ph => ph.reading).filter(Boolean)};
          if (!pr.photos.length) findings.push({rule: 'PAPER_MISSING', cashDay: day, message: 'Δεν ανέβηκαν χειρόγραφα για ημέρα με κλειστές βάρδιες.'});
          for (const ph of pr.photos) if (ph.reading?.arithmetic && !ph.reading.arithmetic.ok)
            findings.push({rule: 'PAPER_ARITHMETIC', cashDay: day, operator: ph.reading.operator, ...ph.reading.arithmetic, message: 'Λάθος πρόσθεσης στο χειρόγραφο (φύλαξη + κέρματα + συρτάρι ≠ Άφησα).'});
        }
        // Εισιτήρια ΟΑΣΑ (24/12/2026): μηχάνημα (απόδειξη ημερήσιου κλεισίματος) ή, χωρίς αυτήν,
        // το «ΕΙΣΙΤΗΡΙΑ» του χειρογράφου, έναντι των πωλήσεων εισιτηρίων του POS στο ίδιο διάστημα.
        const tickets = grant.kind === 'STAFF' ? {} : await ticketChecks(grant, ctx, store, days, papers, shifts, findings);
        const byOperator = {};
        for (const s of shifts) {const k = s.operator || '—'; const o = byOperator[k] || (byOperator[k] = {operator: k, shifts: 0, cashVariance: 0, cardDifference: 0});
          o.shifts += 1; o.cashVariance = n2(o.cashVariance + (s.cashVariance || 0)); o.cardDifference = n2(o.cardDifference + (s.cardDifference || 0));}
        const byDay = days.map(day => ({cashDay: day, ...summarize(shifts.filter(s => s.cashDay === day))}));
        return {store: r.store, totals: summarize(shifts), byDay, byOperator: Object.values(byOperator),
          shifts: shifts.map(s => ({sessionId: s.sessionId, cashDay: s.cashDay, terminalPos: s.terminalPos, operator: s.operator, openedAt: s.openedAt, closedAt: s.closedAt,
            cashSales: s.cashSales, cardSales: s.cardSales, eftposTotal: s.eftposTotal, expenses: s.expenses, cashVariance: s.cashVariance, cardDifference: s.cardDifference, openingVariance: s.opening.openingVariance})),
          findings, papers, ...(Object.keys(tickets).length ? {tickets} : {}), posAccounts: operatorsByDay, businessDay: {rule: 'Η μέρα ξεκινάει με την πρώτη πρωινή βάρδια και κλείνει με τη νυχτερινή που κλείνει το επόμενο πρωί.', window: shiftWindow(shifts)},
          ...(numbering ? {receiptNumbering: numbering} : {}),
          nativeStatus: r.data.status ?? null, nativeIssues: issueCounts(r.data.reconciliation?.issues), nativeIssuesNote: 'Μετρήσεις της native σύνοψης για το διάστημα ανάγνωσης (έως το πρωί της επόμενης μέρας).'};
      });
      return {ok: true, from: p.from, to: p.to, timeZone: 'Europe/Athens', stores: out,
        note: 'Τα πεδία χειρογράφου προέρχονται από την αποθηκευμένη ανάγνωση. Για αμφίβολα σημεία δες τις φωτογραφίες με mws_cash_paper_sheets.'};
    }},
];
