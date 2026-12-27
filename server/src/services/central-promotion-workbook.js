import crypto from "node:crypto";
import XLSX from "../lib/xlsx.js";
import { storeAmountOfferPrice, storePercentageOfferPrice } from "../bundle-promotion-pricing.js";
import { centralPromotionError } from "./central-store-promotions.js";

export const maxWorkbookRows = 200;

function offerFor(value, line) {
  const offer = String(value).trim().replace(/\s+/g, "").replace(/^−/, "-");
  const bundle = /^(\d{1,2})\+(\d{1,2})$/.exec(offer);
  if (bundle && Number(bundle[1]) && Number(bundle[2])) {
    return { promotionType: "GIFT", discountPercent: 100, saleQuantity: Number(bundle[1]), bonusQuantity: Number(bundle[2]) };
  }
  const discount = /^-?(\d{1,6}(?:[.,]\d{1,2})?)([%€])?$/.exec(offer);
  const number = Number(discount?.[1].replace(",", "."));
  if (number > 0) {
    if (discount[2] === "%" && number <= 100) {
      return { promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: number };
    }
    if (discount[2] !== "%" && number <= 999999) {
      return { promotionType: "LEAFLET", offerMode: "DISCOUNT_AMOUNT", discountAmount: number };
    }
  }
  throw centralPromotionError(`Γραμμή ${line}: χρησιμοποίησε μορφή -0,50, -30%, 1+1 ή 2+1.`);
}

export function readCentralPromotionWorkbook(base64) {
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length || bytes.length > 1024 * 1024) {
    throw centralPromotionError("Το Excel πρέπει να είναι έως 1 MB.");
  }
  let sheet;
  try {
    const workbook = XLSX.read(bytes, { type: "buffer", sheetRows: maxWorkbookRows + 2, sheets: 0 });
    sheet = workbook.Sheets[workbook.SheetNames[0]];
  } catch {
    throw centralPromotionError("Το αρχείο Excel δεν διαβάστηκε.");
  }
  if (!sheet?.["!ref"]) throw centralPromotionError("Το πρώτο φύλλο του Excel είναι κενό.");
  const range = XLSX.utils.decode_range(sheet["!fullref"] ?? sheet["!ref"]);
  if (range.e.r - range.s.r > maxWorkbookRows || range.e.c - range.s.c >= 40) {
    throw centralPromotionError("Χρησιμοποίησε έως 200 γραμμές ειδών και 40 στήλες στο πρώτο φύλλο.");
  }
  const text = (r, c) => {
    const cell = sheet[XLSX.utils.encode_cell({ r, c })];
    return cell ? XLSX.utils.format_cell(cell).trim() : "";
  };
  const columns = Array.from({ length: range.e.c - range.s.c + 1 }, (_, index) => {
    const header = text(range.s.r, range.s.c + index);
    return header.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  });
  const barcodeColumns = columns.flatMap((header, index) => ["barcode", "ean"].includes(header) ? [index + range.s.c] : []);
  const offerColumns = columns.flatMap((header, index) => ["προσφορα", "offer"].includes(header) ? [index + range.s.c] : []);
  if (barcodeColumns.length !== 1 || offerColumns.length !== 1) {
    throw centralPromotionError("Το Excel πρέπει να έχει μία στήλη Barcode και μία στήλη Προσφορά.");
  }
  const [barcodeColumn] = barcodeColumns;
  const [offerColumn] = offerColumns;
  const requiredColumns = [barcodeColumn, offerColumn];
  const headerFormula = requiredColumns.some(c => {
    const cell = sheet[XLSX.utils.encode_cell({ r: range.s.r, c })];
    return cell?.f != null || cell?.F != null;
  });
  // XLSX retains stale literal values under merged cells, invisible to the
  // person reviewing the worksheet. Required inputs must be independent cells.
  const mergedRequired = (sheet["!merges"] ?? []).some(m =>
    m.s.r <= range.e.r && m.e.r >= range.s.r
      && requiredColumns.some(c => m.s.c <= c && c <= m.e.c));
  if (headerFormula || mergedRequired) {
    throw centralPromotionError("Οι στήλες Barcode και Προσφορά πρέπει να έχουν ρητές επικεφαλίδες και ανεξάρτητα κελιά, χωρίς τύπους ή συγχωνεύσεις.");
  }
  const rows = [];
  const seen = new Set();
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const barcode = text(r, barcodeColumn);
    const offer = text(r, offerColumn);
    const line = r + 1;
    // Array-formula followers carry F without f, and formula cells can
    // have an empty cached result. Neither may masquerade as literal input.
    const formula = [barcodeColumn, offerColumn].some(c => {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })];
      return cell?.f != null || cell?.F != null;
    });
    if (formula) throw centralPromotionError(`Γραμμή ${line}: το barcode και η προσφορά πρέπει να είναι ρητές τιμές, χωρίς τύπο Excel.`);
    if (!barcode && !offer) continue;
    const barcodeCell = sheet[XLSX.utils.encode_cell({ r, c: barcodeColumn })];
    // A numeric cell may display digits after rounding/scaling or sign suppression.
    // Accept zero padding only when the displayed barcode still represents the exact integer.
    const lossyNumericBarcode = barcodeCell?.t === "n"
      && (!Number.isSafeInteger(barcodeCell.v) || barcodeCell.v < 0 || Number(barcode) !== barcodeCell.v);
    if (lossyNumericBarcode || !/^\d{4,20}$/.test(barcode) || seen.has(barcode) || (barcode.length > 15 && barcodeCell?.t !== "s")) {
      throw centralPromotionError(`Γραμμή ${line}: χρειάζεται μοναδικό barcode με ψηφία, χωρίς τύπο ή επιστημονική σημειογραφία.`);
    }
    const rule = offerFor(offer, line);
    const offerCell = sheet[XLSX.utils.encode_cell({ r, c: offerColumn })];
    if (offerCell?.t === "n") {
      // Numeric Excel cells may be displayed as another amount, percent, or
      // even a literal bundle by formatting. A displayed discount must be exact.
      const expected = rule.offerMode === "DISCOUNT_PERCENT" ? rule.discountPercent / 100 : rule.discountAmount;
      if (rule.promotionType === "GIFT" || !Number.isFinite(offerCell.v) || Math.abs(offerCell.v) !== expected) {
        throw centralPromotionError(`Γραμμή ${line}: η μορφοποίηση Excel αλλοιώνει την αριθμητική τιμή προσφοράς. Διόρθωσε την τιμή ή γράψε ρητά την προσφορά ως κείμενο.`);
      }
    }
    rows.push({ line, barcode, offer, rule });
    seen.add(barcode);
  }
  if (!rows.length) throw centralPromotionError("Το Excel δεν έχει γραμμές προσφορών.");
  return rows;
}

