import {greeceExportValue} from "./greece-time.mjs";

const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
export const priceCheckerReportColumns = ["Κατηγορία", "Είδος / ψυγείο", "Barcode", "Τιμή αναφοράς", "Ενεργή τιμή POS", "Εκκρεμότητα"];
const money = cents => Number.isInteger(cents) ? euro.format(cents / 100) : "";

export function buildPriceCheckerReport({checks, catalog, fridges, labels = null}) {
  const shelf = checks.filter(row => row.status !== "MATCH").map(row => ({
    type: "Καρτελάκι", key: `shelf-${row.barcode}`, subject: row.name ?? row.barcode, barcode: row.barcode,
    previous: money(row.observedCents), active: money(row.activeCents),
    status: row.status === "REVIEW" ? "Τιμή προς έλεγχο" : row.printId ? "Περιμένει επιβεβαίωση τοποθέτησης" : "Χρειάζεται επανεκτύπωση"
  }));
  const catalogRows = catalog.changes.map(row => ({
    type: "Αλλαγή καταλόγου", key: `catalog-${row.barcode}`, subject: row.name ?? row.barcode, barcode: row.barcode,
    previous: money(row.previousCents), active: money(row.currentCents), status: "Έλεγχος στο ράφι"
  }));
  const fridgeRows = fridges.filter(row => row.needsReprint !== false).map(row => ({
    type: "Ψυγείο", key: `fridge-${row.id}`, subject: row.title, barcode: "", previous: "", active: "",
    status: row.needsReprint ? "Αλλαγή τιμής στον κατάλογο" : "Εκκρεμεί σύγκριση τιμών"
  }));
  // Εκκρεμείς ετικέτες ραφιού (νέα είδη / αλλαγές τιμών) — εκτύπωση από το POS.
  const labelRows = (labels?.items || []).map(row => ({
    type: row.reason === "NEW_PRODUCT" ? "Ετικέτα · νέο είδος" : "Ετικέτα · νέα τιμή", key: `label-${row.barcode}`, subject: row.name ?? row.barcode,
    barcode: row.barcode, previous: money(row.previousCents), active: money(row.cents), status: "Εκτύπωση από το POS (🏷)"
  }));
  return {rows: [...shelf, ...catalogRows, ...fridgeRows, ...labelRows], hasMore: catalog.hasMore, completedAt: catalog.completedAt,
    ...(labels ? {labelsTotal: labels.total, labelsWithoutBarcode: labels.withoutBarcode} : {})};
}

export function priceCheckerReportCells(row) {
  return [row.type, row.subject, row.barcode, row.previous, row.active, row.status];
}

function csvCell(value) {
  const cell = String(value ?? "");
  const safe = /^[\s]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildPriceCheckerReportCsv(report, storeName, capturedAt) {
  const rows = [
    ["Κατάστημα", storeName],
    ["Χρόνος αναφοράς", greeceExportValue(capturedAt)],
    ...(report.hasMore ? [["Κάλυψη", "Περιλαμβάνονται οι 50 πιο πρόσφατες αλλαγές καταλόγου."]] : []),
    priceCheckerReportColumns,
    ...report.rows.map(priceCheckerReportCells)
  ];
  return "\ufeff" + rows.map(row => row.map(csvCell).join(";")).join("\r\n");
}

export function buildPriceCheckerDailyEmail(report, storeName, capturedAt) {
  const clean = value => String(value ?? "").replace(/[\r\n\u2028\u2029]+/g, " ").trim();
  const name = clean(storeName);
  const subject = `Price Checker · Ημερήσια αναφορά · ${name}`;
  const coverage = [
    ...(report.completedAt === null ? ["Εκκρεμεί ο πρώτος πλήρης έλεγχος του καταλόγου."] : []),
    ...(report.hasMore ? ["Περιλαμβάνονται οι 50 πιο πρόσφατες αλλαγές καταλόγου."] : []),
    ...(report.labelsTotal ? [`Ετικέτες ραφιού για εκτύπωση: ${report.labelsTotal}${report.labelsTotal > 50 ? " (εμφανίζονται οι 50)" : ""}. Στο POS: «🏷 … ετικέτες για εκτύπωση».`] : []),
    ...(report.labelsWithoutBarcode ? [`Είδη χωρίς barcode (χρειάζονται barcode για ετικέτα): ${report.labelsWithoutBarcode}.`] : [])
  ];
  const entries = report.rows.map(row => {
    const barcode = row.barcode ? ` (${clean(row.barcode)})` : "";
    const prices = row.previous || row.active
      ? ` · Τιμή αναφοράς ${row.previous || "—"} · Ενεργή τιμή POS ${row.active || "—"}` : "";
    return `• ${row.type}: ${clean(row.subject)}${barcode} · ${row.status}${prices}`;
  });
  const text = [
    `Κατάστημα: ${name}`,
    `Ημερήσιο στιγμιότυπο: ${greeceExportValue(capturedAt)}`,
    ...coverage,
    "",
    ...(entries.length ? entries : ["Δεν βρέθηκαν εκκρεμότητες στα διαθέσιμα στοιχεία."])
  ].join("\n");
  return {subject, text};
}
