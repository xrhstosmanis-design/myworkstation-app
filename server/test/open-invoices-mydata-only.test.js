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
  assert.equal((source.match(/\$\{openInvoiceEligible\(\)\}/g)||[]).length,1,"open invoices list");
  assert.ok(source.includes('AND d."id"=ANY(${unmatchedIds}::text[]) AND ${unsettledMyDataInvoice()}'),"payment check accepts the same myDATA-only invoices");
  assert.ok(source.includes('round(d."totalGross",2)>payment."amount"+credit."amount"'),"cent balance, no 0,0032 € leftovers");
});

test("the myDATA check runs per invoice and never scans every store",async()=>{
  const source=await readFile(new URL("../src/routes/store-transactions.js",import.meta.url),"utf8");
  const check=source.slice(source.indexOf("const unsettledMyDataInvoice="),source.indexOf("// The operator sees only"));
  assert.match(check,/WHERE a\."purchaseDocumentId"=src\."id"\)\s+--[^\n]+\n\s+--[^\n]+\n\s+OFFSET 0\s+\)/);
});
