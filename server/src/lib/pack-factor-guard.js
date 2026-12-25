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

// 24/12/2026 (Λυκόβρυση): «3 ΣΑΚ» = 3 σακουλάκια × 0,64 € πέρασαν ως κιβώτια × 36 και το απόθεμα έγινε 108.
// Όταν ολόκληρο το «κιβώτιο» των 6+ τεμαχίων κοστίζει λιγότερο από τη λιανική ΕΝΟΣ τεμαχίου, η γραμμή είναι τεμάχια.
// Κάτω από το 25% της λιανικής είναι δώρο με συμβολική αξία και δεν βγαίνει συμπέρασμα.
export function piecesBilledAsPackage({quantity, factor, netAmount, salePrice}) {
  const q = Number(quantity), f = Number(factor), price = Number(salePrice), perUnit = Number(netAmount) / q;
  return q > 0 && f >= 6 && price > 0 && Number.isFinite(perUnit) && perUnit < price && perUnit >= 0.25 * price;
}

// Για σφάλμα 422 στις διαδρομές αποθήκευσης γραμμής. confirmed=true: ρητή επιβεβαίωση ότι ο αριθμός είναι σωστός.
export function assertPackFactor({description, quantity, factor, invoiceUnit, confirmed, netAmount, salePrice}) {
  if (invoiceUnit !== 'PACKAGE' || confirmed === true) return;
  if (piecesBilledAsPackage({quantity, factor, netAmount, salePrice})) {
    const euro = value => Number(value).toFixed(2).replace('.', ',');
    throw Object.assign(new Error(`Το τιμολόγιο χρεώνει ${euro(Number(netAmount) / Number(quantity))} € τη μονάδα, λιγότερο από τη λιανική του ενός τεμαχίου (${euro(salePrice)} €). Άρα η γραμμή είναι σε ΤΕΜΑΧΙΑ, όχι σε κιβώτια των ${Number(factor)}. Βάλε μονάδα «Τεμάχιο» ή διόρθωσε τη λιανική.`), {status: 422, code: 'PACK_FACTOR_PIECES', expected: 1});
  }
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

// 25/12/2026 (Δράκου, ΛΟΥΞ λεμονάδα): πρόχειρο που φτιάχτηκε πριν γραφτεί η αντιστοίχιση «κιβώτιο × 12» οριστικοποιήθηκε
// ως 1 τεμάχιο × 5,13 €. Πριν από την Οριστικοποίηση: γραμμή «τεμάχιο» με επιβεβαιωμένο κιβώτιο N, που κοστίζει πάνω
// από 1,5 φορά τη λιανική ως τεμάχιο και βγαίνει λογική ως κιβώτιο. Τσιγάρα λίγο κάτω από το κόστος δεν πιάνονται.
export async function cartonLinesAsPieces(db, {orderId, companyId}) {
  const rows = await db.$queryRaw`
    SELECT l."description",l."quantity",l."grossAmount" AS "grossValue",l."productId",m."unitsPerPackage",
      COALESCE(NULLIF(sp."salePrice",0),p."salePrice") AS "salePrice"
    FROM "PurchaseOrder" o
    JOIN "PurchaseOrderLine" l ON l."orderId"=o."id"
    JOIN "Product" p ON p."id"=l."productId"
    LEFT JOIN "StoreProduct" sp ON sp."productId"=l."productId" AND sp."storeId"=o."storeId"
    JOIN "SupplierProductMapping" m ON m."companyId"=o."companyId" AND m."supplierId"=o."supplierId"
      AND m."supplierItemCode"=l."supplierCode" AND m."productId"=l."productId" AND m."unitsPerPackage">1
    WHERE o."id"=${orderId} AND o."companyId"=${companyId} AND o."status"='NEW'
      AND COALESCE(l."invoiceUnit",'PIECE')<>'PACKAGE' AND l."stockUnitsPerInvoiceUnit"=1 AND l."quantity">0
    ORDER BY l."id"`;
  return rows.flatMap(row => {
    const units = pieceLinePackSize(row, row), ratio = Number(row.grossValue) / Number(row.quantity) / Number(row.salePrice);
    return units && ratio > 1.5 && ratio / units >= 0.25 ? [{description: row.description, quantity: Number(row.quantity), units}] : [];
  });
}
