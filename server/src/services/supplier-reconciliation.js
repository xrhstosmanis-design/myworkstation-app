// 26/12/2026 — Έλεγχος προμηθευτών ανά μήνα (αυτοματισμός Claude, απόφαση ιδιοκτήτη MyWorkStation).
// Για ένα κατάστημα και έναν μήνα συγκρίνει τα παραστατικά του MyWorkStation (εγκεκριμένα αγορών/εξόδων) με τα
// εισερχόμενα του myDATA και δίνει ανά προμηθευτή: τι λείπει από το MyWorkStation, τι δεν υπάρχει στο myDATA,
// διαφορές ποσού, πληρωμές του μήνα και υπόλοιπο. Μόνο ανάγνωση· βάση για το μηνιαίο αίτημα καρτέλας πελάτη.
// Η ημερομηνία καταχώρισης στο MyWorkStation μπορεί να είναι μεταγενέστερη από την έκδοση (π.χ. τιμολόγιο Οκτωβρίου
// οριστικοποιημένο τον Δεκέμβριο), γι' αυτό η αντιστοίχιση ψάχνει σε ευρύτερο διάστημα από τον μήνα.

export const AMOUNT_TOLERANCE = 0.05;
const MATCH_DAYS = 10, WINDOW_BEFORE_DAYS = 120, WINDOW_AFTER_DAYS = 45;
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
const digits = v => String(v ?? '').replace(/[^0-9]/g, '');
const lastNumber = v => {const m = String(v ?? '').match(/([0-9]+)[^0-9]*$/); return m ? (m[1].replace(/^0+/, '') || '0') : '';};
const day = d => {const x = d instanceof Date ? d : new Date(d); return Number.isFinite(x.getTime()) ? x : null;};
const days = (a, b) => Math.abs(day(a) - day(b)) / 86_400_000;

// Ίδιο παραστατικό αν: ρητός σύνδεσμος, ή ίδιος ΑΦΜ και ίδιος αριθμός (ή ο ένας τελειώνει με τον άλλον, ≥3 ψηφία),
// ή ίδιος ΑΦΜ / χωρίς προμηθευτή στο MyWorkStation, ίδιο ποσό και ημερομηνία έως 10 ημέρες.
export function sameNumber(a, b) {
  const x = lastNumber(a), y = lastNumber(b), dx = digits(a).replace(/^0+/, ''), dy = digits(b).replace(/^0+/, '');
  if (!x || !y) return false;
  if (x === y) return true;
  const [s, l] = dx.length <= dy.length ? [dx, dy] : [dy, dx];
  return s.length >= 3 && l.endsWith(s);
}

export function matchDocuments(mydata, mws) {
  const usedM = new Set(), usedD = new Set(), pairs = [];
  const take = (m, d, how) => {usedM.add(m.id); usedD.add(d.id); pairs.push({m, d, how});};
  const byId = new Map(mws.map(d => [d.id, d]));
  for (const m of mydata) {const d = byId.get(m.linkedDocumentId); if (d && !usedD.has(d.id)) take(m, d, 'LINK');}
  for (const m of mydata) {
    if (usedM.has(m.id)) continue;
    const d = mws.find(x => !usedD.has(x.id) && x.vat && x.vat === m.vat && sameNumber(x.number, m.number));
    if (d) take(m, d, 'NUMBER');
  }
  for (const m of mydata) {
    if (usedM.has(m.id)) continue;
    const d = mws.find(x => !usedD.has(x.id) && (!x.vat || x.vat === m.vat) && Math.abs(r2(x.gross) - r2(m.gross)) <= AMOUNT_TOLERANCE
      && day(x.date) && day(m.date) && days(x.date, m.date) <= MATCH_DAYS);
    if (d) take(m, d, 'AMOUNT_DATE');
  }
  return {pairs, unmatchedMydata: mydata.filter(m => !usedM.has(m.id)), unmatchedMws: mws.filter(d => !usedD.has(d.id))};
}

// Μήνας σε ώρα Ελλάδας: [αρχή, αρχή επόμενου).
export function monthRange(month) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw Object.assign(new Error('Μη έγκυρος μήνας (YYYY-MM).'), {status: 400});
  const [y, m] = month.split('-').map(Number);
  const fmt = new Intl.DateTimeFormat('en-GB', {timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false});
  const athens = (yy, mm) => {
    const utc = Date.UTC(yy, mm - 1, 1), p = Object.fromEntries(fmt.formatToParts(new Date(utc)).map(x => [x.type, x.value]));
    const off = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour) % 24, Number(p.minute)) - utc;
    return new Date(utc - off);
  };
  return {from: athens(y, m), to: m === 12 ? athens(y + 1, 1) : athens(y, m + 1)};
}

