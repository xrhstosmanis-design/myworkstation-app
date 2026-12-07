import test from "node:test";
import assert from "node:assert/strict";
import {previewMyDataDispatchDraft} from "../src/services/mydata-dispatch-draft-preview.js";

const address = {street: "Δοκιμή", number: "1", postalCode: "11111", city: "Αθήνα"};
const request = {
  companyId: "company-a", noteId: "note-a", body: {
    storeId: "store-a", supplierReturn: true, series: "LAB", aa: "00012",
    issueDate: "2026-12-07", dispatchDate: "2026-12-07", dispatchTime: "12:00:00",
    issuerBranch: 0, recipientBranch: 1, vehicleNumber: "LAB", loadingAddress: address,
    deliveryAddress: {...address, number: "2"}
  }
};
const draft = {
  id: "note-a", status: "DRAFT", fiscalStatus: "NOT_SUBMITTED", direction: "OUTBOUND",
  recipientTaxId: "123456789", supplierTaxId: "123456789", issuerTaxId: "987654321",
  lines: [{itemCode: "p1", description: "Είδος", quantity: "1.250", unit: "KG"}]
};

function fixture(rows) {
  return {
    reads: 0,
    async $queryRaw(parts, ...values) {
      this.reads++;
      const sql = parts.join("?");
      assert.deepEqual(values, ["company-a", "store-a", "note-a"]);
      assert.match(sql, /s\."active"=true/);
      assert.match(sql, /sp\."companyId"=d\."companyId"/);
      assert.match(sql, /p\."companyId"=d\."companyId"/);
      assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE|ProviderOutbox|StoreIntegrationCredential/);
      return rows;
    }
  };
}

test("forms an exact quantity-only preview from the scoped draft using a single read", async () => {
  const db = fixture([draft]);
  const result = await previewMyDataDispatchDraft(db, request);
  assert.equal(db.reads, 1);
  assert.equal(result.status, "DRAFT_PREVIEW");
  assert.equal(result.fiscalStatus, "NOT_SUBMITTED");
  assert.equal(result.invoiceType, "9.3");
  assert.equal(result.movePurpose, 5);
  assert.equal(result.prepared.aa, "00012");
  assert.deepEqual(result.prepared.issuer, {vatNumber: "987654321", branch: 0});
  assert.equal(result.prepared.lines[0].quantity, "1.250");
  assert.equal(Object.hasOwn(result, "mark"), false);
});

test("rejects older non-draft states, foreign scopes, mismatched supplier and unsupported units", async () => {
  await assert.rejects(previewMyDataDispatchDraft(fixture([]), request), {status: 404});
  for (const patch of [
    {status: "FINALIZED_LOCAL"}, {status: "CANCELLED_LOCAL"}, {fiscalStatus: "SUBMITTED"},
    {direction: "INTERNAL_TRANSFER"}, {supplierTaxId: "111111111"},
    {lines: [{...draft.lines[0], unit: "PACKAGE"}]}, {lines: [{...draft.lines[0], itemCode: null}]}
  ]) {
    await assert.rejects(previewMyDataDispatchDraft(fixture([{...draft, ...patch}]), request), {status: 409});
  }
});

test("requires explicit return confirmation, canonical time and structured addresses before reading", async () => {
  const db = fixture([draft]);
  for (const patch of [
    {supplierReturn: false}, {issuerBranch: ""}, {dispatchTime: "24:00:00"},
    {issueDate: "2026-02-31"}, {dispatchDate: "2026-12-06"}, {aa: "ΔΑ-012"},
    {loadingAddress: "Ελεύθερο κείμενο"}, {issuer: {vatNumber: "111111111"}}
  ]) {
    await assert.rejects(previewMyDataDispatchDraft(db, {...request, body: {...request.body, ...patch}}), {status: 400});
  }
  assert.equal(db.reads, 0);
});
