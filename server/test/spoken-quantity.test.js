import test from "node:test";
import assert from "node:assert/strict";
import {parseSpokenQuantity} from "../../client/src/components/voice/spoken-quantity.js";

test("ψηφία και ελληνικές λέξεις γίνονται ποσότητα 1-99", () => {
  assert.equal(parseSpokenQuantity("3"), 3);
  assert.equal(parseSpokenQuantity("τρία"), 3);
  assert.equal(parseSpokenQuantity("Τρία."), 3);
  assert.equal(parseSpokenQuantity("δύο"), 2);
  assert.equal(parseSpokenQuantity("δέκα"), 10);
  assert.equal(parseSpokenQuantity("12 κουτιά"), 12);
});

test("μη έγκυρες ή εκτός ορίου ποσότητες απορρίπτονται", () => {
  assert.equal(parseSpokenQuantity(""), null);
  assert.equal(parseSpokenQuantity("γάλα"), null);
  assert.equal(parseSpokenQuantity("0"), null);
  assert.equal(parseSpokenQuantity("100"), null);
  assert.equal(parseSpokenQuantity(undefined), null);
});
