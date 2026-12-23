// 22/12/2026 (Λυκόβρυση): σε 56 γραμμές 13 τιμολογίων το πεδίο «τεμάχια ανά κιβώτιο»
// (stockUnitsPerInvoiceUnit) πήρε το ΣΥΝΟΛΟ των τεμαχίων της γραμμής (π.χ. 2 κιβ. × 24 → 48,
// 70 κιβ. νερό → 70) αντί για τα τεμάχια ΕΝΟΣ κιβωτίου. Το απόθεμα φούσκωνε/μίκραινε και η
// διόρθωση γινόταν κανόνας του κωδικού προμηθευτή για τα επόμενα τιμολόγια.
// Κοινός έλεγχος για όλες τις διαδρομές (BackOffice, Claude, βοηθός, λήψη myDATA).

const GREEK_TO_LATIN = {Χ: 'X', χ: 'X', Τ: 'T', τ: 'T', Ε: 'E', ε: 'E', Μ: 'M', μ: 'M', Φ: 'F', φ: 'F', Ρ: 'P', ρ: 'P', Κ: 'K', κ: 'K', Α: 'A', α: 'A'};

// Τεμάχια ανά κιβώτιο όπως τα γράφει η περιγραφή (24PACK, 4x6pack, (24T), 20Φ, 6Χ1,5LT, 12Χ80ΓΡ ...).
export function packSizeFromDescription(description) {
  if (typeof description !== 'string' || !description.trim()) return null;
  const u = description.toUpperCase().replace(/[ΧχΤτΕεΜμΦφΡρΚκΑα]/g, c => GREEK_TO_LATIN[c]);
  // Σειρά: ρητό γινόμενο (4x6pack, 4X500MLX6) → ρητό σύνολο τεμαχίων (24T, (24ΤΕΜ), 20Φ) →
  // πλήθος × όγκος/βάρος (6X1,5LT, 12X80GR) → NPACK. Το «6PACK 330ML (24T)» είναι 24, όχι 6.
  const tests = [
    [/\b(\d{1,2})\s*X\s*(\d{1,2})\s*P(?:ACK)?\b/, m => Number(m[1]) * Number(m[2])],
    [/\b(\d{1,2})\s*PACK\s*X\s*(\d{1,2})(?!\d)/, m => Number(m[1]) * Number(m[2])],
    [/\d(?:[.,]\d+)?\s*(?:ML|LT|L)\s*X\s*(\d{1,2})\s*P(?:ACK)?\b/, m => Number(m[1])],
    [/\b(\d{1,2})\s*X\s*\d+(?:[.,]\d+)?\s*(?:ML|LT|L|GR|G)\s*X\s*(\d{1,2})\b/, m => Number(m[1]) * Number(m[2])],
    [/\(\s*(\d{1,3})\s*(?:T|TEM|F|P)\.?\s*\)/, m => Number(m[1])],
    [/\(\s*(\d{1,3})\s*(?:T|TEM)\b/, m => Number(m[1])],
    [/\b(\d{1,3})\s*(?:TEM|T)\.?\s*\)/, m => Number(m[1])],
    [/\b(\d{1,3})\s*(?:TEM|T|F)\b(?!\s*\d)/, m => Number(m[1])],
    [/X\s*(\d{1,3})\s*(?:TEM|T)\b/, m => Number(m[1])],
    [/\b(\d{1,3})\s*X\s*\d+(?:[.,]\d+)?\s*(?:ML|LT|L|GR|G)\b/, m => Number(m[1])],
    [/\b(\d{1,3})\s*PACK\b/, m => Number(m[1])],
  ];
  for (const [re, read] of tests) {
    const m = u.match(re);
    if (m) {const n = read(m); if (Number.isInteger(n) && n >= 2 && n <= 500) return n;}
  }
  return null;
}

// Επιστρέφει {expected, message} όταν ο συντελεστής μοιάζει με σύνολο τεμαχίων της γραμμής, αλλιώς null.
// Δύο περιπτώσεις, μόνο όταν η περιγραφή γράφει καθαρά τη συσκευασία N και η ποσότητα δεν είναι 1:
//   factor = ποσότητα × N   (π.χ. 2 κιβ. 24άρι → 48)
//   factor = ποσότητα       (π.χ. 70 κιβ. νερό 24άρι → 70)
export function totalUnitsMistake({description, quantity, factor}) {
  const q = Number(quantity), f = Number(factor), n = packSizeFromDescription(description);
  if (!n || !Number.isFinite(q) || !Number.isFinite(f) || q <= 0 || Math.abs(q - 1) < 1e-9 || f <= 1 || Math.abs(f - n) < 1e-6) return null;
  const totalOfLine = Math.abs(f - q * n) < 1e-6;
  const quantityAsFactor = q > 1 && Math.abs(f - q) < 1e-6;
  if (!totalOfLine && !quantityAsFactor) return null;
  return {expected: n, message: `Το πεδίο «τεμάχια ανά κιβώτιο» είναι τα τεμάχια ΕΝΟΣ κιβωτίου, όχι το σύνολο. Για «${description.trim().slice(0, 60)}» γράφει ${n} ανά κιβώτιο· με ποσότητα ${q} το απόθεμα θα γίνει ${q * n}. Βάλε ${n} (ή επιβεβαίωσε ρητά ότι το κιβώτιο έχει ${f}).`};
}

// Για σφάλμα 422 στις διαδρομές αποθήκευσης γραμμής. confirmed=true: ρητή επιβεβαίωση ότι ο αριθμός είναι σωστός.
export function assertPackFactor({description, quantity, factor, invoiceUnit, confirmed}) {
  if (invoiceUnit !== 'PACKAGE' || confirmed === true) return;
  const mistake = totalUnitsMistake({description, quantity, factor});
  if (mistake) throw Object.assign(new Error(mistake.message), {status: 422, code: 'PACK_FACTOR_TOTAL_UNITS', expected: mistake.expected});
}

// 23/12/2026: Προμηθευτές (π.χ. ΠΡΑΤΤΕΙΝ, ΝΤΑΒΟΥ) δηλώνουν στο myDATA το κιβώτιο/κούτα ως «1 τεμάχιο».
// Αν η επιβεβαιωμένη αντιστοίχιση λέει κιβώτιο των N, η γραμμή γίνεται κιβώτιο × N μόνο όταν το δείχνει η τιμή:
// ως τεμάχιο το κόστος (με ΦΠΑ) ξεπερνά τη λιανική του είδους, ενώ ως κιβώτιο × N δεν την ξεπερνά.
// Μεμονωμένα τεμάχια (κόστος κάτω από τη λιανική) μένουν τεμάχιο × 1. Επιστρέφει N ή null.
export function pieceLinePackSize({quantity, grossValue}, mapping) {
  const n = Number(mapping?.unitsPerPackage), price = Number(mapping?.salePrice);
  const q = Number(quantity), gross = Number(grossValue);
  if (!mapping?.productId || !Number.isInteger(n) || n < 2 || n > 10000) return null;
  if (!(price > 0) || !(q > 0) || !(gross > 0)) return null;
  const perInvoiceUnit = gross / q;
  return perInvoiceUnit > price && perInvoiceUnit / n <= price ? n : null;
}
