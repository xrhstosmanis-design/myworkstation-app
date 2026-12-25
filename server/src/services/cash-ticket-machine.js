// 24/12/2026: εισιτήρια ΟΑΣΑ — σύγκριση του μηχανήματος έκδοσης με τις πωλήσεις
// εισιτηρίων του POS. Πηγή: η αποθηκευμένη ανάγνωση των χαρτιών ημέρας.
// - «ΑΠΟΔΕΙΞΗ ΗΜΕΡΗΣΙΟΥ ΚΛΕΙΣΙΜΑΤΟΣ» → γραμμή OTHER «ΟΑΣΑ ΗΜΕΡΗΣΙΟ ΚΛΕΙΣΙΜΟ»
//   (amountText = ΣΥΝΟΛΙΚΕΣ ΕΙΣΠΡΑΞΕΙΣ, quantityText = πωλήσεις ΠΧΩ, timeText = ώρα κλεισίματος).
// - «ΑΠΟΔ/ΞΗ ΛΗΞΗΣ ΕΡΓ» → «ΟΑΣΑ ΛΗΞΗ ΕΡΓΑΣΙΑΣ» (timeText = έναρξη και λήξη) και
//   ένα «ΟΑΣΑ ΕΙΔΟΣ <όνομα>» ανά γραμμή λεπτομερειών (quantityText = ΜΕΤΡΩ, amountText = ΑΘΡΟΙΣΜΑ).
// - Χωρίς απόδειξη μηχανήματος: η γραμμή «ΕΙΣΙΤΗΡΙΑ» του χειρογράφου (εισιτήρια που
//   έβγαλε το μηχάνημα τη μέρα, κανόνας ιδιοκτήτη 24/12/2026).
// Καθαρές συναρτήσεις: καμία εγγραφή, καμία εκτίμηση ποσού.

// Ίδιο μοτίβο με το Βιβλίο εισιτηρίων (ticket-ledger TRANSPORT_FARE_PATTERN).
export const TICKET_NAME = /^(ΕΙΣΙΤΗΡΙΟ|ΚΑΡΤΑ [0-9]+ ΗΜΕΡΩΝ)( |$)/;
export const MACHINE_PREFIX = 'ΟΑΣΑ ';

