import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

// 23/12/2026: πίνακες που φτιάχνονταν την ώρα που έτρεχε ο server σταμάτησαν κάθε deploy («Unreviewed database relation»).
test("the efood LAB receiver never creates its tables at runtime",async()=>{
  const source=await readFile(new URL("../src/integrations/efood/lab-receiver-postgres.js",import.meta.url),"utf8");
  const start=source.indexOf("export async function ensureEfoodLabReceiverSchema"),end=source.indexOf("export function createEfoodLabReceiverSchema");
  assert.ok(start>=0&&end>start);
  const ensure=source.slice(start,end);
  assert.doesNotMatch(ensure,/CREATE\s+(TABLE|INDEX)/i);
  assert.match(ensure,/EFOOD_LAB_RECEIVER_PENDING_REVIEW/);
  for(const route of ["../src/routes/platform-efood-integrations.js","../src/routes/efood-pelican-webhook.js"]){
    const text=await readFile(new URL(route,import.meta.url),"utf8");
    assert.doesNotMatch(text,/createEfoodLabReceiverSchema/,route);
  }
});
