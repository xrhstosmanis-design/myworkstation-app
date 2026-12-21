import assert from "node:assert/strict";
import test from "node:test";
import {duplicateLabel} from "../src/lib/invoice-line-evidence.js";

// 21/12/2026: «πιθανό διπλό POS/myDATA» λέει ΠΟΙΟ παραστατικό θεωρεί διπλό.
test("duplicate label names series/number, date, amount and MARK",()=>{
  assert.equal(duplicateLabel({series:"01",documentNumber:"170687",issueDate:"2026-12-18T00:00:00Z",totalGross:"245.6",mark:"400001234"}),"01 170687 της 18/12/2026 (245,60 €), ΜΑΡΚ 400001234");
  assert.equal(duplicateLabel({documentNumber:null,series:null}),"χωρίς αριθμό");
});
