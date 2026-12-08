import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import XLSX from "xlsx";
import { planCentralPromotionWorkbook, readCentralPromotionWorkbook } from "../src/services/central-promotion-workbook.js";

function excel(data, mutate = () => {}) {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet(data);
  mutate(sheet);
  XLSX.utils.book_append_sheet(workbook, sheet, "Προσφορές");
  return XLSX.write(workbook, { type: "base64", bookType: "xlsx" });
}

const example = [
  ["Barcode", "Προσφορά"],
  ["0123456789012", "-0,50"],
  ["0123456789013", "-30%"],
  ["0123456789014", "1+1"],
  ["0123456789015", "2+1"],
];
const stores = [{ id: "A", companyId: "X", name: "Αχαρνών" }, { id: "B", companyId: "Y", name: "Λυκόβρυση" }];

test("reads exact barcodes including leading zero, discounts and mixed bundles from Excel", () => {
  const rows = readCentralPromotionWorkbook(excel(example));
  assert.deepEqual(rows.map(row => row.barcode), example.slice(1).map(row => row[0]));
  assert.deepEqual(rows.map(row => row.rule), [
    { promotionType: "LEAFLET", offerMode: "DISCOUNT_AMOUNT", discountAmount: 0.5 },
    { promotionType: "LEAFLET", offerMode: "DISCOUNT_PERCENT", discountPercent: 30 },
    { promotionType: "GIFT", discountPercent: 100, saleQuantity: 1, bonusQuantity: 1 },
    { promotionType: "GIFT", discountPercent: 100, saleQuantity: 2, bonusQuantity: 1 },
  ]);
  const formatted = excel([example[0], [12345, -0.3]], sheet => {
    sheet.A2.z = "0000000000000";
    sheet.B2.z = "0%";
  });
  assert.equal(readCentralPromotionWorkbook(formatted)[0].barcode, "0000000012345");
  assert.equal(readCentralPromotionWorkbook(formatted)[0].rule.discountPercent, 30);
});

test("rejects formulas, ambiguous file rows and excess rows", () => {
  assert.throws(() => readCentralPromotionWorkbook(excel([...example, example[1]])), /Γραμμή 6/);
  const formula = excel(example, sheet => { sheet.B2.f = "1+1"; });
  assert.throws(() => readCentralPromotionWorkbook(formula), /Γραμμή 2/);
  const long = excel([example[0], ...Array.from({ length: 201 }, (_, index) => [String(1000 + index), "1+1"])]);
  assert.throws(() => readCentralPromotionWorkbook(long), /200/);
});

test("targets each barcode independently and binds preview to current store prices", () => {
  const rows = readCentralPromotionWorkbook(excel(example));
  const match = (storeId, index, retail) => ({
    storeId, id: `${storeId}-${index}`, barcode: rows[index].barcode, name: "Μπίρα", retail,
  });
  const matches = [match("A", 0, 1.65), match("B", 0, 1.80), match("A", 1, 3.75), match("B", 3, 2.50)];
  const dates = { validFrom: "2026-12-10T00:00:00Z", validUntil: "2026-12-12T00:00:00Z" };
  const { preview, companies } = planCentralPromotionWorkbook(rows, stores, matches, dates);
  assert.equal(preview.ready, 4);
  assert.equal(preview.items.filter(item => item.status === "MISSING").length, 4);
  assert.deepEqual(preview.items.filter(item => item.status === "READY").map(item => item.price), [1.2, 1.3, 2.6, null]);
  assert.equal(companies.get("Y")[1].saleQuantity, 2);
  assert.ok(!companies.get("Y")[1].giftProductIds);
  assert.notEqual(planCentralPromotionWorkbook(rows, stores, [...matches, match("A", 2, 2.40)], dates).preview.snapshot, preview.snapshot);
  const ambiguous = planCentralPromotionWorkbook(rows, stores, [...matches, { ...matches[0], id: "duplicate" }], dates);
  assert.equal(ambiguous.preview.problems.length, 1);
});

test("same-product bundles use the POS complete-group discount, with no free unit on an incomplete group", () => {
  const source = fs.readFileSync(new URL("../src/routes/store-pos.js", import.meta.url), "utf8");
  const candidate = source.match(/^function giftCandidate.*$/m)[0];
  const quote = vm.runInNewContext(`${candidate}; giftCandidate`, { money: Number, round2: n => Number(n.toFixed(2)) });
  const rows = readCentralPromotionWorkbook(excel(example));
  assert.equal(quote(rows[2].rule, 2.5, 1), null);
  assert.equal(quote(rows[2].rule, 2.5, 2).lineTotal, 2.5);
  assert.equal(quote(rows[3].rule, 2.5, 2), null);
  assert.equal(quote(rows[3].rule, 2.5, 3).lineTotal, 5);
  assert.equal(quote(rows[3].rule, 2.5, 6).lineTotal, 10);
});
