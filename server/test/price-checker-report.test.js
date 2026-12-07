import assert from "node:assert/strict";
import test from "node:test";
import {buildPriceCheckerDailyEmail, buildPriceCheckerReport, buildPriceCheckerReportCsv} from "../../client/src/components/cloud/price-checker-report.mjs";

test("Price Checker report keeps shelf, catalog and fridge exceptions distinct and safely exports in Athens time", () => {
  const checks = [
    {barcode: "0012345678905", name: '=BAD("CSV")', status: "PRINT_REQUIRED", observedCents: 150, activeCents: 175},
    {barcode: "5201222667919", name: "Νερό", status: "PRINT_REQUIRED", printId: "prepared", observedCents: 120, activeCents: 130},
    {barcode: "999999", status: "REVIEW", observedCents: 110, activeCents: null},
    {barcode: "888888", status: "MATCH", observedCents: 150, activeCents: 150}
  ];
  const catalog = {completedAt: "2026-12-06T16:30:00Z", hasMore: true, changes: [
    {barcode: "777777", name: "Προϊόν χωρίς καρτελάκι", previousCents: 0, currentCents: 180}
  ]};
  const fridges = [{id: "1", title: "Ψυγείο ποτών", needsReprint: true},
    {id: "2", title: "Ψυγείο νερών", needsReprint: false}, {id: "3", title: "Ψυγείο γάλακτος", needsReprint: null}];
  const result = buildPriceCheckerReport({checks, catalog, fridges});
  assert.deepEqual(result.rows.map(row => row.status), ["Χρειάζεται επανεκτύπωση", "Περιμένει επιβεβαίωση τοποθέτησης",
    "Τιμή προς έλεγχο", "Έλεγχος στο ράφι", "Αλλαγή τιμής στον κατάλογο", "Εκκρεμεί σύγκριση τιμών"]);
  assert.match(result.rows[3].previous, /0,00/);
  assert.equal(result.rows[2].active, "");
  const csv = buildPriceCheckerReportCsv(result, "Διαδόχου", "2026-12-06T16:45:00Z");
  assert.ok(csv.startsWith("\ufeff"));
  assert.match(csv, /18:45/);
  assert.match(csv, /50 πιο πρόσφατες/);
  assert.match(csv, /"'=BAD\(""CSV""\)";"0012345678905"/);
  assert.doesNotMatch(csv, /888888|Ψυγείο νερών/);
});

test("Price Checker email uses the daily snapshot and identifies incomplete coverage", () => {
  const report = buildPriceCheckerReport({
    checks: [{barcode: "5201222667919", name: "Νερό\n500 ml", status: "REVIEW", observedCents: 150}],
    catalog: {completedAt: null, hasMore: true, changes: []},
    fridges: [{id: "fridge", title: "Ψυγείο ποτών", needsReprint: true}]
  });
  const message = buildPriceCheckerDailyEmail(report, "LAB\r\nΚεντρικό", "2026-12-07T06:00:57Z");
  assert.doesNotMatch(message.subject, /[\r\n]/);
  assert.match(message.subject, /LAB Κεντρικό/);
  assert.match(message.text, /08:00:57/);
  assert.match(message.text, /πρώτος πλήρης έλεγχος/);
  assert.match(message.text, /50 πιο πρόσφατες/);
  assert.match(message.text, /Νερό 500 ml \(5201222667919\)/);
  assert.match(message.text, /Ενεργή τιμή POS —/);
  assert.match(message.text, /Ψυγείο ποτών/);
  const empty = buildPriceCheckerDailyEmail({rows: [], completedAt: "2026-12-07T06:00:00Z"}, "LAB", "2026-12-07T06:00:57Z");
  assert.match(empty.text, /Δεν βρέθηκαν εκκρεμότητες στα διαθέσιμα στοιχεία/);
});
