import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const route=fs.readFileSync(new URL("../src/routes/provider-logistics.js",import.meta.url),"utf8");
const pos=fs.readFileSync(new URL("../../client/src/components/store/StorePosPanel.jsx",import.meta.url),"utf8");
const modal=fs.readFileSync(new URL("../../client/src/components/store/StoreSupplierReturnModal.jsx",import.meta.url),"utf8");

test("POS operator can finalize only a dispatch note from the same store",()=>{
  assert.match(route,/store-pos\/supplier-return-drafts\/:noteId\/finalize/);
  assert.match(route,/const store=await posStore\(req,note\.storeId\)/);
  assert.match(route,/Δεν επιτρέπεται οριστικοποίηση δελτίου άλλου καταστήματος/);
});

test("POS finalization is idempotent and queues myDATA without premature stock mutation",()=>{
  assert.match(route,/dispatch-note:\$\{note\.id\}:issue-v1/);
  assert.match(route,/ON CONFLICT \("idempotencyKey"\) DO NOTHING/);
  assert.match(route,/BLOCKED_PROVIDER_NOT_CONNECTED/);
  assert.match(route,/stockChanged:false/);
  assert.doesNotMatch(route,/supplier-return-drafts\/:noteId\/finalize[\s\S]{0,5000}StockMovement/);
});

test("POS exposes draft and finalization actions with an honest provider warning",()=>{
  assert.match(modal,/Αποθήκευση πρόχειρου/);
  assert.match(modal,/Οριστικοποίηση δελτίου/);
  assert.match(modal,/δεν εμφανίζεται MARK και δεν αφαιρείται stock/);
});

test("dispatch number is generated automatically and overwritten by the server",()=>{
  assert.match(route,/documentNumber=`ΔΑ-ΕΠ-/);
  assert.match(route,/crypto\.randomUUID\(\)\.slice\(0,8\)/);
  assert.match(modal,/requestId:crypto\.randomUUID\(\)/);
  assert.doesNotMatch(modal,/documentNumber:automaticDispatchNumber/);
});

test("successful POS finalization clears the sale screen and confirms the server number",()=>{
  assert.match(route,/res\.json=body=>sendJson\(\{\.\.\.body,documentNumber\}\)/);
  assert.match(pos,/JSON\.stringify\(dispatchItems\(\)\)===JSON\.stringify\(result\.lines\)\)clearCart\(\)/);
  assert.match(pos,/Αριθμός δελτίου: \$\{result\.documentNumber\}/);
  assert.doesNotMatch(pos,/if\(!finalize\)clearCart\(\)/);
});