const upper = v => String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
export function cents(text) {
  if (typeof text !== 'string') return null;
  const s = text.replace(/\s|€|EUR/gi, '');
  const m = s.match(/^(-?)(\d{1,6})(?:[.,](\d{1,2}))?$/);
  if (!m) return null;
  const n = Number(m[2]) * 100 + Number((m[3] || '').padEnd(2, '0'));
  return m[1] ? -n : n;
}
const integer = text => {const m = String(text ?? '').trim().match(/^\d{1,6}$/); return m ? Number(m[0]) : null;};
// «15/12/2026 04:52:18» → «2026-12-15T04:52:18» (ώρα Ελλάδας, όπως τυπώνεται).
export function printedStamps(text) {
  return [...String(text || '').matchAll(/(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\s+(\d{1,2}):([0-5]\d)(?::([0-5]\d))?/g)]
    .map(m => `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] || '00'}`)
    .filter(s => {const [mo, d, h] = [Number(s.slice(5, 7)), Number(s.slice(8, 10)), Number(s.slice(11, 13))]; return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h <= 23;});
}
const machineLabel = label => {const u = upper(label); return u.startsWith(MACHINE_PREFIX) ? u.slice(MACHINE_PREFIX.length) : null;};
export const isTicketMachineLine = line => machineLabel(line?.label) !== null;
export const isTicketMachineDocument = extraction => {
  const lines = extraction?.lines || [];
  return lines.length > 0 && lines.some(isTicketMachineLine) && lines.every(l => isTicketMachineLine(l) || (l.kind === 'OTHER' && l.amountText == null));
};

// Από όλες τις αναγνώσεις μιας ημέρας: κλεισίματα, βάρδιες μηχανήματος, είδη.
// Ίδια απόδειξη φωτογραφημένη δύο φορές μετράει μία.
export function machineFromReadings(readings) {
  const closes = new Map(), sessions = new Map(), items = [], uncertain = [];
  for (const reading of readings || []) {
    let session = null;
    for (const line of reading?.lines || []) {
      const what = machineLabel(line.label);
      if (what === null) continue;
      if (line.uncertain) uncertain.push(line.label);
      if (what.startsWith('ΗΜΕΡΗΣΙΟ ΚΛΕΙΣΙΜΟ')) {
        const at = printedStamps(line.timeText)[0], amountCents = cents(line.amountText);
        if (at && amountCents !== null && !line.uncertain) closes.set(at, {at, amountCents, count: integer(line.quantityText)});
        session = null;
      } else if (what.startsWith('ΛΗΞΗ ΕΡΓΑΣΙΑΣ')) {
        const [from, to] = printedStamps(line.timeText), amountCents = cents(line.amountText);
        session = from && to && amountCents !== null && !line.uncertain ? `${from}|${to}` : null;
        if (session && !sessions.has(session)) sessions.set(session, {from, to, amountCents, items: []});
        else if (session) session = `dup:${session}`;
      } else if (what.startsWith('ΕΙΔΟΣ')) {
        const name = what.slice('ΕΙΔΟΣ'.length).replace(/^[\s:—-]+/, '').trim(), qty = integer(line.quantityText), amountCents = cents(line.amountText);
        if (!name || !qty || amountCents === null || line.uncertain) continue;
        if (session && !session.startsWith('dup:')) {const item = {name, qty, amountCents}; sessions.get(session).items.push(item); items.push(item);}
      }
    }
  }
  return {closes: [...closes.values()].sort((a, b) => a.at.localeCompare(b.at)), sessions: [...sessions.values()].sort((a, b) => a.from.localeCompare(b.from)), items, uncertain};
}

// «ΕΙΣΙΤΗΡΙΑ 236,20» του χειρογράφου· όχι «ΕΙΣΗΤΗΡΙΑ — ΤΡΑΠΕΖΑ» (πληρωμή εισιτηρίων).
const TICKETS_WORD = /^ΕΙΣ[ΙΗΥ]Τ[ΗΙ]ΡΙ(Α|Ο)$/;
export function handwrittenTickets(readings) {
  const found = [];
  for (const reading of readings || []) for (const line of reading?.lines || []) {
    if (isTicketMachineLine(line)) continue;
    const parts = upper(line.label).split(/\s+[—–-]\s+/).map(p => p.replace(/[:.]+$/, '').trim());
    const last = parts[parts.length - 1];
    if (!TICKETS_WORD.test(last) || parts.slice(0, -1).some(p => !/ΒΑΡΔΙΑ/.test(p))) continue;
    const amountCents = cents(line.amountText);
    if (amountCents === null) continue;
    found.push({amountCents, uncertain: line.uncertain === true, label: line.label});
  }
  return found;
}

// POS: γραμμές προϊόντων {description, quantity, revenue} → μόνο εισιτήρια.
export function posTicketLines(products) {
  return (products || []).filter(p => TICKET_NAME.test(upper(p.description))).map(p => {
    const qty = Number(p.quantity) || 0, amountCents = Math.round(Number(p.revenue || 0) * 100);
    return {name: p.description, qty, amountCents, unitCents: qty ? Math.round(amountCents / qty) : null};
  });
}

// Σύγκριση ανά τιμή μονάδας (π.χ. 1,20 €: μηχάνημα 67, POS 60 → λείπουν 7).
export function compareByUnitPrice(machineItems, posLines) {
  const rows = new Map();
  const row = unit => rows.get(unit) || rows.set(unit, {unitCents: unit, machineQty: 0, posQty: 0, machineNames: new Set(), posNames: new Set()}).get(unit);
  for (const it of machineItems) {const unit = Math.round(it.amountCents / it.qty), r = row(unit); r.machineQty += it.qty; r.machineNames.add(it.name);}
  for (const p of posLines) {if (!p.qty || p.unitCents === null) continue; const r = row(p.unitCents); r.posQty += p.qty; r.posNames.add(p.name);}
  return [...rows.values()].sort((a, b) => a.unitCents - b.unitCents).map(r => ({unitCents: r.unitCents, machineQty: r.machineQty, posQty: r.posQty,
    missingOnPos: r.machineQty - r.posQty, machineNames: [...r.machineNames], posNames: [...r.posNames]}));
}

// Παράθυρο μηχανήματος για την ημέρα: από το προηγούμενο κλείσιμο ως το τελευταίο
// κλείσιμο της ημέρας· αλλιώς από την πρώτη έναρξη εργασίας της ημέρας.
export function machineWindow(today, previousCloses = []) {
  const close = today.closes[today.closes.length - 1];
  if (!close) return null;
  const prev = previousCloses.filter(c => c.at < close.at).map(c => c.at).sort().pop()
    || (today.closes.length > 1 ? today.closes[today.closes.length - 2].at : null);
  if (prev) return {from: prev, to: close.at, exact: true};
  const first = today.sessions.map(s => s.from).filter(f => f < close.at).sort()[0];
  return first ? {from: first, to: close.at, exact: false} : null;
}
