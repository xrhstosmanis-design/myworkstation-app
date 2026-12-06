import {readFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';
import {posCashPaperSchemaStartupMode} from '../src/services/pos-cash-paper-lifecycle-profile.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';

const mode = posCashPaperSchemaStartupMode(process.env);

if (mode !== 'SKIP') {
  selectedStoreLifecycleManifest();
  const db = new PrismaClient();

  try {
    if (mode === 'INSTALL') {
      const migration = new URL('../prisma/migrations/20261203073000_cash_paper_pos_submission/migration.sql', import.meta.url);
      const schema = await readFile(migration, 'utf8');
      await db.$executeRawUnsafe(`DO $cash_papers$
BEGIN
    PERFORM pg_advisory_xact_lock(476208, 7);
    IF to_regclass('"CashPaperPosSubmission"') IS NULL
       AND to_regclass('"CashPaperPosPhoto"') IS NULL THEN
        ${schema}
    ELSIF to_regclass('"CashPaperPosSubmission"') IS NULL
       OR to_regclass('"CashPaperPosPhoto"') IS NULL THEN
        RAISE EXCEPTION 'POS cash paper schema is partially installed';
    END IF;
END
$cash_papers$;`);
    } else {
      const [storage] = await db.$queryRaw`
        SELECT to_regclass('"CashPaperPosSubmission"') IS NOT NULL
          AND to_regclass('"CashPaperPosPhoto"') IS NOT NULL AS ready
      `;
      if (!storage?.ready) throw new Error('POS cash paper schema must be installed before enabling photo uploads.');
    }
    console.log('[startup] POS cash paper storage ready');
  } finally {
    await db.$disconnect();
  }
}
