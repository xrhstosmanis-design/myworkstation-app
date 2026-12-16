// Standalone persistent LAB launcher/preflight. Intentionally never imports index.js,
// loads dotenv, invokes npm start, runs fixtures, or starts provider/background jobs.
import {validateLabConfig, inspectLab, applyPlatformSchemaOnly, LabSafetyError} from "./persistent-lab-guard.js";
import {ensurePersistentLabPlatformSchema} from "./persistent-lab-platform-schema.js";

let db;
let result;
try {
  const args = process.argv.slice(2);
  if (args.length !== 1) throw new LabSafetyError("LAB_EXACT_ACTION_REQUIRED");
  const config = validateLabConfig(process.env, args[0]);
  const {PrismaClient} = await import("@prisma/client");
  db = new PrismaClient({datasources: {db: {url: config.databaseUrl}}});
  result = config.action === "platform-schema-only"
    ? await applyPlatformSchemaOnly(db, config, ensurePersistentLabPlatformSchema)
    : await inspectLab(db, config);
} catch (error) {
  // Prisma errors can embed DSNs or query inputs; do not print their messages/stacks.
  console.error(error instanceof LabSafetyError ? error.code : "LAB_ACTION_FAILED");
  process.exitCode = 1;
} finally {
  if (db) {
    try { await db.$disconnect(); } catch { console.error("LAB_DISCONNECT_FAILED"); process.exitCode = 1; }
  }
}

// Do not emit a success-shaped receipt until the client has disconnected successfully.
// Fixed output contains scope digests/counts only, never URL, credentials or identity rows.
if (!process.exitCode && result !== undefined) console.log(JSON.stringify(result));
