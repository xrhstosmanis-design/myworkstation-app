import {readFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';
import {posCashPaperSchemaStartupMode} from '../src/services/pos-cash-paper-lifecycle-profile.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';
import {transitionPosCashPaperCatalogue} from '../src/services/store-lifecycle-executor.js';

const mode = posCashPaperSchemaStartupMode(process.env);

if (mode !== 'SKIP') {
  const target = selectedStoreLifecycleManifest();
  const migration = new URL('../prisma/migrations/20261203073000_cash_paper_pos_submission/migration.sql', import.meta.url);
  const schema = mode === 'INSTALL' ? await readFile(migration, 'utf8') : null;
  const db = new PrismaClient();

  try {
    await db.$transaction(tx => transitionPosCashPaperCatalogue(tx, target, async transaction => {
      if (!schema) throw new Error('POS cash paper schema must be installed before enabling photo uploads.');
      await transaction.$executeRawUnsafe(`DO $cash_papers$ BEGIN ${schema} END $cash_papers$;`);
    }), {isolationLevel:'Serializable', timeout:60000});
    console.log('[startup] POS cash paper storage and lifecycle catalogue ready');
  } finally {
    await db.$disconnect();
  }
}