export function reconcileMonth({mydata, mws, from, to, suppliers = []}) {
  const inMonth = d => {const x = day(d); return x && x >= from && x < to;};
  const {pairs, unmatchedMydata, unmatchedMws} = matchDocuments(mydata, mws);
  const nameByVat = new Map(suppliers.filter(s => s.vat).map(s => [s.vat, s]));
  const groups = new Map();
  const group = (vat, supplierId, name) => {
    const key = vat || (supplierId ? 'S:' + supplierId : 'NONE');
    if (!groups.has(key)) {const s = vat ? nameByVat.get(vat) : null;
      groups.set(key, {vat: vat || null, supplierId: supplierId || s?.id || null, supplierName: name || s?.name || (vat ? 'ΑΦΜ ' + vat : 'Χωρίς προμηθευτή'),
        mydataCount: 0, mydataGross: 0, mwsCount: 0, mwsGross: 0, missingInMws: [], notInMydata: [], amountDiffs: []});}
    return groups.get(key);
  };
  const doc = x => ({number: x.number || null, date: x.date ? day(x.date).toISOString().slice(0, 10) : null, type: x.type || null, gross: r2(x.gross)});
  const signed = x => (x.credit ? -1 : 1) * r2(x.gross);
  for (const m of mydata.filter(x => inMonth(x.date))) {const g = group(m.vat, null, m.supplierName); g.mydataCount++; g.mydataGross += signed(m);}
  for (const d of mws.filter(x => inMonth(x.date))) {const g = group(d.vat, d.supplierId, d.supplierName); g.mwsCount++; g.mwsGross += signed(d);}
  for (const m of unmatchedMydata.filter(x => inMonth(x.date))) group(m.vat, null, m.supplierName).missingInMws.push(doc(m));
  for (const d of unmatchedMws.filter(x => inMonth(x.date))) group(d.vat, d.supplierId, d.supplierName).notInMydata.push(doc(d));
  for (const {m, d} of pairs) if ((inMonth(m.date) || inMonth(d.date)) && Math.abs(r2(m.gross) - r2(d.gross)) > AMOUNT_TOLERANCE)
    group(m.vat || d.vat, d.supplierId, d.supplierName || m.supplierName).amountDiffs.push({number: d.number || m.number, mydataGross: r2(m.gross), mwsGross: r2(d.gross), difference: r2(d.gross - m.gross)});
  const items = [...groups.values()].map(g => ({...g, mydataGross: r2(g.mydataGross), mwsGross: r2(g.mwsGross),
    issues: g.missingInMws.length + g.notInMydata.length + g.amountDiffs.length}))
    .sort((a, b) => b.issues - a.issues || Math.abs(b.mydataGross) - Math.abs(a.mydataGross));
  return {items, withIssues: items.filter(i => i.issues).length};
}

// Ανάγνωση από τη βάση για ένα κατάστημα και μήνα.
export async function computeSupplierReconciliation(db, {companyId, storeId, month}) {
  const {from, to} = monthRange(month);
  const wFrom = new Date(from.getTime() - WINDOW_BEFORE_DAYS * 86_400_000), wTo = new Date(to.getTime() + WINDOW_AFTER_DAYS * 86_400_000);
  const [mRows, dRows, sRows] = await Promise.all([
    db.$queryRaw`SELECT m."id",m."issuerVat",m."series",m."documentNumber",m."issueDate",m."invoiceType",m."totalGross",m."mark",
        m."rawPayload"->>'mydataDraftDocumentId' AS "linkedDocumentId"
      FROM "MyDataInboundDocument" m
      WHERE m."companyId"=${companyId} AND m."storeId"=${storeId} AND m."issueDate">=${wFrom} AND m."issueDate"<${wTo}
        AND COALESCE(m."invoiceType",'') NOT LIKE '9.%' LIMIT 5000`,
    db.$queryRaw`SELECT d."id",d."supplierId",d."documentNumber",d."documentDate",d."documentType",d."totalGross",d."sourceType",
        s."name" AS "supplierName",s."taxId"
      FROM "PurchaseDocument" d LEFT JOIN "Supplier" s ON s."id"=d."supplierId" AND s."companyId"=d."companyId"
      WHERE d."companyId"=${companyId} AND d."storeId"=${storeId} AND d."status"='APPROVED'
        AND d."documentDate">=${wFrom} AND d."documentDate"<${wTo} LIMIT 5000`,
    db.$queryRaw`SELECT "id","name","taxId" FROM "Supplier" WHERE "companyId"=${companyId} LIMIT 5000`]);
  const vat = v => digits(v) || null;
  const suppliers = sRows.map(s => ({id: s.id, name: s.name, vat: vat(s.taxId)}));
  const nameByVat = new Map(suppliers.filter(s => s.vat).map(s => [s.vat, s.name]));
  const mydata = mRows.map(m => ({id: m.id, vat: vat(m.issuerVat), number: [m.series, m.documentNumber].filter(Boolean).join(' '), date: m.issueDate,
    type: m.invoiceType, gross: Number(m.totalGross), credit: String(m.invoiceType || '').startsWith('5.'), mark: m.mark || null,
    linkedDocumentId: m.linkedDocumentId || null, supplierName: nameByVat.get(vat(m.issuerVat)) || null}));
  const mws = dRows.map(d => ({id: d.id, vat: vat(d.taxId), supplierId: d.supplierId || null, supplierName: d.supplierName || null,
    number: d.documentNumber, date: d.documentDate, type: d.documentType, gross: Number(d.totalGross), credit: d.documentType === 'CREDIT_NOTE'}));
  return {storeId, month, from, to, ...reconcileMonth({mydata, mws, from, to, suppliers}),
    note: 'Σύγκριση εγκεκριμένων παραστατικών MyWorkStation με εισερχόμενα myDATA (χωρίς δελτία αποστολής 9.x). Τα πιστωτικά μετρούν αρνητικά. Αντιστοίχιση με σύνδεσμο, αριθμό ή ποσό+ημερομηνία (±10 ημέρες).'};
}

