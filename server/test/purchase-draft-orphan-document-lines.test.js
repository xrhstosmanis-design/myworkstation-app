import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");

test("deleting a draft order line also removes its synced draft document copy",()=>{
  const source=read("../src/routes/purchase-orders.js");
  const fn=source.slice(source.indexOf("async function deletePurchaseLine"),source.indexOf('router.post("/:orderId/lines"'));
  assert.match(fn,/DELETE FROM "PurchaseDocumentLine" dl USING "PurchaseOrder" o,"PurchaseDocument" d WHERE o\."id"=\$\{found\.id\} AND d\."id"=to_jsonb\(o\)->>'sourceDocumentId' AND d\."status"='DRAFT' AND dl\."purchaseDocumentId"=d\."id" AND to_jsonb\(dl\)->>'purchaseOrderLineId'=\$\{current\.id\}/);
  assert.ok(fn.indexOf('"PurchaseDocumentLine"')<fn.indexOf('DELETE FROM "PurchaseOrderLine"'));
});

test("myDATA prefill drops only orphan synced copies of an empty draft before refilling",()=>{
  const source=read("../src/mydata-original.js");
  const fn=source.slice(source.indexOf("async function prefillReviewDraft"));
  const cleanup=fn.indexOf('DELETE FROM "PurchaseDocumentLine" dl');
  assert.ok(cleanup>0&&cleanup<fn.indexOf("if(counts[0]?.orders||counts[0]?.documents)return false;"));
  assert.match(fn,/if\(!counts\[0\]\?\.orders&&counts\[0\]\?\.documents\)/);
  assert.match(fn,/to_jsonb\(dl\)->>'purchaseOrderLineId' IS NOT NULL\s+AND NOT EXISTS \(SELECT 1 FROM "PurchaseOrderLine" ol WHERE ol\."id"=to_jsonb\(dl\)->>'purchaseOrderLineId'\)/);
  // Locked draft guard stays ahead of the cleanup.
  assert.ok(fn.indexOf("o.\"status\"='NEW' AND o.\"sourceType\"='POS_OCR_DRAFT' AND d.\"status\"='DRAFT'")<cleanup);
});
