import test from 'node:test';
import assert from 'node:assert/strict';
import {runPosCashPaperSchemaTransition, ensurePosCashPaperSchema} from '../scripts/ensure-pos-cash-paper-schema.js';
import {transitionPosCashPaperCatalogue} from '../src/services/store-lifecycle-executor.js';

const lockError = (prisma = false) => Object.assign(new Error('synthetic lock conflict'),
  prisma ? {code:'P2010', meta:{code:'55P03'}} : {code:'55P03'});
const env = {NODE_ENV:'production', POS_CASH_PAPERS_ENABLED:'true', MWS_STORE_LIFECYCLE_PROFILE:'BASE__POS_CASH_PAPERS_V1'};

function transactionFixture() {
  const events = [];
  let active = false, attempts = 0, disconnects = 0;
  const db = {
    async $transaction(work, options) {
      assert.equal(active, false, 'a previous transaction must finish first');
      assert.deepEqual(options, {isolationLevel:'Serializable', timeout:60000});
      const tx = {attempt:++attempts};
      active = true;
      events.push(['begin', tx.attempt]);
      try {
        const result = await work(tx);
        events.push(['commit', tx.attempt]);
        return result;
      } catch (error) {
        // Model the transaction promise rejecting only after async rollback.
        await Promise.resolve();
        events.push(['rollback', tx.attempt]);
        throw error;
      } finally {
        active = false;
      }
    },
    async $disconnect() {
      assert.equal(active, false);
      disconnects++;
      events.push(['disconnect']);
    }
  };
  const wait = async milliseconds => {
    assert.equal(active, false, 'backoff must hold no transaction');
    assert.equal(events.at(-1)[0], 'rollback');
    events.push(['wait', milliseconds]);
  };
  return {db, events, wait, attempts:() => attempts, disconnects:() => disconnects};
}

test('startup retries whole transactions for native and Prisma 55P03 only after rollback, with 5s and 15s waits', async () => {
  const f = transactionFixture(), target = {id:'synthetic-target'}, install = () => assert.fail('verification cannot reinstall');
  const failures = [lockError(), lockError(true)], transactions = [];
  const result = await runPosCashPaperSchemaTransition(f.db, target, install, {
    wait:f.wait,
    transition:async (tx, receivedTarget, receivedInstall, options) => {
      assert.equal(receivedTarget, target);
      assert.equal(receivedInstall, install);
      assert.equal(options, undefined);
      assert(!transactions.includes(tx));
      transactions.push(tx);
      if (tx.attempt <= failures.length) throw failures[tx.attempt - 1];
      return 'verified';
    }
  });
  assert.equal(result, 'verified');
  assert.equal(f.attempts(), 3);
  assert.deepEqual(f.events, [
    ['begin',1], ['rollback',1], ['wait',5000],
    ['begin',2], ['rollback',2], ['wait',15000],
    ['begin',3], ['commit',3]
  ]);
});

test('startup exhausts exactly three attempts and propagates the final original lock error', async () => {
  const f = transactionFixture(), failures = [lockError(true), lockError(), lockError(true)];
  await assert.rejects(runPosCashPaperSchemaTransition(f.db, {}, () => {}, {
    wait:f.wait,
    transition:async tx => { throw failures[tx.attempt - 1]; }
  }), error => error === failures[2]);
  assert.equal(f.attempts(), 3);
  assert.deepEqual(f.events.filter(([kind]) => kind === 'wait'), [['wait',5000], ['wait',15000]]);
  assert.deepEqual(f.events.at(-1), ['rollback',3]);
});

test('catalogue, enrollment, lifecycle, connection, timeout, and unstructured errors fail immediately', async () => {
  const failures = [
    new Error('Unreviewed database relation: SyntheticExtra'),
    new Error('POS cash paper source enrollment differs.'),
    new Error('POS cash paper transition requires idle store lifecycle controls.'),
    new Error('55P03 could not obtain lock'),
    Object.assign(new Error('not a Prisma query error'), {meta:{code:'55P03'}}),
    ...['P1001','P2028','P2034','40001','40P01','57014'].map(code => Object.assign(new Error('synthetic'), {code})),
    Object.assign(new Error('wrong Prisma wrapper'), {code:'P2028', meta:{code:'55P03'}}),
    Object.assign(new Error('different SQLSTATE'), {code:'P2010', meta:{code:'40001'}}),
    Object.assign(new Error('message is insufficient'), {code:'P2010', meta:{message:'55P03'}})
  ];
  for (const failure of failures) {
    const f = transactionFixture();
    await assert.rejects(runPosCashPaperSchemaTransition(f.db, {}, () => {}, {
      wait:() => assert.fail('non-lock failures must never wait'),
      transition:async () => { throw failure; }
    }), error => error === failure);
    assert.equal(f.attempts(), 1);
    assert.deepEqual(f.events, [['begin',1], ['rollback',1]]);
  }
});

