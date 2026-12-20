import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

const source = fs.readFileSync(new URL("../../client/src/main.jsx", import.meta.url), "utf8");

test("Backoffice login does not prefill an account or a password", () => {
  assert.doesNotMatch(source, /ChangeMe123/);
  assert.match(source, /const \[email,setEmail\]=useState\(""\),\[password,setPassword\]=useState\(""\)/);
});

test("A support link to a store outside the loaded stores reports it instead of showing another store", () => {
  const block = source.slice(source.indexOf("const target=strs.find(row=>row.id===supportStore);"));
  assert.match(block.slice(0, 600), /if\(supportStore&&!target\)setLoadError\(/);
});
