import {createHash} from "node:crypto";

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
    dedicatedDatabase = url.hostname === TARGET.databaseHost || url.hostname.startsWith(TARGET.databaseHost + ".") ||
      decodeURIComponent(url.pathname) === "/" + TARGET.databaseName || decodeURIComponent(url.username) === TARGET.databaseUser;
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
const QUERIES = Object.freeze({
  companies: 'SELECT "id" FROM "Company" ORDER BY "id" LIMIT 10001',
  stores: 'SELECT "id","companyId" FROM "Store" ORDER BY "id" LIMIT 10001',
  users: 'SELECT "id","companyId","role"::text AS "role","mustChangePassword","sessionVersion" FROM "User" ORDER BY "id" LIMIT 10001',
  products: 'SELECT "id","companyId" FROM "Product" ORDER BY "id" LIMIT 10001',
  sales: 'SELECT "id" FROM "Sale" ORDER BY "id" LIMIT 10001',
  purchaseOrders: 'SELECT "id" FROM "PurchaseOrder" ORDER BY "id" LIMIT 10001'
});
async function assertDatabaseIdentity(tx, readOnly) {
  const rows = await tx.$queryRawUnsafe(
    "SELECT current_database() AS database, current_user::text AS role, current_schema() AS schema, current_setting('transaction_read_only') AS readonly");
  const row = rows[0];
  requireSafe(rows.length === 1 && row?.database === TARGET.databaseName && row.role === TARGET.databaseUser &&
    row.schema === TARGET.schema && row.readonly === (readOnly ? "on" : "off"), "LAB_DATABASE_IDENTITY_MISMATCH");
}
async function fingerprint(tx) {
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
  requireSafe(tables.users.some(row => row.role === "OWNER") &&
    tables.users.some(row => row.role === "SUPER_ADMIN"), "LAB_EXISTING_ROLES_MISSING");
  return {counts, scopeSha256: createHash("sha256").update(JSON.stringify(tables)).digest("hex")};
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
