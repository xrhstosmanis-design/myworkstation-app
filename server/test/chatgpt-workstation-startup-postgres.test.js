import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDelegationRepository} from '../src/integrations/chatgpt-workstation/delegation-repository.js';
import {transitionPosCashPaperCatalogue} from '../src/services/store-lifecycle-executor.js';
import {createPosCashPaperCompatibilityFixture, isolatedPosCashPaperDatabase,
  verifyCurrentCashPaperStartup} from './helpers/pos-cash-paper-compatibility-fixture.js';

test('native production startup catalogue coexists with auth-only schema; unknown public relations still fail',
  {skip: !isolatedPosCashPaperDatabase(), timeout: 120000}, async t => {
    // Existing reviewed fixture owns a fresh synthetic database, never production.
    const f = await createPosCashPaperCompatibilityFixture(t, {presentTables: []});
    await verifyCurrentCashPaperStartup(f);
    const before = await f.snapshot();
    // Reproduce the actual deployment failure without changing the validator.
    await assert.rejects(f.db.$transaction(async tx => {
      await tx.$executeRawUnsafe('CREATE TABLE public."ChatgptOAuthActor" ("actorId" TEXT PRIMARY KEY)');
      await transitionPosCashPaperCatalogue(tx, f.manifest, () => assert.fail('No native installation'));
    }, {timeout: 60000}), /Unreviewed database relation: ChatgptOAuthActor/);
    assert.deepEqual(await f.snapshot(), before);

    const sql = readFileSync(new URL('../prisma/chatgpt-delegation.proposed.sql', import.meta.url), 'utf8').replace(/^--.*$/gm, '');
    for (const statement of sql.split(';').map(x => x.trim()).filter(Boolean)) await f.db.$executeRawUnsafe(statement);
    const repo = createDelegationRepository(f.db);
    await repo.disconnect('synthetic-connector-actor');
    assert.equal(await repo.actorEpoch('synthetic-connector-actor'), 1);
    await verifyCurrentCashPaperStartup(f);
    assert.equal(await repo.actorEpoch('synthetic-connector-actor'), 1);
    assert.deepEqual(await f.snapshot(), before, 'Auth installation and native startup preserve business rows, fences and public catalogue');
    const relations = await f.db.$queryRawUnsafe("SELECT relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='mws_chatgpt_auth' AND c.relkind='r' ORDER BY relname");
    assert.deepEqual(relations.map(r => r.name), ['ChatgptOAuthActor', 'ChatgptOAuthGrant', 'ChatgptOAuthRequest', 'ChatgptOAuthToken']);
    const [dependencies] = await f.db.$queryRawUnsafe("SELECT count(*)::int AS count FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_class p ON p.oid=k.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace WHERE k.contype='f' AND ((n.nspname='mws_chatgpt_auth')<>(pn.nspname='mws_chatgpt_auth'))");
    assert.equal(dependencies.count, 0);
  });
