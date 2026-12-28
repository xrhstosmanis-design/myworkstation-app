import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

// Owner rule 19/12/2026: originals only from the store's start day, recent first,
// and an XML draft for anything still without an original two days after issue.
test("original queue is limited to the store start day and serves recent documents first",async()=>{
  const src=await readFile(new URL("../src/routes/commerce-mydata-inbox.js",import.meta.url),"utf8");
  assert.match(src,/select:\{id:true,name:true,createdAt:true,company:/);
  assert.match(src,/const originalsFromDate=productionOriginals\?\(receiveFromDate\|\|\(store\.createdAt\?new Date\(store\.createdAt\)\.toLocaleDateString\("en-CA",\{timeZone:"Europe\/Athens"\}\):null\)\):null;/);
  assert.equal(src.match(/AND \(\$\{originalsFromDate\}::date IS NULL OR m\."issueDate">=\$\{originalsFromDate\}::date\)/g)?.length,2);
  // The same limit as a plain condition lets the store/date index skip older history.
  const queue=src.slice(src.indexOf('const pending=await prisma.$queryRaw`'));
  assert.ok(queue.indexOf(`AND m."issueDate">=COALESCE(\${originalsFromDate}::date,DATE '1900-01-01')`)>0);
  const order=src.indexOf('CASE WHEN ${productionOriginals} AND m."issueDate">=CURRENT_DATE-60 THEN 0 ELSE 1 END');
  assert.ok(order>0&&order<src.indexOf('CASE WHEN ${productionOriginals} AND m."rawPayload"->>\'xml\' ~* ${centralProviderPattern}'));
  assert.match(src,/source, originalsFromDate,\n/);
});
test("XML draft fallback covers any provider after two days, still from 01/12/2026",async()=>{
  const src=await readFile(new URL("../src/mydata-original.js",import.meta.url),"utf8");
  const start=src.indexOf("export async function createViewerOnlyXmlDrafts");
  const body=src.slice(start,src.indexOf("let created=0",start));
  assert.match(body,/OR m\."issueDate"<CURRENT_DATE-2\n/);
  assert.match(body,/m\."issueDate">=\$\{fallbackDraftFromDate\}::date/);
  assert.match(body,/i\."status"='RECEIVED' AND i\."attachmentId" IS NULL/);
});
