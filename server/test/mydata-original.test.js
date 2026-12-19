import assert from "node:assert/strict";
import test from "node:test";
import {prepareMyDataXmlReviewDraft,myDataXmlDraftProvider,originalDownloadUrl,verifyOriginalText,fetchOriginalPdf,acquireOriginal,panormouOriginalStoreId,providerOriginalRecoveryLinkPattern} from "../src/mydata-original.js";

test("Megasoft appends the PDF suffix to the exact InvoiceLink query value", () => {
  const link = "https://invoicelink.megasoft.gr/invoiceinspect/qr?QrCode=" + "A".repeat(100);
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  const issuer = "099999999";
  assert.equal(originalDownloadUrl(xml(link), issuer, panormouOriginalStoreId), link + "/pdf");
  assert.equal(originalDownloadUrl(xml(link + "/pdf"), issuer, panormouOriginalStoreId), link + "/pdf");
  for (const invalid of [link + "&amp;extra=1", link + "/", link + "#x", link.replace(".gr/", ".gr.example/")]) {
    assert.throws(() => originalDownloadUrl(xml(invalid), issuer, panormouOriginalStoreId));
  }
  assert.equal(originalDownloadUrl(xml(link), issuer, "another-store"), link + "/pdf");
  assert.throws(() => originalDownloadUrl(xml(link), ""));
});

