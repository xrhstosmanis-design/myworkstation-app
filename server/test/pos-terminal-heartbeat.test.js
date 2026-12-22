import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {touchPosTerminal, HEARTBEAT_MIN_SECONDS} from '../src/services/pos-terminal-heartbeat.js';

const user = {tokenType: 'STORE_OPERATOR', terminalId: 't1', companyId: 'c1', storeId: 's1'};
const db = calls => ({$executeRaw: async (strings, ...values) => {calls.push({sql: strings.join('?'), values}); return 1;}});

test('heartbeat touches only the verified active terminal of the token and is throttled', async () => {
  const calls = [];
  assert.equal(await touchPosTerminal(db(calls), user), 1);
  assert.deepEqual(calls[0].values, ['t1', 'c1', 's1', HEARTBEAT_MIN_SECONDS]);
  assert.match(calls[0].sql, /"active"=TRUE/);
  assert.ok(HEARTBEAT_MIN_SECONDS + 30 < 120); // stays inside the device-health online window
});

test('owner, support, chat and unbound sessions never mark a terminal online', async () => {
  const calls = [];
  for (const u of [null, {...user, tokenType: undefined}, {...user, tokenType: 'STORE_CHAT_OPERATOR'}, {...user, terminalId: null}]) assert.equal(await touchPosTerminal(db(calls), u), 0);
  assert.equal(calls.length, 0);
});

test('a heartbeat failure never reaches the POS', async () => {
  assert.equal(await touchPosTerminal({$executeRaw: async () => {throw new Error('db down');}}, user), 0);
});

test('the polled access route sends the heartbeat without waiting for it', () => {
  const route = fs.readFileSync(new URL('../src/routes/store-pos-catalog.js', import.meta.url), 'utf8');
  assert.match(route, /\/access",async\(req,res\)=>\{\s*void touchPosTerminal\(prisma,req\.user\);/);
});