test('a structured transaction completion failure also restarts the complete callback', async () => {
  const failure = lockError(true), events = [];
  let attempts = 0, callbacks = 0;
  const db = {async $transaction(work, options) {
    assert.deepEqual(options, {isolationLevel:'Serializable', timeout:60000});
    const attempt = ++attempts;
    await work({attempt});
    if (attempt === 1) {
      events.push('rollback-complete');
      throw failure;
    }
    events.push('commit-complete');
  }};
  await runPosCashPaperSchemaTransition(db, {}, () => {}, {
    transition:async () => { callbacks++; },
    wait:async ms => { assert.equal(ms, 5000); assert.deepEqual(events, ['rollback-complete']); events.push('wait'); }
  });
  assert.equal(attempts, 2);
  assert.equal(callbacks, 2);
  assert.deepEqual(events, ['rollback-complete','wait','commit-complete']);
});

test('startup disconnects once after retry success and logs readiness only after commit', async () => {
  const f = transactionFixture();
  await ensurePosCashPaperSchema({env, createDb:() => f.db, wait:f.wait,
    transition:async (tx, target, _install, options) => {
      assert.deepEqual(options, {verifyOnly:true});
      assert.equal(target.id.endsWith('__POS_CASH_PAPERS_V1'), true);
      if (tx.attempt === 1) throw lockError(true);
    },
    log:message => { assert.deepEqual(f.events.at(-1), ['commit',2]); f.events.push(['ready',message]); }
  });
  assert.equal(f.disconnects(), 1);
  assert.deepEqual(f.events.at(-1), ['disconnect']);
  assert.equal(f.events.filter(([kind]) => kind === 'ready').length, 1);
});

test('startup disconnects once and preserves the original immediate or exhausted failure', async () => {
  for (const failure of [new Error('unreviewed catalogue'), lockError(true)]) {
    const f = transactionFixture();
    await assert.rejects(ensurePosCashPaperSchema({env, createDb:() => f.db, wait:f.wait,
      transition:async () => { throw failure; }, log:() => assert.fail('failed startup cannot report ready')
    }), error => error === failure);
    assert.equal(f.attempts(), failure.code === 'P2010' ? 3 : 1);
    assert.equal(f.disconnects(), 1);
    assert.deepEqual(f.events.at(-1), ['disconnect']);
  }
});

test('SKIP and invalid startup configuration cannot open a database connection', async () => {
  const dependencies = {createDb:() => assert.fail('unexpected database'),
    transition:() => assert.fail('unexpected transition'), wait:() => assert.fail('unexpected wait'), log:() => assert.fail('unexpected ready')};
  await ensurePosCashPaperSchema({...dependencies, env:{NODE_ENV:'production'}});
  await assert.rejects(ensurePosCashPaperSchema({...dependencies, env:{NODE_ENV:'production', POS_CASH_PAPERS_ENABLED:'true'}}), /matching lifecycle profile/);
});

test('startup retains the explicit INSTALL migration and the VERIFY prohibition on installing tables', async () => {
  const f = transactionFixture(), statements = [];
  await ensurePosCashPaperSchema({env:{...env, POS_CASH_PAPERS_ENABLED:'false', POS_CASH_PAPERS_SCHEMA_INSTALL:'true'},
    createDb:() => f.db, log:() => {}, wait:() => assert.fail('unexpected wait'),
    transition:async (_tx, _target, install, options) => {
      assert.equal(options, undefined);
      return install({$executeRawUnsafe:async sql => { statements.push(sql); }});
    }
  });
  assert.equal(statements.length, 1);
  assert.match(statements[0], /^DO \$cash_papers\$ BEGIN /);
  assert.match(statements[0], /CREATE TABLE "CashPaperPosSubmission"/);
  assert.match(statements[0], /CREATE TABLE "CashPaperPosPhoto"/);
  assert.equal(f.disconnects(), 1);

  const verify = transactionFixture();
  await assert.rejects(ensurePosCashPaperSchema({env, createDb:() => verify.db, log:() => assert.fail('unexpected ready'),
    wait:() => assert.fail('configuration errors cannot retry'),
    transition:async (_tx, _target, install) => install({$executeRawUnsafe:() => assert.fail('VERIFY cannot install')})
  }), /must be installed before enabling photo uploads/);
  assert.equal(verify.attempts(), 1);
  assert.equal(verify.disconnects(), 1);
});

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL);
    return process.env.NODE_ENV === 'test' && ['localhost','127.0.0.1','postgres'].includes(url.hostname) && /test/i.test(url.pathname);
  } catch { return false; }
})();

