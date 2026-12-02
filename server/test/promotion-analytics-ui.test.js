import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {JSDOM} from "jsdom";

test("advanced promotions only render and export the selected store and period", async () => {
  const {createElement, act} = await import("react");
  const {createRoot} = await import("react-dom/client");
  const source = fileURLToPath(new URL("../../client/src/components/commerce/AdvancedPromotionAnalytics.jsx", import.meta.url));
  const compiled = await build({
    entryPoints: [source], bundle: true, write: false, format: "cjs", platform: "node",
    external: ["react"], loader: {".css": "empty"},
  });
  const module = {exports: {}};
  new Function("require", "module", "exports", compiled.outputFiles[0].text)(createRequire(import.meta.url), module, module.exports);

  const dom = new JSDOM('<div id="root"></div>', {url: "https://isolated.invalid/"});
  const globals = {window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true};
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, {configurable: true, value});
  const host = document.getElementById("root");
  const root = createRoot(host);
  const responses = [];
  const downloads = [];
  const calls = [];
  const api = path => {
    calls.push(new URL(path, "https://isolated.invalid"));
    return new Promise(resolve => responses.push(resolve));
  };
  dom.window.HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
  const render = async (id, name) => act(async () => root.render(createElement(module.exports.default, {
    key: id, storeId: id, storeName: name, api,
  })));
  const submit = async () => act(async () => host.querySelector("form").dispatchEvent(
    new dom.window.Event("submit", {bubbles: true, cancelable: true}),
  ));
  const click = async text => act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === text).click());
  const resolve = async (index, result) => act(async () => responses[index](result));
  const response = (storeId, callIndex, productName, extra = {}) => ({
    storeId, from: calls[callIndex].searchParams.get("from"), to: calls[callIndex].searchParams.get("to"),
    items: [{id: "row", productName, supplierStatus: "AMBIGUOUS", supplierName: "Unproven", salesCount: 2}],
    totals: {salesCount: 2}, ...extra,
  });
  try {
    await render("old-store", "Παλιό κατάστημα");
    await submit();
    assert.equal(calls[0].pathname, "/api/promotion-analytics/stores/old-store");

    await render("new-store", "Νέο κατάστημα");
    await submit();
    await resolve(0, response("old-store", 0, "Old data"));
    assert.doesNotMatch(host.textContent, /Old data/);
    await resolve(1, response("new-store", 1, "New data"));
    assert.match(host.textContent, /New data/);
    assert.match(host.textContent, /Πολλαπλές αντιστοιχίσεις/);
    assert.doesNotMatch(host.textContent, /Unproven/);

    await click("Excel");
    assert.equal(calls[2].pathname, "/api/promotion-analytics/stores/new-store");
    assert.equal(calls[2].searchParams.get("format"), "xlsx");
    assert.equal(calls[2].searchParams.get("from"), calls[1].searchParams.get("from"));
    assert.equal(calls[2].searchParams.get("to"), calls[1].searchParams.get("to"));
    const mimeType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    await resolve(2, {mimeType, filename: "offers.xlsx", dataUrl: `data:${mimeType};base64,UEs=`});
    assert.deepEqual(downloads, ["offers.xlsx"]);

    await click("PDF");
    await render("third-store", "Τρίτο κατάστημα");
    await resolve(3, {mimeType: "application/pdf", filename: "offers.pdf", dataUrl: "data:application/pdf;base64,JVBERg=="});
    assert.deepEqual(downloads, ["offers.xlsx"]);
    await submit();
    await resolve(4, response("third-store", 4, "Partial data", {truncated: true}));
    assert.match(host.textContent, /Μείωσε την περίοδο/);
    assert.equal([...host.querySelectorAll("button")].find(button => button.textContent === "Excel").disabled, true);
    assert.equal(host.querySelector("tfoot"), null);
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  }
});
