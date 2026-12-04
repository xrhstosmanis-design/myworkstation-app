import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM } from "jsdom";

test("mounted shift transfer selects another active shift, shows incoming cash and retains one retry identity", async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://isolated.invalid" });
  const keys = ["window", "document", "navigator", "HTMLElement", "Event", "MutationObserver", "IS_REACT_ACT_ENVIRONMENT"], previous = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === "IS_REACT_ACT_ENVIRONMENT" ? true : dom.window[key] });
  const React = await import("react"), { createRoot } = await import("react-dom/client"), { act } = React;
  const compiled = await build({ entryPoints: [fileURLToPath(new URL("../../client/src/components/store/StoreCashTransferModal.jsx", import.meta.url))], bundle: true, write: false, format: "cjs", platform: "node", external: ["react", "react-dom", "react/jsx-runtime"], loader: { ".css": "empty" } }), module = { exports: {} };
  new Function("require", "module", "exports", compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);
  const requests = []; let reject, resolve, changed = 0, closed = 0;
  const context = { openSession: { id: "source", terminalPos: "MAIN" }, openSessions: [{ id: "source", terminalPos: "MAIN" }], destinationSessions: [{ id: "source", terminalPos: "MAIN" }, { id: "target", terminalPos: "SECOND", shiftLabel: "Πρωινή" }], shiftTransfers: [{ id: "receipt", sessionId: "source", type: "TRANSFER_AMOUNT", amount: 20, counterpartTerminalPos: "THIRD", counterpartShiftLabel: "Βραδινή", actorName: "Άλλος χειριστής", description: "Μεταφορά μεταξύ βαρδιών · παραλαβή" }, { id: "foreign", sessionId: "foreign", amount: 999, description: "MUST NOT DISPLAY" }] };
  const api = async (path, options) => { if (!options) return context; requests.push({ path, ...options }); return new Promise((yes, no) => { resolve = yes; reject = no; }); };
  const root = createRoot(document.getElementById("root")), props = { api, store: { id: "store", name: "Virtual" }, onClose: () => closed++, onChanged: () => changed++ };
  const settle = async fn => act(async () => { await fn(); await new Promise(resolve => setTimeout(resolve, 5)); });
  const fill = async (index, value) => settle(() => { const input = document.querySelectorAll("input")[index]; Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
  const submit = () => document.querySelector("form").dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  try {
    await settle(() => root.render(React.createElement(module.exports.default, props)));
    assert.match(document.body.textContent, /Παραλαβή 20,00/); assert.match(document.body.textContent, /Άλλος χειριστής/); assert.doesNotMatch(document.body.textContent, /MUST NOT DISPLAY/);
    const select = document.querySelector('[aria-label="Παραλήπτης μεταφοράς"]');
    assert.deepEqual([...select.options].map(option => option.value), ["OWNER", "target"]);
    await settle(() => { select.value = "target"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    assert.match(document.body.textContent, /Δεν καταχωρίζεται ως έξοδο/);
    await fill(0, "12,50"); await fill(1, "Δοκιμή παράδοσης"); await settle(() => { submit(); submit(); });
    assert.equal(requests.length, 1); assert.equal(requests[0].path, "/api/transactions/stores/store/shift-cash-transfer");
    const payload = JSON.parse(requests[0].body); assert.equal(payload.sessionId, "source"); assert.equal(payload.destinationSessionId, "target"); assert.equal(payload.amount, 12.5); assert.equal(payload.direction, undefined);
    await settle(() => reject(new Error("network lost"))); assert.equal(select.disabled,true); assert.ok([...document.querySelectorAll("input")].every(input=>input.disabled)); await settle(submit); assert.equal(requests.length, 2); assert.deepEqual(JSON.parse(requests[1].body), payload);
    await settle(() => resolve({ ok: true })); assert.equal(changed, 1); await settle(submit); assert.equal(requests.length, 2);
    await settle(() => root.render(React.createElement(module.exports.default, { ...props, allowed: false }))); assert.equal(closed, 1);
    const stalledApi=async()=>new Promise(()=>{});
    await settle(()=>root.render(React.createElement(module.exports.default,{...props,api:stalledApi,store:{id:"other",name:"Other"}})));
    assert.doesNotMatch(document.body.textContent,/Άλλος χειριστής/);assert.equal(document.querySelector('button[type="submit"]').disabled,true);

  } finally { await act(async () => root.unmount()); dom.window.close(); for (const key of keys) { const descriptor = previous.get(key); if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } }
});

test("actual ledger and readable audit labels distinguish internal cash while retaining owner labels",async()=>{
 const compiled=await build({entryPoints:[fileURLToPath(new URL("../../client/src/components/store/StoreTransactionsPanel.jsx",import.meta.url))],bundle:true,write:false,format:"cjs",platform:"node",external:["react","react-dom","react/jsx-runtime"],loader:{".css":"empty"}}),module={exports:{}};
 new Function("require","module","exports",compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 const label=module.exports.storeTransactionLabel,{auditReadableRecord}=await import("../../shared/audit-readable.mjs");
 const out=`shift-cash-transfer-${"a".repeat(64)}-out`,incoming=`shift-cash-transfer-${"a".repeat(64)}-in`;
 assert.equal(label("TRANSFER_OUT",out),"Μετρητά προς άλλη βάρδια");assert.equal(label("TRANSFER_AMOUNT",incoming),"Παραλαβή μετρητών από άλλη βάρδια");
 assert.equal(label("TRANSFER_OUT","cash-transfer-existing"),"Μετρητά προς Ιδιοκτήτη");assert.equal(label("TRANSFER_OUT"),"Μετρητά προς Ιδιοκτήτη");
 const original={id:out,eventType:"TRANSFER_OUT",eventLabel:"Μετρητά προς Ιδιοκτήτη",amount:30,description:"Καταχωρισμένη μεταφορά"};
 const shown=auditReadableRecord(original);assert.equal(shown.eventLabel,"Μετρητά προς άλλη βάρδια");assert.equal(shown.eventType,"TRANSFER_OUT");assert.equal(shown.amount,30);assert.equal(shown.id,out);assert.equal(original.eventLabel,"Μετρητά προς Ιδιοκτήτη");
 assert.equal(auditReadableRecord({...original,id:"old-owner-transfer"}).eventLabel,"Μετρητά προς Ιδιοκτήτη");
});
