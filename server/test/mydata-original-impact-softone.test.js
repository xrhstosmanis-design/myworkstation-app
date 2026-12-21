import assert from "node:assert/strict";
import test from "node:test";
import {fetchOriginalPdf,impactViewerOriginalUrl} from "../src/mydata-original.js";

// ΜΑΝΤΖΙΛΑΣ (SoftOne via Impact): /pdf gives no PDF; the viewer page links the
// issuer's TradeDoc.pdf on its SoftOne cloud host.
const viewer="https://einvoice.impact.gr/p/EL081565488/"+"ACF686144840DA70C804C1F199A1379F1C7A2586"+"/"+"F90CFC0408CE4F5BA9DDD61B6AB04871";
const trade="https://401019842011.oncloud.gr/s1services/ecos?cid="+"3".repeat(32)+"&sales=1&tradeid=TkRJME1UVTdNalk1TUE9PQ==&filename=TradeDoc.pdf";
const html=link=>`<html><a href="https://einvoice.impact.gr/">x</a><a href="${link.replace(/&/g,"&amp;")}#zoom=FitH">PDF</a></html>`;
const row={mark:"400016246000001",issuerVat:"081565488",counterpartVat:"802523158",series:"00ΠΔΓ",documentNumber:"5090",rawPayload:{xml:`<downloadingInvoiceUrl>${viewer}</downloadingInvoiceUrl>`}};
const reader=async()=>({text:`${row.mark} ${row.issuerVat} ${row.counterpartVat} 5090`,pageCount:1});
const bytes=Buffer.from("%PDF-"+"x".repeat(110));

test("accepts exactly one SoftOne TradeDoc.pdf link and nothing else",()=>{
  assert.equal(impactViewerOriginalUrl(html(trade)),trade);
  assert.equal(impactViewerOriginalUrl(html(trade)+html(trade)),trade);
  assert.equal(impactViewerOriginalUrl(html(trade)+html(trade.replace("401019842011","401019842012"))),null);
  for(const bad of [trade.replace("https:","http:"),trade.replace("oncloud.gr","oncloud.gr.evil.test"),trade.replace("TradeDoc.pdf","Other.pdf"),trade.replace("401019842011.","evil.")])
    assert.equal(impactViewerOriginalUrl(html(bad)),null);
});

test("falls back from a failed Impact /pdf to the viewer's TradeDoc.pdf and keeps the identity check",async()=>{
  const calls=[];
  const transport=async(url,options)=>{
    calls.push(url);assert.equal(options.redirect,"error");
    if(url===viewer+"/pdf")return new Response("error",{status:500,headers:{"content-type":"text/html"}});
    if(url===viewer)return new Response(html(trade),{headers:{"content-type":"text/html; charset=utf-8"}});
    if(url===trade)return new Response(bytes,{headers:{"content-type":"application/octet-stream"}});
    throw new Error("unexpected "+url);
  };
  const result=await fetchOriginalPdf(row,transport,reader);
  assert.deepEqual(calls,[viewer+"/pdf",viewer,trade]);
  assert.deepEqual(result.bytes,bytes);
  await assert.rejects(fetchOriginalPdf(row,transport,async()=>({text:`${row.mark} ${row.counterpartVat} 5090`,pageCount:1}),async()=>null),/δεν επιβεβαιώνει/);
});

test("without a SoftOne link the original failure is reported as before",async()=>{
  const transport=async url=>url.endsWith("/pdf")
    ? new Response("error",{status:500,headers:{"content-type":"text/html"}})
    : new Response("<html>no link</html>",{headers:{"content-type":"text/html"}});
  await assert.rejects(fetchOriginalPdf(row,transport,reader),error=>error.originalStage==="http");
});

test("the pending-originals query gives XML drafts one bounded Impact recheck",async()=>{
  const {readFile}=await import("node:fs/promises");
  const source=await readFile(new URL("../src/routes/commerce-mydata-inbox.js",import.meta.url),"utf8");
  const head=source.slice(source.indexOf("const pending=await prisma.$queryRaw"),source.indexOf("ORDER BY",source.indexOf("const pending=await prisma.$queryRaw")));
  for(const part of [`i."status"='RECEIVED' OR (`,`i."status"='IN_REVIEW'`,`'mydataDraftOrderId' IS NOT NULL`,
    `COALESCE((m."rawPayload"->>'originalAttempts')::int,0)=3`,`einvoice[.](?:impact|s1ecos)[.]gr/p/`])assert.ok(head.includes(part),part);
});
