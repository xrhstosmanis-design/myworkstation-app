import test from "node:test";
import assert from "node:assert/strict";
import {readMyDataDispatchPreparation} from "../src/services/mydata-dispatch-preparation.js";

function fixture({store = {id: "store-a", company: {}, address: "", city: ""}, table = true, rows = []} = {}) {
  const queries = [];
  const db = {
    store: {async findFirst({where}) {
      assert.deepEqual(where, {id: "store-a", companyId: "company-a", active: true});
      return store;
    }},
    async $queryRaw(parts, ...values) {
      const sql = parts.join("?");
      queries.push(sql);
      if (sql.includes("to_regclass")) return [{available: table}];
      assert.deepEqual(values, ["company-a", "store-a"]);
      assert.match(sql, /"kind"='MYDATA'/);
      assert.doesNotMatch(sql, /credentialsEnc|metadataJson|accountHint|webhook|externalCallsEnabled/);
      return rows;
    }
  };
  return {db, queries};
}

test("reports the scoped configuration with no credentials or issuance validation", async () => {
  const {db} = fixture({rows: [{enabled: true, environment: "PRODUCTION"}]});
  assert.deepEqual(await readMyDataDispatchPreparation(db, "company-a", "store-a"), {
    storeId: "store-a",
    connectionStatus: "CONFIGURED",
    environment: "PRODUCTION",
    missingIssuerFields: ["ΑΦΜ εταιρείας", "Διεύθυνση καταστήματος", "Πόλη καταστήματος"],
    transmissionStatus: "NOT_VALIDATED"
  });
});

test("handles a missing integration table and rejects inaccessible stores before looking up credentials", async () => {
  const {db, queries} = fixture({table: false});
  assert.equal((await readMyDataDispatchPreparation(db, "company-a", "store-a")).connectionStatus, "NOT_CONFIGURED");
  assert.equal(queries.length, 1);
  const foreign = fixture({store: null});
  await assert.rejects(readMyDataDispatchPreparation(foreign.db, "company-a", "store-a"), {status: 404});
  assert.equal(foreign.queries.length, 0);
});

test("reports disabled and unknown environments without echoing unexpected values", async () => {
  const disabled = fixture({rows: [{enabled: false, environment: "SANDBOX"}]});
  assert.equal((await readMyDataDispatchPreparation(disabled.db, "company-a", "store-a")).connectionStatus, "DISABLED");
  const invalid = fixture({rows: [{enabled: true, environment: "unexpected"}]});
  const result = await readMyDataDispatchPreparation(invalid.db, "company-a", "store-a");
  assert.equal(result.connectionStatus, "INVALID_ENVIRONMENT");
  assert.equal(result.environment, null);
});
