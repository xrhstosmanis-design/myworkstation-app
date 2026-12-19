import assert from "node:assert/strict";
import test from "node:test";
import {fetchOriginalPdf,isEpsilonViewerRedirect,myDataViewerOnlyMessage,createViewerOnlyXmlDrafts,createStoredMyDataReviewDraft,originalDownloadUrl} from "../src/mydata-original.js";

const issuerVat = "099999999";
const original = "https://epsilondigital19.epsilonnet.gr/fd/" + "a".repeat(32) + ":177";
const row = {mark:"400000000000001",issuerVat,counterpartVat:"088888888",documentNumber:"42",
  rawPayload:{xml:`<downloadingInvoiceUrl>${original}</downloadingInvoiceUrl>`}};
const viewer = "/DocViewer/283fc237-1b59-4e49-7419-08df5a30191a";
const redirect = location => async (url, options) => {
  assert.equal(url, original + "/pdf");
  assert.equal(options.redirect, "manual");
  return new Response(null, {status: 302, headers: location ? {location} : {}});
};

test("same-host Epsilon DocViewer redirect is a viewer-only original, never followed", async () => {
  for (const location of [viewer, "https://epsilondigital19.epsilonnet.gr" + viewer]) {
    let calls = 0;
    const fetcher = async (url, options) => { calls++; return redirect(location)(url, options); };
    await assert.rejects(fetchOriginalPdf(row, fetcher), error => {
      assert.equal(error.originalStage, "viewer");
      assert.equal(error.originalHttpStatus, 302);
      assert.equal(error.message, myDataViewerOnlyMessage);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test("other Epsilon redirects stay a redirect failure", async () => {
  for (const location of [null, "https://evil.example" + viewer, "http://epsilondigital19.epsilonnet.gr" + viewer,
    "https://epsilondigital.epsilonnet.gr" + viewer, viewer + "?x=1", "/DocViewer/not-a-guid", "/fd/other"]) {
    await assert.rejects(fetchOriginalPdf(row, redirect(location)), error => {
      assert.equal(error.originalStage, "redirect");
      return true;
    });
  }
});

test("Epsilon PDF responses keep the existing identity-verified download", async () => {
  const bytes = Buffer.from("%PDF-" + "x".repeat(110));
  const result = await fetchOriginalPdf(row, async (url, options) => {
    assert.equal(options.redirect, "manual");
    return new Response(bytes, {headers: {"content-type": "application/pdf"}});
  }, async () => ({text: "099999999 088888888 400000000000001 42", pageCount: 1}));
  assert.deepEqual(result.bytes, bytes);
  assert.equal(result.identityVerified, true);
});

test("viewer predicate rejects malformed input", () => {
  const source = new URL(original);
  assert.equal(isEpsilonViewerRedirect(source, viewer), true);
  for (const bad of [undefined, "", "x".repeat(301), "https://epsilondigital19.epsilonnet.gr:8443" + viewer,
    "https://u:p@epsilondigital19.epsilonnet.gr" + viewer, viewer + "#x"]) assert.equal(isEpsilonViewerRedirect(source, bad), false);
  assert.equal(isEpsilonViewerRedirect("not a url", viewer), false);
});

test("viewer-only XML drafts allow a missing supplier, mark review rows once and stay production-only", async () => {
  const queries = [], writes = [], calls = [];
  const db = {
    $queryRaw: async (strings) => { queries.push(strings.join("?")); return [{inboxId:"a"},{inboxId:"b"},{inboxId:"c"}]; },
    $executeRaw: async (strings, ...values) => { writes.push({sql: strings.join("?"), values}); return 1; },
  };
  const result = await createViewerOnlyXmlDrafts(db, {companyId:"c",storeId:"s",source:"AADE_MYDATA_PRODUCTION",actorId:"u",
    create: async (_db, args) => {
      calls.push(args);
      if (args.inboxId === "b") return {reconciliationRequired: true};
      if (args.inboxId === "c") throw new Error("Τα αποθηκευμένα στοιχεία myDATA χρειάζονται έλεγχο");
      return {purchaseOrderId: "po"};
    }});
  assert.deepEqual(result, {created:1, failed:1});
  assert.deepEqual(calls.map(c => c.inboxId), ["a","b","c"]);
  assert.deepEqual(calls[0], {companyId:"c",storeId:"s",inboxId:"a",actorId:"u",allowMissingSupplier:true,includeCredits:true});
  const sql = queries[0];
  for (const part of [`'originalFailureStage'='viewer'`, `"attachmentId" IS NULL`, `i."status"='RECEIVED'`,
    `'mydataDraftOrderId' IS NULL`, `'viewerXmlDraftReview' IS NULL`, `"Supplier"`, `)<=1`]) assert.ok(sql.includes(part), part);
  assert.ok(!sql.includes("EXISTS"), "a missing supplier no longer blocks the draft");
  // Central fallback: invoices and credit notes, any final failure except
  // identity, link-less documents after two days, pending rechecks left alone,
  // December 2026 onwards only, and NULL-safe for rows without a stage.
  for (const part of [`'^(1[.][1-6]|2[.][1-4]|5[.][12])$'`, `'originalPending'='true'`, `"issueDate">=?::date`,
    `CURRENT_DATE-2`, `<>'identity'`, `COALESCE(m."rawPayload"->>'originalFailureStage','') IN ('transport','other')`,
    `epsilonnet[.]gr/fd/`, `>=3`]) assert.ok(sql.includes(part), part);
  assert.ok(!/->>'originalFailureStage' IN/.test(sql.replace(/COALESCE\(m\."rawPayload"->>'originalFailureStage',''\) IN/g, "")),
    "a NULL stage must never silently exclude a row");
  const marks = writes.filter(w => w.sql.includes("viewerXmlDraftReview"));
  assert.deepEqual(marks.map(w => w.values.at(-1)), ["b","c"]);
  assert.match(marks[0].values[0], /αντίστοιχη αγορά/);
  assert.ok(writes.some(w => w.sql.includes('"DocumentInbox"') && w.values.includes("b")));
  assert.ok(writes.every(w => !/PurchaseOrderLine|StockMovement|"status"='APPROVED'/.test(w.sql)));
  const none = await createViewerOnlyXmlDrafts({$queryRaw: async () => { throw new Error("no query"); }},
    {companyId:"c",storeId:"s",source:"AADE_MYDATA_SANDBOX",actorId:"u"});
  assert.deepEqual(none, {created:0, failed:0});
});

test("epsilondigital-3rd format 97 is accepted only for its exact host and format", () => {
  const link = "https://epsilondigital-3rd.epsilonnet.gr/fd/" + "b".repeat(32) + ":97";
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  assert.equal(originalDownloadUrl(xml(link), issuerVat), link + "/pdf");
  for (const bad of [link.replace(":97", ":98"), link.replace("-3rd.", "-3rdx."), link.replace("-3rd.", "-3rdpartd."),
    link + "?x=1", link.replace("/fd/", "/other/"), link.replace("https:", "http:")]) {
    assert.throws(() => originalDownloadUrl(xml(bad), issuerVat));
  }
  assert.throws(() => originalDownloadUrl(xml(link), "12345"));
});

test("stored myDATA draft accepts credit notes only for the automatic fallback", async () => {
  const row = {companyId:"c",storeId:"s",inboxId:"i",mark:"400000000000001",issuerVat:"123456789",invoiceType:"5.2",
    documentNumber:"239",issueDate:new Date("2026-12-10"),currency:"EUR",totalNet:"13.90",totalVat:"3.34",totalGross:"17.24",
    attachmentId:null,status:"RECEIVED",rawPayload:{source:"AADE_MYDATA_PRODUCTION",xml:"<InvoicesDoc/>"}};
  const tx = {
    $executeRaw: async () => 1, $executeRawUnsafe: async () => 1,
    $queryRaw: async (strings) => strings.join("?").includes('"Supplier"') ? [] : [row],
  };
  const db = {...tx, $transaction: async (fn) => fn(tx)};
  await assert.rejects(createStoredMyDataReviewDraft(db, {companyId:"c",storeId:"s",inboxId:"i",actorId:"u",allowMissingSupplier:true}),
    /χρειάζονται έλεγχο/);
  // With credits allowed the credit passes the data gate and reaches the
  // supplier rule, which still applies when a missing supplier is not allowed.
  await assert.rejects(createStoredMyDataReviewDraft(db, {companyId:"c",storeId:"s",inboxId:"i",actorId:"u",includeCredits:true}),
    /μοναδικός ενεργός προμηθευτής/);
  for (const invoiceType of ["5.3", "9.3", "8.1"]) {
    row.invoiceType = invoiceType;
    await assert.rejects(createStoredMyDataReviewDraft(db, {companyId:"c",storeId:"s",inboxId:"i",actorId:"u",includeCredits:true}),
      /χρειάζονται έλεγχο/, invoiceType);
  }
});