test('native startup retries a transient fence lock after rollback and preserves installed rows, hash, and generation', {skip:!isolated}, async t => {
  const {createPosCashPaperCompatibilityFixture,installReviewedVideoFixture} = await import('./helpers/pos-cash-paper-compatibility-fixture.js');
  const f = await createPosCashPaperCompatibilityFixture(t, {presentTables:'all'});
  await installReviewedVideoFixture(f.db); // Setup precedes the measured retry baseline.
  const before = await f.snapshot(), waits = [], attempts = [];
  let unlock, signalLocked;
  const unlocked = new Promise(resolve => { unlock = resolve; });
  const locked = new Promise(resolve => { signalLocked = resolve; });
  const holder = f.admin.$transaction(async tx => {
    await tx.$executeRawUnsafe(`LOCK TABLE "${f.schema}"."StoreLifecycleFence" IN ROW SHARE MODE`);
    signalLocked();
    await unlocked;
  }, {timeout:60000});
  try {
    await Promise.race([locked, holder.then(() => assert.fail('lock holder exited before being released'))]);
    await runPosCashPaperSchemaTransition(f.db, f.manifest, () => assert.fail('an installed catalogue must not recreate tables'), {
      transitionOptions:{expectedSchema:f.schema},
      transition:async (tx, ...args) => {
        const [attempt] = await tx.$queryRawUnsafe('SELECT pg_backend_pid() AS pid, txid_current()::text AS xid');
        attempts.push(attempt);
        return transitionPosCashPaperCatalogue(tx, ...args);
      },
      wait:async milliseconds => {
        waits.push(milliseconds);
        assert.equal(milliseconds, 5000);
        assert.equal(attempts.length, 1);
        const [state] = await f.db.$queryRawUnsafe(`SELECT NOT EXISTS (
          SELECT 1 FROM pg_locks WHERE pid=$1 AND (
            locktype='advisory' OR relation IN (
              to_regclass(format('%I.%I',$2,'StoreLifecycleFence')),
              to_regclass(format('%I.%I',$2,'StoreLifecycleExecution'))
            )
          )
        ) AS released`, attempts[0].pid, f.schema);
        assert.equal(state.released, true, 'failed transaction locks must be released before backoff');
        unlock();
        await holder;
      }
    });
    assert.deepEqual(waits, [5000]);
    assert.equal(attempts.length, 2);
    assert.notEqual(attempts[0].xid, attempts[1].xid);
    assert.deepEqual(await f.snapshot(), before);
  } finally {
    unlock();
    await holder;
    await f.close();
  }
});

test('installed VERIFY permits store generation reads but still excludes writers and lifecycle transitions', {skip:!isolated, timeout:90000}, async t => {
  const {createPosCashPaperCompatibilityFixture,installReviewedVideoFixture} = await import('./helpers/pos-cash-paper-compatibility-fixture.js');
  const f = await createPosCashPaperCompatibilityFixture(t, {presentTables:[]});
  try {
    await installReviewedVideoFixture(f.db);
    const before = await f.snapshot();
    await f.db.$transaction(async tx => {
      await transitionPosCashPaperCatalogue(tx, f.manifest, () => assert.fail('VERIFY cannot install'), {
        expectedSchema:f.schema, verifyOnly:true
      });
      // Keep the verifier open while a separate connection uses the store gate.
      await f.admin.$transaction(async reader => {
        await reader.$executeRawUnsafe("SET LOCAL lock_timeout='400ms'");
        const rows = await reader.$queryRawUnsafe(`SELECT "companyId","generation"::text AS generation,"maintenance","retired"
          FROM "StoreLifecycleFence" WHERE "storeId"='target' FOR SHARE NOWAIT`);
        assert.equal(rows.length, 1);
      });
      for (const statement of [
        'LOCK TABLE "StoreLifecycleFence" IN ROW EXCLUSIVE MODE NOWAIT',
        'LOCK TABLE "StoreLifecycleFence" IN SHARE ROW EXCLUSIVE MODE NOWAIT',
        'LOCK TABLE "StoreLifecycleExecution" IN ROW SHARE MODE NOWAIT'
      ]) {
        await assert.rejects(f.admin.$transaction(other => other.$executeRawUnsafe(statement)),
          e => e.code==='55P03' || (e.code==='P2010' && e.meta?.code==='55P03'));
      }
    }, {isolationLevel:'Serializable', timeout:60000});
    assert.deepEqual(await f.snapshot(), before);
  } finally {
    await f.close();
  }
});
