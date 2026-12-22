import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {originalDownloadUrl,myDataOriginalRetryPending,directPdfProviderHosts,directPdfProviderRecoveryLinkPattern} from "../src/mydata-original.js";

const xml=url=>`<invoice><downloadingInvoiceUrl>${url}</downloadingInvoiceUrl></invoice>`;
const H="0123456789ABCDEF0123456789ABCDEF01234567";

test("invoiceportal, iview and rapidsign links resolve to their PDF",()=>{
  assert.equal(originalDownloadUrl(xml(`https://invoiceportal.gr/invoices/2026-${H}`),"803349623"),`https://invoiceportal.gr/invoices/2026-${H}/pdf`);
  assert.equal(originalDownloadUrl(xml(`https://www.iview.gr/EL094490520-5530-${H}`),"094490520"),`https://www.iview.gr/EL094490520-5530-${H}/pdf`);
  const rapid="HTTPS://INVOICES.RAPIDSIGN.GR/INVOICES/PREVIEW/QR/094507530/002248E4-AA01-1FD1-BFA2-C96E791E63DA";
  assert.equal(originalDownloadUrl(xml(rapid),"094507530"),"https://invoices.rapidsign.gr/INVOICES/PREVIEW/QR/094507530/002248E4-AA01-1FD1-BFA2-C96E791E63DA");
});

test("the new providers fail closed on another issuer, shape, query or host",()=>{
  const bad=(url,vat)=>assert.throws(()=>originalDownloadUrl(xml(url),vat));
  bad(`https://www.iview.gr/EL094490520-5530-${H}`,"803349623");
  bad("https://invoices.rapidsign.gr/INVOICES/PREVIEW/QR/094507530/002248E4-AA01-1FD1-BFA2-C96E791E63DA","803349623");
  bad(`https://invoiceportal.gr/invoices/2026-${H.slice(1)}`,"803349623");
  bad(`https://invoiceportal.gr/invoices/2026-${H}?x=1`,"803349623");
  bad(`https://invoiceportal.gr.evil.example/invoices/2026-${H}`,"803349623");
  bad(`http://invoiceportal.gr/invoices/2026-${H}`,"803349623");
  bad(`https://invoiceportal.gr/invoices/2026-${H}`,"80334962");
  // alphapsifiaki serves a printable HTML page, not a PDF: still unsupported.
  bad(`https://alphapsifiaki.gr/invoices/${H}`,"027055219");
});

test("links that failed as unsupported get one more bounded attempt",()=>{
  for(const host of directPdfProviderHosts){
    assert.equal(myDataOriginalRetryPending({host,attempts:3,failureStage:"other"}),true);
    assert.equal(myDataOriginalRetryPending({host,attempts:3,failureStage:"identity"}),false);
    assert.equal(myDataOriginalRetryPending({host,attempts:4,failureStage:"other"}),false);
  }
  assert.equal(myDataOriginalRetryPending({host:"alphapsifiaki.gr",attempts:3,failureStage:"other"}),false);
});

test("inbox sync rechecks those links once, also on existing XML drafts",()=>{
  const route=readFileSync(new URL("../src/routes/commerce-mydata-inbox.js",import.meta.url),"utf8");
  // The SQL literal is the exported pattern, used by the IN_REVIEW and the attempt-3 clauses.
  assert.equal(route.split("'"+directPdfProviderRecoveryLinkPattern+"'").length-1,2);
  assert.ok(route.includes("originalFailureStage'='other' AND m.\"rawPayload\"->>'xml' ~* '"+directPdfProviderRecoveryLinkPattern+"'"));
  const re=new RegExp(directPdfProviderRecoveryLinkPattern.replaceAll("[[:alnum:]_]","\\w").replaceAll("[[:space:]]","\\s"),"i");
  assert.ok(re.test(xml("HTTPS://INVOICES.RAPIDSIGN.GR/INVOICES/PREVIEW/QR/094507530/002248E4-AA01-1FD1-BFA2-C96E791E63DA")));
  assert.ok(re.test(xml(`https://www.iview.gr/EL094490520-5530-${H}`)));
  assert.ok(!re.test(xml(`https://alphapsifiaki.gr/invoices/${H}`)));
});