export function planCentralPromotionWorkbook(rows, stores, matches, dates, existing = [], keepOverlaps = false) {
  const overlaps = new Map();
  for (const offer of existing) {
    const key = JSON.stringify([offer.storeId, offer.productId, offer.promotionType]);
    const list = overlaps.get(key) || [];
    list.push(offer);
    overlaps.set(key, list);
  }
  const indexed = new Map();
  for (const match of matches) {
    const key = `${match.storeId}:${match.barcode}`;
    const list = indexed.get(key) || [];
    // Duplicate join rows are equivalent only when every value used by the
    // planner agrees. A restored/inconsistent store mapping with the same
    // product id but a different price or name is ambiguous, not first-wins.
    const equivalent = product => product.id === match.id && product.name === match.name
      && (product.retail == null || match.retail == null
        ? product.retail === match.retail
        : Object.is(Number(product.retail), Number(match.retail)));
    if (!list.some(equivalent)) list.push(match);
    indexed.set(key, list);
  }
  const companies = new Map();
  const problems = [];
  const items = [];
  const seen = new Set();

  for (const row of rows) {
    for (const store of stores) {
      const products = indexed.get(`${store.id}:${row.barcode}`) || [];
      const item = { line: row.line, barcode: row.barcode, offer: row.offer, storeId: store.id, storeName: store.name };
      if (!products.length) {
        items.push({ ...item, status: "MISSING" });
        continue;
      }
      const product = products[0];
      const key = JSON.stringify([store.id, product.id]);
      if (products.length !== 1 || seen.has(key)) {
        problems.push(`Γραμμή ${row.line}, ${store.name}: το barcode δεν αντιστοιχεί μοναδικά σε ένα είδος προσφοράς.`);
        continue;
      }
      seen.add(key);
      const bundle = row.rule.promotionType === "GIFT";
      const retail = Number(product.retail);
      const validRetail = Number.isFinite(retail) && retail > 0;
      const price = bundle || !validRetail ? null : row.rule.offerMode === "DISCOUNT_PERCENT"
        ? storePercentageOfferPrice(retail, row.rule.discountPercent)
        : storeAmountOfferPrice(retail, row.rule.discountAmount);
      if (!validRetail || (!bundle && price >= retail)) {
        problems.push(`Γραμμή ${row.line}, ${store.name}: έλεγξε τη λιανική και την έκπτωση.`);
        continue;
      }
      const detail = { ...item, productId: product.id, productName: product.name, retail, price };
      const prior = overlaps.get(JSON.stringify([store.id, product.id, row.rule.promotionType]));
      if (prior) {
        const [old] = prior;
        const sameRule = bundle
          ? !old.hasGiftProducts && Number(old.discountPercent) === 100
            && Number(old.saleQuantity) === row.rule.saleQuantity && Number(old.bonusQuantity) === row.rule.bonusQuantity
          : old.offerMode === row.rule.offerMode && (row.rule.offerMode === "DISCOUNT_PERCENT"
            ? Number(old.discountPercent) === row.rule.discountPercent
            : Number(old.discountAmount) === row.rule.discountAmount);
        const identical = prior.length === 1 && sameRule && old.exactPeriod;
        if (!identical && keepOverlaps && prior.length === 1 && sameRule) {
          items.push({ ...detail, status: "KEPT", validFrom: old.validFrom, validUntil: old.validUntil });
          continue;
        }
        items.push({ ...detail, status: identical ? "EXISTING" : "CONFLICT" });
        if (!identical) problems.push(`Γραμμή ${row.line}, ${store.name}: υπάρχει διαφορετική προσφορά που επικαλύπτεται. Έλεγξε το διάστημα και τους όρους.`);
        continue;
      }
      items.push({ ...detail, status: "READY" });
      const batches = companies.get(store.companyId) || [];
      batches.push({
        ...dates, ...row.rule, productIds: [product.id], storeIds: [store.id],
      });
      companies.set(store.companyId, batches);
    }
  }

  const ready = items.filter(item => item.status === "READY").length;
  if (ready > 1000) throw centralPromotionError("Η εισαγωγή ξεπερνά τις 1.000 προσφορές ανά κατάστημα και προϊόν συνολικά. Χώρισέ την σε μικρότερες αποστολές.");
  // A fresh request generation cannot authorize an older preview after a
  // same-company restore. Bind every selected store lifecycle generation.
  const snapshot = crypto.createHash("sha256")
    .update(JSON.stringify([dates, stores.map(store => [store.id, store.companyId, store.generation ?? null]), rows, items, problems])).digest("hex");
  return { preview: { items, problems, ready, snapshot }, companies };
}
