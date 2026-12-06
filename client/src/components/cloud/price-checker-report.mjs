import {greeceExportValue} from "../../../../shared/greece-time.mjs";

const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
export const priceCheckerReportColumns = ["Κατηγορία", "Είδος / ψυγείο", "Barcode", "Τιμή αναφοράς", "Ενεργή τιμή POS", "Εκκρεμότητα"];
const money = cents => Number.isInteger(cents) ? euro.format(cents / 100) : "";

export function buildPriceCheckerReport({checks, catalog, fridges}) {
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
  return {rows: [...shelf, ...catalogRows, ...fridgeRows], hasMore: catalog.hasMore, completedAt: catalog.completedAt};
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