// Email προμηθευτών: υποψήφια από το κείμενο των τιμολογίων (ανάγνωση PDF/φωτογραφίας) του καταστήματος.
// Μόνο πρόταση· καταχωρίζεται μόνο με έγκριση (Claude: mws_prepare_supplier_emails → ναι) ή από το κατάστημα στο BackOffice.
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const IGNORE_EMAIL = /(noreply|no-reply|donotreply|mydata|aade\.gr|gsis\.gr|example\.)/i;
export function emailsFromText(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(EMAIL)) {const e = m[0].toLowerCase().replace(/\.+$/, ''); if (!IGNORE_EMAIL.test(e) && e.length <= 120) out.add(e);}
  return [...out];
}
export function pickSupplierEmails(rows) {
  // Ένα email που εμφανίζεται σε τιμολόγια ΠΟΛΛΩΝ προμηθευτών είναι του παρόχου/λογιστή, όχι του προμηθευτή.
  const bySupplier = new Map(), suppliersByEmail = new Map();
  for (const r of rows) for (const e of emailsFromText(r.rawText)) {
    if (!bySupplier.has(r.supplierId)) bySupplier.set(r.supplierId, {supplierId: r.supplierId, supplierName: r.supplierName, counts: new Map()});
    const c = bySupplier.get(r.supplierId).counts; c.set(e, (c.get(e) || 0) + 1);
    if (!suppliersByEmail.has(e)) suppliersByEmail.set(e, new Set()); suppliersByEmail.get(e).add(r.supplierId);
  }
  return [...bySupplier.values()].map(s => ({supplierId: s.supplierId, supplierName: s.supplierName,
    candidates: [...s.counts].filter(([e]) => suppliersByEmail.get(e).size === 1).sort((a, b) => b[1] - a[1]).map(([email, invoices]) => ({email, invoices}))}))
    .filter(s => s.candidates.length);
}
export async function supplierEmailCandidates(db, {companyId, storeId, days = 180, now = new Date()}) {
  const since = new Date(now.getTime() - days * 86_400_000);
  const missing = await db.$queryRaw`SELECT s."id",s."name",s."taxId",COUNT(d."id")::int AS "documents",MAX(d."documentDate") AS "lastAt"
    FROM "Supplier" s JOIN "PurchaseDocument" d ON d."supplierId"=s."id" AND d."companyId"=s."companyId" AND d."storeId"=${storeId} AND d."status"='APPROVED' AND d."documentDate">=${since}
    WHERE s."companyId"=${companyId} AND s."active" AND COALESCE(s."email",'')='' GROUP BY s."id",s."name",s."taxId" ORDER BY COUNT(d."id") DESC LIMIT 300`;
  const rows = missing.length ? await db.$queryRaw`SELECT d."supplierId",s."name" AS "supplierName",j."resultJson"->>'rawText' AS "rawText"
    FROM "AiReaderJob" j JOIN "PurchaseDocument" d ON d."id"=j."purchaseDocumentId" AND d."companyId"=j."companyId"
    JOIN "Supplier" s ON s."id"=d."supplierId"
    WHERE j."companyId"=${companyId} AND j."storeId"=${storeId} AND j."createdAt">=${since} AND d."supplierId"=ANY(${missing.map(m => m.id)}::text[])
      AND strpos(COALESCE(j."resultJson"->>'rawText',''),'@')>0
    ORDER BY j."createdAt" DESC LIMIT 1500` : [];
  const found = new Map(pickSupplierEmails(rows).map(s => [s.supplierId, s.candidates]));
  return {storeId, withoutEmail: missing.map(m => ({supplierId: m.id, supplierName: m.name, taxId: m.taxId || null, documents: m.documents,
    candidates: found.get(m.id) || []})), found: found.size,
    note: 'Προμηθευτές με κίνηση χωρίς email. Υποψήφια email από το κείμενο των τιμολογίων· email που υπάρχει σε τιμολόγια πολλών προμηθευτών (πάροχος/λογιστής) εξαιρείται. Καταχώριση μόνο με έγκριση.'};
}