test("Primer follows only the provider's exact same-invoice PDF redirect", async () => {
  const token = "A".repeat(40);
  const source = `https://mydata.primer.gr/${token}`;
  const target = `https://mydata-backend.primer.gr/invoice/${token}/pdf`;
  const identity = {mark:"12345",issuerVat:"099999999",counterpartVat:"088888888",documentNumber:"123"};
  const invoice = {...identity,storeId:panormouOriginalStoreId,rawPayload:{xml:`<downloadingInvoiceUrl>${source}</downloadingInvoiceUrl>`}};
  const reader = async () => ({text:Object.values(identity).join(" "),pageCount:1});
  const bytes = Buffer.from("%PDF-" + "x".repeat(110));
  const calls = [];
  const result = await fetchOriginalPdf(invoice, async (url, {redirect}) => {
    calls.push([url,redirect]);
    return url === target
      ? new Response(bytes,{headers:{"content-type":"application/pdf"}})
      : new Response(null,{status:301,headers:{location:target}});
  }, reader);
  assert.deepEqual(calls,[[source+"/pdf","manual"],[target,"error"]]);
  assert.deepEqual(result.bytes,bytes);
  assert.equal(originalDownloadUrl(invoice.rawPayload.xml,invoice.issuerVat,"other-store"), source+"/pdf");
  for (const location of [target.replace(".gr/",".gr.example/"),target.replace(token,"B".repeat(40)),target+"?extra=1"]) {
    let requests = 0;
    await assert.rejects(fetchOriginalPdf(invoice, async () => {
      requests++;
      return new Response(null,{status:301,headers:{location}});
    }, reader), /μη αναμενόμενη ανακατεύθυνση/);
    assert.equal(requests,1);
  }
});
const base="https://einvoice.impact.gr/p/EL099999999/"+ "A".repeat(40)+"/"+"B".repeat(32);
const row={inboxId:"inbox",issuerVat:"099999999",counterpartVat:"088888888",mark:"400000000000001",documentNumber:"42",totalGross:"12.4",status:"RECEIVED",invoiceType:"1.1",currency:"EUR",issueDate:"2026-09-28",rawPayload:{xml:`<invoice><downloadingInvoiceUrl>${base}</downloadingInvoiceUrl></invoice>`}};
test("invoice number accepts leading zero padding without relaxing MARK or VAT",()=>{
  const identity="099999999 088888888 400000000000001";
  assert.doesNotThrow(()=>verifyOriginalText(identity+" ΤΔΑ0000042",row));
  assert.doesNotThrow(()=>verifyOriginalText(identity+" ΤΔΑ42",{...row,documentNumber:"0000042"}));
  assert.doesNotThrow(()=>verifyOriginalText(identity+" 0009007199254740993",{...row,documentNumber:"9007199254740993"}));
  for(const number of ["142","420","00043","9007199254740992"]){
    const expected=number.length>10?"9007199254740993":"42";
    assert.throws(()=>verifyOriginalText(identity+" ΤΔΑ"+number,{...row,documentNumber:expected}),/δεν επιβεβαιώνει/);
  }
  for(const field of [row.mark,row.issuerVat,row.counterpartVat]){
    assert.throws(()=>verifyOriginalText(identity.replace(field,"0"+field)+" ΤΔΑ0000042",row),/δεν επιβεβαιώνει/);
    assert.throws(()=>verifyOriginalText(identity.replace(field,field.slice(1))+" ΤΔΑ0000042",row),/δεν επιβεβαιώνει/);
  }
  for(const number of ["",null,undefined,"42A"]){
    assert.throws(()=>verifyOriginalText(identity+" ΤΔΑ0000042",{...row,documentNumber:number}),/δεν επιβεβαιώνει/);
  }
});
test("provider adapter rejects arbitrary hosts, credentials, redirects targets and wrong issuer",()=>{
  assert.equal(originalDownloadUrl(row.rawPayload.xml,row.issuerVat),base+"/pdf");
  for(const url of [base.replace("https:","http:"),base.replace("einvoice.impact.gr","127.0.0.1"),base.replace("einvoice.impact.gr","einvoice.impact.gr.evil.test"),base.replace("//","//user:pass@"),base+"?redirect=evil",base.replace("099999999","088888888")])assert.throws(()=>originalDownloadUrl(`<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`,row.issuerVat));
  assert.throws(()=>originalDownloadUrl("<qrCodeUrl>https://mydatapi.aade.gr</qrCodeUrl>",row.issuerVat),/δεν έχει/);
});
test("S1 original accepts only the issuer-bound canonical provider URL", async () => {
  const original=base.replace("einvoice.impact.gr","einvoice.s1ecos.gr");
  const xml=url=>`<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  assert.equal(originalDownloadUrl(xml(original),row.issuerVat),original+"/pdf");
  assert.equal(originalDownloadUrl(xml(original+"/"),row.issuerVat),original+"/pdf");
  for(const url of [original.replace("https:","http:"),original.replace("s1ecos.gr","s1ecos.gr.evil.test"),original.replace("s1ecos.gr","other.s1ecos.gr"),original.replace("099999999","088888888"),original.replace("/p/","/v/"),original.slice(0,-1),original+"/pdf",original.replace("https://","https://user:pass@"),original.replace(".gr/",".gr:8443/"),original+"?redirect=evil",original+"#fragment",original.replace("s1ecos","s1\necos"),original.replace("/EL","/E&#9;L"),original.replace("/EL","/E%09L")]){
    assert.throws(()=>originalDownloadUrl(xml(url),row.issuerVat));
  }
  const bytes=Buffer.from("%PDF-"+"x".repeat(110));
  const calls=[];
  const result=await fetchOriginalPdf({...row,rawPayload:{xml:xml(original)}},async(url,options)=>{
    calls.push(url);assert.equal(options.redirect,"error");
    return new Response(bytes,{headers:{"content-type":"application/pdf"}});
  },async()=>({text:`${row.mark} ${row.issuerVat} ${row.counterpartVat} ${row.documentNumber}`,pageCount:2}));
  assert.deepEqual(calls,[original+"/pdf"]);
  assert.equal(result.pageCount,2);assert.deepEqual(result.bytes,bytes);
});
test("verified original provider profiles use exact bounded paths and preserve PDF identity guards", async () => {
  const einvoicing="https://e-invoicing.gr/edocuments/ViewInvoice/-1/12345678-abcd-1234-abcd-123456789abc_Ab123456";
  const vs="https://vs.gr/iv/invoice/download/Ab12_3/Ab12_3~k1~"+"a".repeat(40)+"~"+"B".repeat(43);
  const onesign="https://onesign-api.onesys.gr/invoice/public/download/123456789";
  const xml=url=>`<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  const bytes=Buffer.from("%PDF-"+"x".repeat(110));
  for(const original of [einvoicing,einvoicing.slice(0,-1),einvoicing.slice(0,-2),vs,onesign]){
    const expected=original+(original===onesign?"":"/pdf");
    for(const suffix of ["","/"])assert.equal(originalDownloadUrl(xml(original+suffix),row.issuerVat),expected);
    const calls=[];
    const transport=async(url,options)=>{calls.push(url);assert.equal(options.redirect,"error");return new Response(bytes,{headers:{"content-type":"application/pdf"}})};
    const providerRow={...row,rawPayload:{xml:xml(original)}};
    const result=await fetchOriginalPdf(providerRow,transport,async()=>({text:`${row.mark} ${row.issuerVat} ${row.counterpartVat} ${row.documentNumber}`,pageCount:1}));
    assert.deepEqual(calls,[expected]);assert.deepEqual(result.bytes,bytes);assert.equal(result.pageCount,1);
    await assert.rejects(fetchOriginalPdf(providerRow,transport,async()=>({text:`${row.mark} ${row.counterpartVat} ${row.documentNumber}`,pageCount:1}),async()=>null),/δεν επιβεβαιώνει/);
    for(const bad of [original.replace("https:","http:"),original.replace("https://","https://user:pass@"),original.replace(new URL(original).hostname,new URL(original).hostname+".evil.test"),original.replace(new URL(original).hostname,new URL(original).hostname+":8443"),original+"?x=1",original+"#fragment",original.replace("https://","https://\n"),original+"/pdf"]){
      assert.throws(()=>originalDownloadUrl(xml(bad),row.issuerVat));
    }
    assert.throws(()=>originalDownloadUrl(xml(original),"invalid"));
  }
  for(const bad of [einvoicing.slice(0,-3),einvoicing+"9",einvoicing.replace("/-1/","/1/"),einvoicing.replace("12345678-","1234567-"),vs.replace("/Ab12_3~","/Cd34_3~"),vs.replace("~k1~","~k2~"),vs.slice(0,-1),vs+"B",vs.replace("a".repeat(40),"a".repeat(39)),onesign.replace("123456789","1".repeat(21)),onesign.replace("123456789","-123"),onesign.replace("123456789","12abc")]){
    assert.throws(()=>originalDownloadUrl(xml(bad),row.issuerVat));
  }
});
test("Epsilon Digital original uses a restricted provider URL and verifies PDF identity", async () => {
  const original = "https://epsilondigital.epsilonnet.gr/fd/" + "a".repeat(32) + ":8";
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  const epsilonRow = {...row, rawPayload: {xml: xml(original)}};
  assert.equal(originalDownloadUrl(xml(original), row.issuerVat), original + "/pdf");
  for (const url of [original + "?redirect=1", original.replace(".gr/", ".gr.example/"), original.replace("/fd/", "/other/")]) {
    assert.throws(() => originalDownloadUrl(xml(url), row.issuerVat));
  }
  const bytes = Buffer.from("%PDF-" + "x".repeat(110));
  const fetchPdf = async (url, options) => {
    assert.equal(url, original + "/pdf");
    assert.equal(options.redirect, "manual");
    return new Response(bytes, {headers: {"content-type": "application/pdf"}});
  };
  const text = "099999999 088888888 400000000000001 42";
  const result = await fetchOriginalPdf(epsilonRow, fetchPdf, async () => ({text, pageCount: 1}));
  assert.deepEqual(result.bytes, bytes);
  await assert.rejects(fetchOriginalPdf(epsilonRow, fetchPdf, async () => ({text: text.replace(row.mark, "0"), pageCount: 1})), /δεν επιβεβαιώνει/);
});
test("only verified provider host and path combinations are allowed for inbound PDFs", () => {
  const short = "a".repeat(32);
  const uuid = "12345678-1234-1234-1234-123456789abc";
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  const eInvoicing = `https://e-invoicing.gr/edocuments/ViewInvoice/-1/${uuid}_abc1234`;
  const vitality = `https://vs.gr/iv/invoice/download/test_1/test_1~k1~${"a".repeat(40)}~${"x".repeat(43)}`;
  const providers = [
    base.replace("einvoice.impact.gr", "einvoice.s1ecos.gr"),
    `https://epsilondigital3.epsilonnet.gr/fd/${short}:84`,
    `https://epsilondigital14.epsilonnet.gr/fd/${short}:160`,
    `https://epsilondigital22.epsilonnet.gr/fd/${short}:190`,
    `https://epsilondigital-enetgroup.epsilonnet.gr/fd/${short}:107`,
    `https://epsilondigital-nbg.epsilonnet.gr/fd/${short}:109`,
    `https://epsilondigitalsmart10.epsilonnet.gr/fd/${short}:227`,
    `https://epsilondigitalsmart9.epsilonnet.gr/fd/${short}:217`,
    `https://epsilondigital2.epsilonnet.gr/fd/${short}:72`,
    `https://epsilondigital18.epsilonnet.gr/fd/${short}:172`,
    `https://epsilondigital-3rdpartd.epsilonnet.gr/fd/${short}:159`,
    `https://epsilondigital24.epsilonnet.gr/fd/${short}:209`,
    eInvoicing,
    vitality,
  ];
  for (const url of providers) {
    assert.equal(originalDownloadUrl(xml(url), row.issuerVat), url + "/pdf");
    assert.throws(() => originalDownloadUrl(xml(url + "?x=1"), row.issuerVat));
  }
  for (const url of [
    providers[0].replace(row.issuerVat, row.counterpartVat),
    providers[1].replace(":84", ":160"),
    providers[1].replace("epsilondigital3", "epsilondigital23"),
    providers[4].replace("epsilonnet.gr", "epsilonnet.gr.example"),
    `https://epsilondigitalsmart9.epsilonnet.gr/fd/${short}:227`,
    eInvoicing.replace("/-1/", "/1/"),
    vitality.replace("/test_1~", "/test_2~"),
  ]) {
    assert.throws(() => originalDownloadUrl(xml(url), row.issuerVat));
  }
});
test("download accepts bounded real PDF bytes only and verifies invoice identity",async()=>{
  const bytes=Buffer.from("%PDF-"+ "x".repeat(110)),text="099999999 088888888 400000000000001 42";
  const reader=async()=>({text,pageCount:1});
  let options;
  const result=await fetchOriginalPdf(row,async(url,opts)=>{assert.equal(url,base+"/pdf");options=opts;return new Response(bytes,{headers:{"content-type":"application/pdf"}})},reader);
  assert.equal(options.redirect,"error");assert.equal(result.bytes.length,115);
  await assert.rejects(fetchOriginalPdf(row,async()=>new Response("<html>login</html>",{headers:{"content-type":"text/html"}}),reader),/PDF/);
  await assert.rejects(fetchOriginalPdf(row,async()=>new Response(bytes,{headers:{"content-type":"application/pdf","content-length":"3400001"}}),reader),/3,4/);
  for(const field of ["099999999","088888888","400000000000001","42"])assert.throws(()=>verifyOriginalText(text.replace(field,"different"),row),/δεν επιβεβαιώνει/);
});
test("one original, job and editable draft are reused; deletion and tenant mismatch cannot recreate",async()=>{
  let exists=true,attached=null,job=null,order=null,downloads=0;
  const writes=[];
  const tx={async $queryRaw(strings,...values){
    const sql=strings.join("?");
    if(sql.includes("pg_advisory_xact_lock"))return [];
    if(sql.includes('FROM "MyDataInboundDocument"'))return [{...row,companyId:"company",storeId:"store",inboxId:"inbox",attachmentId:attached,mimeType:"application/pdf",jobDocumentId:job?.purchaseDocumentId||null,rawPayload:{}}];
    if(sql.includes('AS "orderId"'))return order&&job?.purchaseDocumentId?[{orderId:order.id,documentId:job.purchaseDocumentId,status:"NEW",documentStatus:"DRAFT",lineCount:0,documentNumber:"A 42",documentDate:row.issueDate,totalGross:row.totalGross}]:[];
    if(sql.includes('FROM "DocumentInbox"')){assert.deepEqual(values,["inbox","company","store"]);return exists?[{id:"inbox",status:"IN_REVIEW",attachmentId:attached}]:[]}
    if(sql.includes('FROM "AiReaderJob"'))return job?[job]:[];
    if(sql.includes('FROM "Supplier"'))return [{id:"supplier"}];
    if(sql.includes('FROM "PurchaseOrder"'))return order?[order]:[];
    if(sql.includes('FROM "PurchaseDocument"'))return [];
    throw new Error(sql);
  },async $executeRaw(strings,...values){
    const sql=strings.join("?");writes.push({sql,values});
    if(sql.startsWith('INSERT INTO "AiReaderJob"'))job={id:values[0],purchaseDocumentId:null};
    if(sql.startsWith('INSERT INTO "PurchaseOrder"'))order={id:values[0],status:"NEW"};
    if(sql.startsWith('UPDATE "AiReaderJob"'))job.purchaseDocumentId=values[0];
    if(sql.startsWith('UPDATE "DocumentInbox"')&&values[0]!=="myDATA • MARK "+row.mark+" • Πρόχειρο στις Παραγγελίες & Αγορές — Ανάγνωση από βοηθό")attached=values[0];
  }};
  const prisma={async $executeRawUnsafe(sql){assert.match(sql,/^(CREATE |ALTER TABLE IF EXISTS "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0$)/)},async $queryRaw(strings,...values){assert.deepEqual(values,["company","store","inbox"]);return exists?[{...row,attachmentId:attached}]:[]},async $transaction(fn){return fn(tx)}};
  const download=async()=>{downloads++;return {bytes:Buffer.from("%PDF-fixture"),checksum:"checksum",filename:"fixture.pdf",text:"source",pageCount:1}};
  const run=()=>acquireOriginal(prisma,"company","store","inbox","owner",true,download);
  // First lock is for attachment acquisition, then the draft helper reads the updated attachment.
  const query=tx.$queryRaw;let initial=true;
  tx.$queryRaw=async(strings,...values)=>{if(initial&&strings.join("?").includes('FROM "DocumentInbox"')){initial=false;return [{id:"inbox",status:"RECEIVED",attachmentId:null}]}return query(strings,...values)};
  const first=await run();assert.equal(first.downloaded,true);assert.ok(first.purchaseOrderId);
  assert.equal(writes.filter(w=>w.sql.includes('INSERT INTO "AiReaderJob"')).length,1);
  assert.equal(writes.filter(w=>w.sql.includes('INSERT INTO "PurchaseOrder"')).length,1);
  assert.equal(writes.some(w=>/StockMovement|StoreTransaction|PurchaseOrderLine|INSERT INTO "Product"/.test(w.sql)),false);
  const count=writes.length;const second=await run();assert.equal(second.purchaseOrderId,first.purchaseOrderId);assert.equal(downloads,1);assert.equal(writes.length,count);
  order=null;await assert.rejects(run(),/διαγραφεί/);assert.equal(writes.length,count);
  exists=false;await assert.rejects(run(),e=>e.status===404);assert.equal(writes.length,count);
});

test("provider timeout is actionable and never starts an attachment transaction",async()=>{
  const timeout=()=>{throw new DOMException("late provider","TimeoutError")};
  await assert.rejects(fetchOriginalPdf(row,timeout),e=>e.status===504&&/45/.test(e.message)&&/πάροχος/.test(e.message));
  const response=async()=>({ok:true,headers:new Headers({"content-type":"application/pdf"}),body:{async *[Symbol.asyncIterator](){timeout()}}});
  await assert.rejects(fetchOriginalPdf(row,response),e=>e.status===504);
  let transactions=0;
  const prisma={$executeRawUnsafe:async sql=>assert.match(sql,/^(CREATE |ALTER TABLE IF EXISTS "PurchaseOrder" ADD COLUMN IF NOT EXISTS "reopenVersion" INTEGER NOT NULL DEFAULT 0$)/),$queryRaw:async()=>[row],$transaction:async()=>{transactions++;throw Error("unexpected write")}};
  await assert.rejects(acquireOriginal(prisma,"company","store","inbox","owner",true,r=>fetchOriginalPdf(r,timeout)),e=>e.status===504);
  assert.equal(transactions,0);
  const mismatch=Object.assign(new Error("identity mismatch"),{status:409});
  await assert.rejects(fetchOriginalPdf(row,()=>{throw mismatch}),e=>e===mismatch);
});

test("aborted response body retains the provider deadline diagnosis",async t=>{
  t.mock.method(AbortSignal,"timeout",()=>AbortSignal.abort(new DOMException("deadline","TimeoutError")));
  const response=async()=>({ok:true,headers:new Headers({"content-type":"application/pdf"}),body:{async *[Symbol.asyncIterator](){throw new DOMException("body cancelled","AbortError")}}});
  await assert.rejects(fetchOriginalPdf(row,response),e=>e.status===504&&/45/.test(e.message));
});

test("recipient viewer URLs identify XML drafts without entering original PDF acquisition", () => {
  const vat = "099999999";
  const xml = url => `<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl>`;
  const parochos = "https://beta-srv.parochos.gr/FileDocument/Get/01234567-89ab-cdef-0123-456789abcdef";
  const panormouParochos = "https://srv2.parochos.gr/fd/0123456789abcdef0123456789abcdef:1";
  assert.equal(myDataXmlDraftProvider(xml(panormouParochos), vat), "PAROCHOS");
  assert.equal(myDataXmlDraftProvider(xml(panormouParochos + "/pdf"), vat), null);
  const invosign = "https://invosign.gr/viewinvoice.php?afm=EL099999999&amp;file=sample&amp;gvsenc=fixture";
  assert.equal(myDataXmlDraftProvider(xml(parochos), vat), "PAROCHOS");
  assert.equal(myDataXmlDraftProvider(xml(invosign), vat), "INVOSIGN");
  for (const url of [parochos, panormouParochos, invosign]) assert.throws(() => originalDownloadUrl(xml(url), vat));
  for (const url of [parochos + "/pdf", invosign + "&amp;file=second", invosign.replace(vat,"088888888"),
    invosign.replace("invosign.gr", "invosign.gr.example"), parochos.replace("https:", "http:")]) {
    assert.equal(myDataXmlDraftProvider(xml(url), vat), null);
  }
});

test("XML intake records a single review draft without an original attachment or AI job", async () => {
  const writes=[];
  const source={...row,id:"source",companyId:"company",storeId:"lab",inboxId:"inbox",rawPayload:{xml:"<invoice/>"}};
  let orderId,documentId;
  const tx={
    async $queryRaw(strings){
      const sql=strings.join("?");
      if(sql.includes('pg_advisory_xact_lock'))return [];
      if(sql.includes('FROM "DocumentInbox"'))return [{id:source.inboxId,status:orderId?"IN_REVIEW":"RECEIVED",attachmentId:null}];
      if(sql.includes('FROM "MyDataInboundDocument"'))return [source];
      if(sql.includes('AS "orderId"'))return orderId?[{orderId,documentId,status:"NEW",documentStatus:"DRAFT",lineCount:0}]:[];
      if(sql.includes('FROM "Supplier"'))return [{id:"supplier"}];
      if(sql.includes('FROM "PurchaseOrder"'))return orderId?[{id:orderId,documentId,supplierId:"supplier",status:"NEW"}]:[];
      if(sql.includes('FROM "PurchaseDocument"')||sql.includes('FROM "PurchaseOrderLine"'))return [];
      throw new Error(sql);
    },
    async $executeRaw(strings,...values){
      const sql=strings.join("?");writes.push(sql);
      if(sql.startsWith('INSERT INTO "PurchaseDocument"'))documentId=values[0];
      if(sql.startsWith('INSERT INTO "PurchaseOrder"'))orderId=values[0];
      if(sql.startsWith('UPDATE "MyDataInboundDocument"')&&typeof values[0]==="string"&&values[0].startsWith("{")){
        Object.assign(source.rawPayload,JSON.parse(values[0]));
      }
    }
  };
  const run=()=>prepareMyDataXmlReviewDraft(tx,source,"owner","INVOSIGN");
  assert.ok((await run()).purchaseOrderId);
  assert.equal(source.rawPayload.mydataDraftSource,"AADE_XML");
  assert.equal(source.rawPayload.originalDownloaded,undefined);
  assert.equal(writes.filter(sql=>sql.startsWith('INSERT INTO "PurchaseOrder"')).length,1);
  assert.equal(writes.some(sql=>/DocumentAttachment|AiReaderJob|StoreTransaction|StockMovement/.test(sql)),false);
  assert.equal((await run()).purchaseOrderId,orderId);
  assert.equal(writes.filter(sql=>sql.startsWith('INSERT INTO "PurchaseOrder"')).length,1);
});

test("November Panormou recovery admits the exact two already supported Epsilon formats", () => {
  const options = {storeId:panormouOriginalStoreId,includePanormouNovemberEpsilon:true};
  const pattern = settings => new RegExp(providerOriginalRecoveryLinkPattern(settings)
    .replaceAll("[[:alnum:]_]", "[a-z0-9_]").replaceAll("[[:space:]]", "\\s"),"i");
  for(const [host,format] of [["epsilondigital9.epsilonnet.gr","145"],["epsilondigital-3rdparte.epsilonnet.gr","169"]]){
    const link = `https://${host}/fd/${"a".repeat(32)}:${format}`;
    const xml = `<downloadingInvoiceUrl>${link}</downloadingInvoiceUrl>`;
    assert.match(xml,pattern(options));
    assert.doesNotMatch(xml,pattern({storeId:panormouOriginalStoreId}));
    assert.doesNotMatch(xml,pattern({...options,storeId:"other"}));
    assert.equal(originalDownloadUrl(xml,"099999999"),link+"/pdf");
  }
});

test("impact prints series digits before the padded number; MARK and VAT stay exact",async()=>{
  const {printedDocumentNumberMatches}=await import("../src/mydata-original.js");
  const identity="099999999 088888888 400000000000001";
  // Observed: series 410 / number 2777 printed as 4100002777; series ΤΔΑ1 / 57387 as 1057387.
  assert.doesNotThrow(()=>verifyOriginalText(identity+" 4100002777",{...row,series:"410",documentNumber:"2777"}));
  assert.doesNotThrow(()=>verifyOriginalText(identity+" 2010001923",{...row,series:"201",documentNumber:"1923"}));
  assert.doesNotThrow(()=>verifyOriginalText(identity+" 1057387",{...row,series:"ΤΔΑ1",documentNumber:"57387"}));
  // Different number, different series digits, or no series do not match.
  for(const [token,series,number] of [["4100002778","410","2777"],["4110002777","410","2777"],["4100002777","","2777"],["410","410","0"]]){
    assert.equal(printedDocumentNumberMatches(token.match(/[0-9]+/g),{series,documentNumber:number}),false,token);
  }
  assert.throws(()=>verifyOriginalText(identity.replace("400000000000001","400000000000002")+" 4100002777",{...row,series:"410",documentNumber:"2777"}),/δεν επιβεβαιώνει/);
  // Existing exact and zero-padded behaviour is preserved.
  assert.equal(printedDocumentNumberMatches(["0000042"],{series:"Α",documentNumber:"42"}),true);
  assert.equal(printedDocumentNumberMatches(["142"],{series:"Α",documentNumber:"42"}),false);
});
