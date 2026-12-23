import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import test from "node:test";
import {build} from "esbuild";
import {JSDOM} from "jsdom";
import {normalizeEfoodWebhook} from "../src/integrations/efood/foundation.js";
import {buildEfoodOrderSnapshot,isEquivalentEfoodRetry,nextEfoodLabOrder} from "../src/integrations/efood/lab-receiver.js";

const body=(status,extra={})=>({order_id:"uuid-1",order_code:"725791434",status,client:{store_id:"9344842"},items:[{sku:"SLL45E",name:"Mustard",barcode:["05201050130791"],pricing:{quantity:2,unit_price:4.6}}],payment:{type:"PAID",order_total:9.2},customer:{first_name:"PRIVATE_NAME",phone:"PRIVATE_PHONE"},...extra});
const snap=payload=>buildEfoodOrderSnapshot(payload,normalizeEfoodWebhook(payload));
const step=(order,payload)=>nextEfoodLabOrder(order,normalizeEfoodWebhook(payload).status,snap(payload));

test("snapshot keeps products and declared amounts but no customer data",()=>{
  const value=snap(body("READY_FOR_PICKUP"));
  assert.equal(value.displayCode,"725791434");assert.equal(value.totalCents,920);assert.equal(value.paymentType,"PAID");
  assert.equal(value.lines[0].quantity,2);assert.deepEqual(value.lines[0].barcodes,["05201050130791"]);
  assert.doesNotMatch(JSON.stringify(value),/PRIVATE_/);
  assert.equal(snap({order:{id:"n",status:"CANCELLED",order_code:"N1"},store_id:"9344842"}).displayCode,"N1");
  assert.equal(snap(body("READY_FOR_PICKUP",{payment:{order_total:"abc"}})).totalCents,null);
});

test("cancelled and delivered orders never reopen in any arrival order",()=>{
  const ready=step(null,body("READY_FOR_PICKUP"));assert.equal(ready.status,"READY_FOR_PICKUP");
  const cancelled=step(ready,body("CANCELLED"));assert.equal(cancelled.status,"CANCELLED");assert.equal(cancelled.lines.length,1);
  assert.equal(step(cancelled,body("READY_FOR_PICKUP")).status,"CANCELLED");
  const late=step(cancelled,body("DELIVERED"));assert.equal(late.status,"CANCELLED");assert.equal(late.attention,"DELIVERED_AFTER_CANCELLED");
  const early=step(null,body("CANCELLED",{items:[]}));assert.equal(early.lines.length,0);
  const after=step(early,body("READY_FOR_PICKUP"));assert.equal(after.status,"CANCELLED");assert.equal(after.lines.length,1);
  const delivered=step(ready,body("DELIVERED",{items:[]}));assert.equal(delivered.status,"DELIVERED");assert.equal(delivered.lines.length,1);
  assert.equal(step(delivered,body("READY_FOR_PICKUP")).status,"DELIVERED");
  assert.equal(step(delivered,body("CANCELLED")).attention,"CANCELLED_AFTER_DELIVERED");
  assert.equal(step(ready,body("PICKING")),null);
});

test("changed content keeps the first version and raises attention",()=>{
  const ready=step(null,body("READY_FOR_PICKUP"));
  const changed=step(ready,body("READY_FOR_PICKUP",{payment:{type:"PAID",order_total:7.88}}));
  assert.equal(changed.totalCents,920);assert.equal(changed.attention,"CONTENT_CHANGED");
});

test("transport-only differences are a retry, commercial differences are not",()=>{
  const first=body("READY_FOR_PICKUP"),order=step(null,first),replay={externalOrderId:"uuid-1",externalStatus:"READY_FOR_PICKUP"};
  const check=payload=>isEquivalentEfoodRetry({replay,parsed:normalizeEfoodWebhook(payload),snapshot:snap(payload),order});
  assert.equal(check({...first,sent_at:"2026-12-23T18:00:00Z"}),true);
  assert.equal(check({...first,payment:{type:"PAID",order_total:1}}),false);
  assert.equal(check({...first,order_id:"uuid-2"}),false);
  assert.equal(isEquivalentEfoodRetry({replay,parsed:normalizeEfoodWebhook(first),snapshot:snap(first),order:null}),false);
});

test("receiver panel opens a session only on click and shows orders and refused calls",async()=>{
  const compiled=await build({entryPoints:[fileURLToPath(new URL("../../client/src/components/platform/EfoodLabReceiver.jsx",import.meta.url))],bundle:true,write:false,format:"cjs",platform:"node",external:["react","react-dom","react/jsx-runtime"],loader:{".css":"empty"}});
  const module={exports:{}};new Function("require","module","exports",compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
  const dom=new JSDOM('<div id="root"></div>',{url:"https://fixture.invalid/"}),keys=["window","document","navigator","HTMLElement","Event","IS_REACT_ACT_ENVIRONMENT"],previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==="IS_REACT_ACT_ENVIRONMENT"?true:dom.window[key]});
  const React=await import("react"),{createRoot}=await import("react-dom/client"),root=createRoot(document.getElementById("root")),{act}=React,calls=[],sessions=[];
  const request=async(url,options={})=>{calls.push([options.method||"GET",url]);if(url.endsWith("/lab-orders"))return {orders:[{id:"1",externalOrderId:"u",displayCode:"725791434",status:"READY_FOR_PICKUP",paymentType:"PAID",totalCents:920,attention:null,receivedAt:"2026-12-23T16:00:00Z",lines:[{line:1,name:"<img src=x>",quantity:2,productName:null}]}],attempts:[{id:"a",outcome:"REJECTED",code:"EFOOD_FAIL_CLOSED",receivedAt:"2026-12-23T16:00:00Z"}]};return {integration:{}}};
  try{
    await act(async()=>root.render(React.createElement(module.exports.default,{url:"/efood",request,webhookTest:{accepting:false,secretConfigured:true},onSession:value=>sessions.push(value)})));
    assert.equal(calls.length,0);assert.match(document.body.textContent,/ΚΛΕΙΣΤΟΣ/);
    await act(async()=>[...document.querySelectorAll("button")].find(button=>button.textContent==="Άνοιγμα δέκτη για 24 ώρες").click());
    assert.deepEqual(calls,[["POST","/efood/receiver-session"],["GET","/efood/lab-orders"]]);assert.equal(sessions.length,1);
    assert.match(document.body.textContent,/725791434/);assert.match(document.body.textContent,/9,20/);assert.match(document.body.textContent,/23\/12.*18:00:00/);
    assert.match(document.body.textContent,/ο δέκτης ήταν κλειστός/);assert.match(document.body.textContent,/Χωρίς αντιστοίχιση/);assert.equal(document.querySelector("img"),null);
  }finally{await act(async()=>root.unmount());dom.window.close();for(const [key,descriptor] of previous)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]}
});

test("the receiver writes only its own LAB tables",async()=>{
  const source=await readFile(new URL("../src/integrations/efood/lab-receiver-postgres.js",import.meta.url),"utf8");
  const written=[...source.matchAll(/(?:INSERT INTO|UPDATE|DELETE FROM) "([A-Za-z]+)"/g)].map(match=>match[1]);
  assert.deepEqual([...new Set(written)].sort(),["EfoodLabOrder","EfoodWebhookAttempt"]);
});
