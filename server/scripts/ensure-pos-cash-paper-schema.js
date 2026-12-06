import {readFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';

if (process.env.NODE_ENV === 'production') {
  const migration = new URL('../prisma/migrations/20261203073000_cash_paper_pos_submission/migration.sql', import.meta.url);
  const schema = await readFile(migration, 'utf8');
  const db = new PrismaClient();

  try {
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
    console.log('[startup] POS cash paper storage ready');
  } finally {
    await db.$disconnect();
  }
}
