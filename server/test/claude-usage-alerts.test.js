import test from 'node:test';
import assert from 'node:assert/strict';
import {createMisuseAlert, DENIED_LIMIT, HEAVY_LIMIT} from '../src/integrations/claude-workstation/usage-alerts.js';
import {createUsageLog} from '../src/integrations/claude-workstation/store-controls.js';
import {callClaudeTool} from '../src/integrations/claude-workstation/tools.js';

const grant = (kind = 'OWNER') => ({kind, displayName: 'Πάνος\r\nBcc: x@x', identity: {userId: 'u1', companyId: 'c'}});
function world({denied = 0, today = 0, failMail = false} = {}) {
  const w = {mails: [], marks: new Set(), errors: [], reads: 0};
  const db = {$queryRaw: async q => {const s = q.join('?'); w.reads++;
    if (s.includes('FROM "Store"')) return [{name: 'Πανόρμου'}];
    if (s.includes("'DENIED'")) return denied ? [{permission: 'PAYMENTS', n: denied}] : [];
    return [{n: today}];}, $executeRaw: async (q, id) => {w.marks.delete(id);}};
  w.alert = createMisuseAlert({db, recipients: async () => ['sa@example.gr'], send: async m => {if (w.failMail) throw Error('SMTP'); w.mails.push(m);},
    mark: async id => {if (w.marks.has(id)) return false; w.marks.add(id); return true;}, onError: e => w.errors.push(e.message)});
  w.failMail = failMail; w.set = v => {denied = v;};
  return w;
}

test('repeated refusals mail the Super Admin once a day, below the limit nothing is sent', async () => {
  const w = world({denied: DENIED_LIMIT - 1}), hit = () => w.alert.check({grant: grant(), storeId: 's1', outcome: 'DENIED'});
  await hit(); assert.equal(w.mails.length, 0);
  w.set(DENIED_LIMIT); await hit(); await hit();
  assert.equal(w.mails.length, 1); assert.equal(w.mails[0].to, 'sa@example.gr');
  assert.match(w.mails[0].text, /Κατάστημα: Πανόρμου/); assert.match(w.mails[0].text, /3 φορές.*Πληρωμές και ταμείο/); assert.doesNotMatch(w.mails[0].text, /\nBcc:/);
  assert.match(w.mails[0].text, /δεν άλλαξε αυτόματα/);
});
test('volume is checked only now and then, Super Admin is never reported', async () => {
  const w = world({today: HEAVY_LIMIT});
  for (let i = 0; i < 19; i++) await w.alert.check({grant: grant(), storeId: 's1', outcome: 'OK'});
  assert.equal(w.reads, 0); await w.alert.check({grant: grant(), storeId: 's1', outcome: 'OK'});
  assert.equal(w.mails.length, 1); assert.match(w.mails[0].text, /300 ζητήσεις σήμερα/);
  for (let i = 0; i < 40; i++) await w.alert.check({grant: grant('SUPER_ADMIN'), storeId: 's2', outcome: 'DENIED'});
  assert.equal(w.mails.length, 1);
});
test('a failed mail is retried and never reaches the user', async () => {
  const w = world({denied: 5, failMail: true}), hit = () => w.alert.check({grant: grant(), storeId: 's1', outcome: 'DENIED'});
  await hit(); assert.deepEqual(w.errors, ['SMTP']); assert.equal(w.marks.size, 0);
  w.failMail = false; await hit(); assert.equal(w.mails.length, 1);
});
test('usage log hands every store row to the alert without waiting for it', async () => {
  const seen = [], log = createUsageLog({db: {$executeRaw: async () => 1}, alert: {check: i => {seen.push([i.storeId, i.outcome]); return new Promise(() => {});}}});
  await log.record({grant: grant(), tool: 'mws_expenses', storeIds: ['a', 'b'], outcome: 'DENIED'});
  await log.record({grant: grant(), tool: 'mws_who_am_i', outcome: 'OK'});
  assert.deepEqual(seen, [['a', 'DENIED'], ['b', 'DENIED']]);
});
test('camera clips need the active video module', async () => {
  const calls = [], ctx = on => ({videoEnabled: async (g, id) => {calls.push(id); return on;}, native: async () => ({ok: false, status: 404})});
  const args = {storeId: 'st1', sourceType: 'StoreTransaction', sourceId: 't1'};
  assert.equal((await callClaudeTool(grant(), 'mws_video_clip', args, ctx(false))).code, 'MWS_VIDEO_NOT_ACTIVE');
  assert.notEqual((await callClaudeTool(grant(), 'mws_video_clip', args, ctx(true))).code, 'MWS_VIDEO_NOT_ACTIVE'); assert.deepEqual(calls, ['st1', 'st1']);
});
