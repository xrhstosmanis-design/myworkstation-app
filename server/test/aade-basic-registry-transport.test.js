import test from 'node:test';
import assert from 'node:assert/strict';
import {requestAadeBasicRegistry, verifiedAadeIdentity} from '../src/services/aade-basic-registry.js';

const input = {
  credentials: {accountId: 'fixture-user', secret: 'fixture-secret'},
  calledBy: '000000001', taxId: '000000002'
};

for (const phase of ['connect', 'deadline', 'body']) {
  test('AADE ' + phase + ' failure is classified without leaking or retrying the request', async () => {
    let calls = 0;
    const fetchImpl = async (_url, {signal}) => {
      calls++;
      assert.ok(signal instanceof AbortSignal);
      if (phase === 'deadline') throw new DOMException('fixture-secret', 'TimeoutError');
      if (phase === 'body') return {ok: true, text: async () => { throw new TypeError('terminated fixture-secret'); }};
      throw new TypeError('fetch failed', {cause: Object.assign(new Error('fixture-secret'), {code: 'UND_ERR_CONNECT_TIMEOUT'})});
    };
    await assert.rejects(requestAadeBasicRegistry({...input, fetchImpl}), err => {
      assert.equal(err.status, 502);
      assert.equal(err.code, phase === 'body' ? 'AADE_UNAVAILABLE' : 'AADE_TIMEOUT');
      assert.match(err.message, /ΑΑΔΕ/);
      assert.doesNotMatch(err.message + JSON.stringify(err), /fixture-|000000002|fetch failed/);
      assert.equal(err.cause, undefined);
      return true;
    });
    assert.equal(calls, 1);
  });
}

test('invalid input still fails before transport and unexpected application errors propagate', async () => {
  let calls = 0;
  const failure = new Error('unexpected');
  const fetchImpl = async () => { calls++; throw failure; };
  await assert.rejects(requestAadeBasicRegistry({...input, taxId: 'bad', fetchImpl}), {status: 400});
  assert.equal(calls, 0);
  await assert.rejects(requestAadeBasicRegistry({...input, fetchImpl}), err => err === failure);
});

test('official identity still requires matching VAT number and successful upstream response', async () => {
  const fetchImpl = async () => new Response('<basic_rec><afm>000000002</afm><onomasia>LAB</onomasia></basic_rec>');
  const result = await requestAadeBasicRegistry({...input, fetchImpl});
  assert.deepEqual(verifiedAadeIdentity(result, input.taxId), {name:'LAB', taxId:input.taxId});
  assert.throws(() => verifiedAadeIdentity(result, input.calledBy), {status:422});
  assert.throws(() => verifiedAadeIdentity({...result, ok:false}, input.taxId), {status:422});
});
