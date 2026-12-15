import {readFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {PrismaClient} from '@prisma/client';
import {posCashPaperSchemaStartupMode} from '../src/services/pos-cash-paper-lifecycle-profile.js';
import {selectedStoreLifecycleManifest} from '../src/services/store-lifecycle-manifest.js';
import {transitionPosCashPaperCatalogue} from '../src/services/store-lifecycle-executor.js';

const retryDelays = Object.freeze([5000, 15000]);
const isLockConflict = error => error?.code === '55P03' ||
  error?.code === 'P2010' && error.meta?.code === '55P03';

export async function runPosCashPaperSchemaTransition(db, target, createTables, {
  wait = delay,
  transition = transitionPosCashPaperCatalogue,
  transitionOptions
} = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(
        tx => transition(tx, target, createTables, transitionOptions),
        {isolationLevel:'Serializable', timeout:60000}
      );
    } catch (error) {
      if (!isLockConflict(error) || attempt >= retryDelays.length) throw error;
      // Prisma has finished rolling back the rejected transaction before this
      // wait. Retry the complete validation, never a statement in a failed tx.
      await wait(retryDelays[attempt]);
    }
  }
}

export async function ensurePosCashPaperSchema({
  env = process.env,
  createDb = () => new PrismaClient(),
  wait = delay,
  transition = transitionPosCashPaperCatalogue,
  log = console.log
} = {}) {
  const mode = posCashPaperSchemaStartupMode(env);
  if (mode === 'SKIP') return;
  const target = selectedStoreLifecycleManifest(env);
  const migration = new URL('../prisma/migrations/20261203073000_cash_paper_pos_submission/migration.sql', import.meta.url);
  const schema = mode === 'INSTALL' ? await readFile(migration, 'utf8') : null;
  const db = createDb();

  try {
    await runPosCashPaperSchemaTransition(db, target, async transaction => {
      if (!schema) throw new Error('POS cash paper schema must be installed before enabling photo uploads.');
      await transaction.$executeRawUnsafe(`DO $cash_papers$ BEGIN ${schema} END $cash_papers$;`);
    }, {wait, transition, transitionOptions:mode==='VERIFY'?{verifyOnly:true}:undefined});
    log('[startup] POS cash paper storage and lifecycle catalogue ready');
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await ensurePosCashPaperSchema();
}
