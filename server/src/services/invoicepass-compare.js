import {numberOf, taxDigits} from './invoicepass-photos.js';

// InvoicePass (29/12/2026, εντολή ιδιοκτήτη): συγκρίνει τις φωτογραφίες των τιμολογίων με το myDATA και λέει τι υπάρχει μόνο στο ένα.
// Μόνο αναφορά. Δεν αλλάζει και δεν περνάει τίποτα.
const bare = n => String(n ?? '').replace(/^0+(?=.)/, ''), cents = v => (v === null || v === undefined ? null : Math.round(Number(v) * 100));
const euro = v => (v === null || v === undefined ? 'χωρίς σύνολο' : `${Number(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`), day = d => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') ? d.split('-').reverse().join('/') : 'χωρίς ημερομηνία';
const STATE = {DONE: 'πέρασε από φωτογραφία', RUNNING: 'περνάει τώρα', READY: 'περιμένει το «Ναι»', PARTIAL: 'δεν πέρασε, δες την αναφορά', GONE: 'αφαιρέθηκε από τη λίστα'};
// Ίδιο τιμολόγιο: ίδιος αριθμός και ίδιο ΑΦΜ, ή ίδιος αριθμός, ημερομηνία και σύνολο όταν διαβάστηκε λάθος το ΑΦΜ
const same = (a, b) => a.number && a.number === b.number && ((a.afm && a.afm === b.afm) || (a.cents !== null && a.cents === b.cents && a.date === b.date));
const shape = (f, extra) => ({supplier: (f.supplierName ?? 'Άγνωστος προμηθευτής').replace(/\s+/g, ' ').trim(), afm: taxDigits(f.supplierTaxId), number: bare(numberOf(f.number)), date: f.date ?? null, gross: f.gross ?? null, cents: cents(f.gross), ...extra});

// photos: [{f, gone, pass}], digital: [{f, pass}]. digital null σημαίνει ότι το κατάστημα δεν έχει myDATA.
export function compareSources({photos, digital, from, store = ''}) {
  const shots = [];
  for (const p of photos) {
    if (!p.f || p.f.kind !== 'INVOICE' || !p.f.date || p.f.date < from) continue;
    const x = shape(p.f, {state: p.pass ?? (p.gone ? 'GONE' : null)}), old = shots.find(y => same(x, y));
    if (!old) shots.push(x); else if (x.state !== 'GONE' && (old.state === 'GONE' || old.state === null)) old.state = x.state;
  }
  const online = (digital ?? []).filter(d => d.f.date && d.f.date >= from).map(d => shape(d.f, {state: d.pass ?? null})), used = new Set(), both = [], photoOnly = [];
  for (const s of shots) {const i = online.findIndex((d, k) => !used.has(k) && same(s, d)); if (i < 0) photoOnly.push(s); else {used.add(i); both.push(online[i]);}}
  const onlineOnly = online.filter((_, i) => !used.has(i)), order = (a, b) => String(b.date).localeCompare(String(a.date)) || a.supplier.localeCompare(b.supplier, 'el');
  photoOnly.sort(order); onlineOnly.sort(order);
  const passed = photoOnly.filter(x => x.state === 'DONE').length, line = x => `• ${x.supplier} ${x.number || '(χωρίς αριθμό)'}, ${day(x.date)}, ${euro(x.gross)}`, text = [];
  text.push(`${store ? store + ': ' : ''}σύγκριση φωτογραφιών και myDATA, από ${day(from)}`, '');
  if (digital === null) text.push('Αυτό το κατάστημα δεν έχει myDATA. Όλα τα τιμολόγια έρχονται από φωτογραφίες.', '');
  else text.push(`Στο myDATA: ${online.length}`, `Σε φωτογραφία και στο myDATA: ${both.length}`, `Δεν κατέβηκαν στο myDATA: ${photoOnly.length}`, `Στο myDATA χωρίς φωτογραφία: ${onlineOnly.length}`, '');
  if (photoOnly.length) {
    text.push(digital === null ? `ΑΠΟ ΦΩΤΟΓΡΑΦΙΕΣ (${photoOnly.length}), πέρασαν ${passed}:` : `ΔΕΝ ΚΑΤΕΒΗΚΑΝ ΣΤΟ myDATA (${photoOnly.length}), πέρασαν από φωτογραφία ${passed}:`);
    for (const x of photoOnly) text.push(`${line(x)}: ${STATE[x.state] ?? 'δεν έχει περαστεί ακόμα'}`); text.push('');
  }
  if (onlineOnly.length) {
    text.push(`ΣΤΟ myDATA ΧΩΡΙΣ ΦΩΤΟΓΡΑΦΙΑ (${onlineOnly.length}):`); for (const x of onlineOnly.slice(0, 60)) text.push(line(x)); if (onlineOnly.length > 60) text.push(`και άλλα ${onlineOnly.length - 60}`);
  }
  const clean = ({cents: _c, ...x}) => x;
  return {from, hasMyData: digital !== null, counts: {myData: online.length, both: both.length, photoOnly: photoOnly.length, photoOnlyPassed: passed, myDataOnly: onlineOnly.length}, photoOnly: photoOnly.map(clean), myDataOnly: onlineOnly.map(clean), text: text.join('\r\n').trim()};
}
