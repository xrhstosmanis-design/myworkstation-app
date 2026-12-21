import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

// 21/12/2026: an unpaid invoice that arrived only through myDATA (settlementMode
// NULL) must be listed and payable as an open invoice, with the same guard in the
// list and in the payment check.
test("open invoices list and payment check share the myDATA-only eligibility",async()=>{
  const source=await readFile(new URL("../src/routes/store-transactions.js",import.meta.url),"utf8");
  const fragment=source.slice(source.indexOf("const openInvoiceEligible="),source.indexOf("// The operator sees only the still allocatable balance"));
  for(const guard of ['COALESCE(d."settlementMode",\'\')=\'CREDIT\'','d."settlementMode" IS NULL AND d."status"=\'APPROVED\'','o."status"=\'INVOICED\'','"MyDataInboundDocument" m','src."paymentTransactionId" IS NULL',
    'other."status"=\'APPROVED\'','paid."reversedAt" IS NULL'])assert.ok(fragment.includes(guard),guard);
  assert.equal((source.match(/\$\{openInvoiceEligible\(\)\}/g)||[]).length,2,"list and payment validation");
  assert.ok(source.includes('round(d."totalGross",2)>payment."amount"+credit."amount"'),"cent balance, no 0,0032 € leftovers");
});
