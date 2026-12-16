import {createHash} from "node:crypto";
import {inspectPlatformSchemaReadiness} from "./persistent-lab-platform-schema.js";

// Exact existing Render LAB. No "contains lab" or configurable destination fallback.
// The expected internal hostname must be confirmed against the Render binding before use.
export const TARGET = Object.freeze({
  serviceId: "srv-dcd5fi49v7es7392ru60",
  serviceName: "myworkstation-pr4636-lab",
  databaseHost: "dpg-dcd5ejh42hec7396pga0-a",
  databaseName: "myworkstation_pr4636_lab_db",
  databaseUser: "myworkstation_pr4636_lab_db_user",
  schema: "public"
});
const sha = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
export class LabSafetyError extends Error {
  constructor(code) { super(code); this.name = "LabSafetyError"; this.code = code; }
}
const requireSafe = (condition, code) => { if (!condition) throw new LabSafetyError(code); };
// Defense in depth: the conventional server must never initialize this persistent LAB.
// The approved standalone runner remains the only entrypoint; no route is enabled here.
// Independent signals intentionally fail closed even if another identifier is absent/mismatched.
export function assertNormalStartupAllowed(env) {
  const dedicatedIdentity =
    env.RENDER_SERVICE_ID === TARGET.serviceId || env.RENDER_SERVICE_NAME === TARGET.serviceName ||
    ["MWS_LAB_APPROVED_REVISION", "MWS_LAB_APPROVED_SCOPE_SHA256", "MWS_LAB_APPROVED_ACTION"].some(key => Object.hasOwn(env, key));
  let dedicatedDatabase = false;
  try {
    const url = new URL(env.DATABASE_URL);
    // WHATWG treats postgres URLs as non-special: DNS names retain case and
    // percent escapes. Match the destination conservatively, without changing
    // the strict standalone LAB admission rule. Decode each independent signal
    // separately so malformed escapes in one cannot mask another.
    const decoded = value => {
      try { return decodeURIComponent(value); } catch { return value; }
    };
    const host = decoded(url.hostname).toLowerCase().replace(/\.+$/, "");
    dedicatedDatabase = host === TARGET.databaseHost || host.startsWith(TARGET.databaseHost + ".") ||
      decoded(url.pathname) === "/" + TARGET.databaseName || decoded(url.username) === TARGET.databaseUser;
  } catch {
    // The existing application rejects malformed DB URLs itself. Never echo a URL or secret.
    // The explicit environment/identity checks still block this LAB even if parsing fails.
  }
  requireSafe(!dedicatedIdentity && !dedicatedDatabase, "LAB_NORMAL_STARTUP_FORBIDDEN");
}
export function validateLabConfig(env, action) {
  requireSafe(["inspect", "verify", "platform-schema-only"].includes(action), "LAB_ACTION_NOT_SUPPORTED");
  requireSafe(env.RENDER_SERVICE_ID === TARGET.serviceId, "LAB_SERVICE_MISMATCH");
  requireSafe(!env.RENDER_SERVICE_NAME || env.RENDER_SERVICE_NAME === TARGET.serviceName, "LAB_SERVICE_NAME_MISMATCH");
  requireSafe(sha.test(env.RENDER_GIT_COMMIT ?? "") && env.RENDER_GIT_COMMIT === env.MWS_LAB_APPROVED_REVISION,
    "LAB_REVISION_NOT_APPROVED");
  // Parse; never interpolate, log, or include a supplied URL in an error.
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new LabSafetyError("LAB_DATABASE_URL_INVALID"); }
  requireSafe(["postgresql:", "postgres:"].includes(url.protocol) &&
    url.hostname === TARGET.databaseHost && (!url.port || url.port === "5432") &&
    url.pathname === "/" + TARGET.databaseName && url.username === TARGET.databaseUser &&
    Boolean(url.password) && !url.hash, "LAB_DATABASE_TARGET_MISMATCH");
  const seen = new Set();
  for (const [key, value] of url.searchParams) {
    requireSafe(!seen.has(key), "LAB_DATABASE_OPTION_DUPLICATE");
    seen.add(key);
    requireSafe((key === "schema" && value === TARGET.schema) ||
      (key === "sslmode" && ["require", "prefer"].includes(value)), "LAB_DATABASE_OPTION_REJECTED");
  }
  if (action !== "inspect") {
    requireSafe(digest.test(env.MWS_LAB_APPROVED_SCOPE_SHA256 ?? ""), "LAB_SCOPE_NOT_APPROVED");
    // Auth is left untouched; no generated secret, no initial admin creation or rotation.
    requireSafe(typeof env.JWT_SECRET === "string" && env.JWT_SECRET.length >= 32, "LAB_STABLE_AUTH_SECRET_MISSING");
  }
  if (action === "platform-schema-only") {
    requireSafe(env.MWS_LAB_APPROVED_ACTION === "platform-schema-only:" + env.RENDER_GIT_COMMIT,
      "LAB_SCHEMA_ACTION_NOT_APPROVED");
  }
  return Object.freeze({action, revision: env.RENDER_GIT_COMMIT, databaseUrl: env.DATABASE_URL,
    expectedScope: action === "inspect" ? null : env.MWS_LAB_APPROVED_SCOPE_SHA256});
}
// Pin persistent LAB projections to the approved schema. Implicit pg_temp
// precedence must not let same-session temporary tables change the scope hash.
const QUERIES = Object.freeze({
  companies: 'SELECT "id" FROM "public"."Company" ORDER BY "id" LIMIT 10001',
  stores: 'SELECT "id","companyId" FROM "public"."Store" ORDER BY "id" LIMIT 10001',
  users: 'SELECT "id","companyId","role"::text AS "role","mustChangePassword","sessionVersion" FROM "public"."User" ORDER BY "id" LIMIT 10001',
  // Store membership is durable authorization state, not just a user row.
  employees: 'SELECT "id","storeId","userId","active" FROM "public"."Employee" ORDER BY "id" LIMIT 10001',
  products: 'SELECT "id","companyId" FROM "public"."Product" ORDER BY "id" LIMIT 10001',
  // The business rows must be pinned to their durable tenant + store, not
  // merely their IDs. A restore can move a row without changing its ID.
  sales: 'SELECT "id","companyId","storeId" FROM "public"."Sale" ORDER BY "id" LIMIT 10001',
  purchaseOrders: 'SELECT "id","companyId","storeId" FROM "public"."PurchaseOrder" ORDER BY "id" LIMIT 10001'
});
async function assertDatabaseIdentity(tx, readOnly) {
  const rows = await tx.$queryRawUnsafe(
    "SELECT current_database() AS database, current_user::text AS role, current_schema() AS schema, current_setting('transaction_read_only') AS readonly");
  const row = rows[0];
  requireSafe(rows.length === 1 && row?.database === TARGET.databaseName && row.role === TARGET.databaseUser &&
    row.schema === TARGET.schema && row.readonly === (readOnly ? "on" : "off"), "LAB_DATABASE_IDENTITY_MISMATCH");
}
// A restored view, foreign relation, partition/inheritance or RLS-enabled
// scope table is not the canonical durable identity table even if its projected
// rows appear identical. Check the catalog before issuing any business SELECT.
const SCOPE_RELATIONS = Object.freeze(["Company","Store","User","Employee","Product","Sale","PurchaseOrder"]);
async function assertScopeRelations(tx) {
  const rows = await tx.$queryRawUnsafe(`
    SELECT c.relname::text AS name,
      (c.relkind = 'r' AND c.relpersistence = 'p'
       AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity
       AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_inherits i
                       WHERE i.inhrelid=c.oid OR i.inhparent=c.oid)
       AND EXISTS (
         SELECT 1 FROM pg_catalog.pg_index i
         JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid AND a.attname='id'
         WHERE i.indrelid=c.oid AND i.indisprimary AND i.indisvalid
           AND i.indisready AND i.indnkeyatts=1 AND i.indnatts=1
           AND i.indkey[0]=a.attnum AND a.attnum>0 AND NOT a.attisdropped
           AND i.indpred IS NULL AND i.indexprs IS NULL
       )) AS compatible
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('Company','Store','User','Employee','Product','Sale','PurchaseOrder')
  `);
  requireSafe(Array.isArray(rows) && rows.length === SCOPE_RELATIONS.length &&
    SCOPE_RELATIONS.every(name => rows.some(row => row.name === name && row.compatible === true)),
    "LAB_SCOPE_RELATION_INCOMPATIBLE");
}
async function fingerprint(tx) {
  await assertScopeRelations(tx);
  const tables = {};
  const counts = {};
  for (const [table, sql] of Object.entries(QUERIES)) {
    const rows = await tx.$queryRawUnsafe(sql);
    requireSafe(Array.isArray(rows) && rows.length <= 10000, "LAB_BASELINE_TOO_LARGE");
    // Use ordered, fixed-column projections only. No emails, passwords, tokens or personal details.
    tables[table] = rows;
    counts[table] = rows.length;
  }
  requireSafe(counts.companies > 0 && counts.stores > 0 && counts.users > 0, "LAB_EXISTING_SCOPE_MISSING");
  const companyIds = new Set(tables.companies.map(row => row.id));
  requireSafe([...tables.stores, ...tables.users, ...tables.products].every(row => companyIds.has(row.companyId)),
    "LAB_ORPHAN_SCOPE");
  const storeCompanies = new Map(tables.stores.map(row => [row.id, row.companyId]));
  const userCompanies = new Map(tables.users.map(row => [row.id, row.companyId]));
  requireSafe(tables.employees.every(row =>
    storeCompanies.has(row.storeId) && (row.userId === null ||
    (userCompanies.has(row.userId) && userCompanies.get(row.userId) === storeCompanies.get(row.storeId)))),
    "LAB_ORPHAN_EMPLOYEE_SCOPE");
  const linkedUsers = tables.employees.filter(row => row.userId !== null).map(row => row.userId);
  requireSafe(new Set(linkedUsers).size === linkedUsers.length, "LAB_DUPLICATE_EMPLOYEE_USER");
  requireSafe([...tables.sales, ...tables.purchaseOrders].every(row =>
    companyIds.has(row.companyId) && storeCompanies.has(row.storeId) &&
    storeCompanies.get(row.storeId) === row.companyId), "LAB_ORPHAN_BUSINESS_SCOPE");
  requireSafe(tables.users.some(row => row.role === "OWNER") &&
    tables.users.some(row => row.role === "SUPER_ADMIN"), "LAB_EXISTING_ROLES_MISSING");
  // Versioned scope contract now includes canonical relation admission.
  // Obtain a fresh approved inspect before any schema-only action.
  const scopeVersion = 4;
  return {counts, scopeVersion, scopeSha256: createHash("sha256").update(JSON.stringify({scopeVersion, tables})).digest("hex")};
}
const transactionOptions = Object.freeze({isolationLevel: "RepeatableRead", maxWait: 3000, timeout: 20000});
async function limits(tx) {
  await tx.$executeRawUnsafe("SET LOCAL lock_timeout='2s'");
  await tx.$executeRawUnsafe("SET LOCAL statement_timeout='5s'");
}
export async function inspectLab(db, config) {
  requireSafe(["inspect", "verify", "platform-schema-only"].includes(config.action), "LAB_ACTION_NOT_SUPPORTED");
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await limits(tx);
    await assertDatabaseIdentity(tx, true);
    // Inspect is discovery (and schema-only may have additive repair pending).
    // Only verify is an admission receipt; never certify a malformed catalog.
    if (config.action === "verify") {
      const readiness = await inspectPlatformSchemaReadiness(tx);
      requireSafe(!readiness.incompatible?.length, "LAB_PLATFORM_SCHEMA_INCOMPATIBLE");
      requireSafe(readiness.ready, "LAB_PLATFORM_SCHEMA_INCOMPLETE");
    }
    const result = await fingerprint(tx);
    if (config.expectedScope !== null) requireSafe(result.scopeSha256 === config.expectedScope, "LAB_SCOPE_CHANGED");
    return {action: config.action, revision: config.revision, ...result,
      databaseIdentityVerified: true, readOnly: true};
  }, transactionOptions);
}
// Separate opt-in action only AFTER approved identity and baseline.
// DDL is transactional on PostgreSQL 16; mismatched baseline throws before commit.
export async function applyPlatformSchemaOnly(db, config, schemaAction) {
  requireSafe(config.action === "platform-schema-only" && digest.test(config.expectedScope ?? "") &&
    typeof schemaAction === "function", "LAB_SCHEMA_ACTION_NOT_APPROVED");
  await inspectLab(db, config);
  return db.$transaction(async tx => {
    await limits(tx);
    await assertDatabaseIdentity(tx, false);
    const before = await fingerprint(tx);
    requireSafe(before.scopeSha256 === config.expectedScope, "LAB_SCOPE_CHANGED");
    const schemaResult = await schemaAction(tx);
    const after = await fingerprint(tx);
    requireSafe(after.scopeSha256 === before.scopeSha256, "LAB_SCOPE_CHANGED_AFTER_SCHEMA");
    return {action: config.action, revision: config.revision, before, after, scopePreserved: true, ...(typeof schemaResult?.ddlSkipped === "boolean" ? {ddlSkipped: schemaResult.ddlSkipped} : {})};
  }, transactionOptions);
}
