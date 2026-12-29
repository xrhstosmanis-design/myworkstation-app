import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {summarizeDay, mondayOf, athensClock, activityEmail, activitySections, createActivityRecorder, setActivitySettings, runWeeklyActivity, ACTIVITY_DAY} from '../src/services/backoffice-activity.js';
import {staffRequestCapability} from '../../shared/backoffice-staff.mjs';
import {withUserAction} from '../../client/src/backoffice-activity-tracking.js';
import {buildReportPdf} from '../src/integrations/claude-workstation/report-email.js';

const range = (from, to, step = 1) => {const a = []; for (let m = from; m <= to; m += step) a.push(m); return a;};

test('active time bridges gaps up to 10 minutes; an open page without actions is reported separately', () => {
  // 09:00–09:30 ενέργειες, μετά η σελίδα ανοιχτή έως 10:30 χωρίς ενέργεια, μία ενέργεια 10:31.
  const day = summarizeDay({actions: [...range(540, 570, 5), 631], presence: range(540, 630, 5)});
  assert.equal(day.activeMinutes, 32);
  assert.equal(day.idleMinutes, 60);
  assert.equal(day.connectedMinutes, 92);
  assert.deepEqual(day.gaps, [[571, 631]]);
  // Κλειστή σελίδα ανάμεσα: δεν είναι ούτε ενεργός ούτε «χωρίς ενέργεια».
  const closed = summarizeDay({actions: [540, 700], presence: []});
  assert.equal(closed.connectedMinutes, 2); assert.equal(closed.idleMinutes, 0); assert.deepEqual(closed.gaps, []);
  assert.deepEqual(summarizeDay({}), {activeMinutes: 0, connectedMinutes: 0, idleMinutes: 0, first: null, last: null, gaps: []});
  assert.equal(summarizeDay({actions: [-1, 1440, 'x', 5, 5]}).activeMinutes, 1);
});

test('weeks start on Monday in Greek time', () => {
  assert.equal(mondayOf('2026-12-27'), '2026-12-21');
  assert.equal(mondayOf('2026-12-28'), '2026-12-28');
  assert.deepEqual(athensClock(new Date('2026-12-26T22:05:00Z')), {day: '2026-12-27', minute: 5});
});

test('only a person-started request is marked, and nothing about the input is sent', () => {
  const origin = 'https://mws.test', init = {method: 'POST', headers: {'x-backoffice-store-id': 's1'}};
  assert.equal(withUserAction('/api/purchase-orders', init, {origin, active: true, staff: true}).headers['x-mws-user-action'], '1');
  assert.equal(withUserAction('/api/purchase-orders', init, {origin, active: false, staff: true}), init);
  assert.equal(withUserAction('/api/purchase-orders', init, {origin, active: true, staff: false}), init);
  assert.equal(withUserAction('https://other.test/api/x', init, {origin, active: true, staff: true}), init);
  assert.equal(withUserAction('/api/auth/login', {}, {origin, active: true, staff: true})['headers'], undefined);
});

test('staff may only read/accept the notice and send presence; the report routes stay closed to them', () => {
  assert.equal(staffRequestCapability('GET', '/api/backoffice-staff/activity-notice'), 'SESSION');
  assert.equal(staffRequestCapability('POST', '/api/backoffice-staff/activity-presence'), 'SESSION');
  for (const [m, p] of [['GET', '/api/backoffice-staff/admin/stores/s1/activity-report'], ['PUT', '/api/backoffice-staff/admin/stores/s1/activity-report'], ['GET', '/api/backoffice-staff/admin/stores/s1/activity-report/preview']])
    assert.ok(!staffRequestCapability(m, p), `${m} ${p}`);
});

const enabledAt = '2026-12-26T06:00:00.000Z';
function recorderDb({enabled = true, seenAt = '2026-12-26T07:00:00Z'} = {}) {
  const writes = [];
  return {writes, async $queryRaw(s) {const q = s.join('?');
    if (q.includes('DISTINCT ON ("storeId")')) return [{storeId: 's1', companyId: 'c1', details: {enabled, email: 'o@example.com', enabledAt}}];
    if (q.includes('MIN("createdAt")')) return [{at: seenAt ? new Date(seenAt) : null}];
    if (q.includes('"BackofficeStaffGrant"')) return [{x: 1}];
    return [];
  }, async $executeRaw(s, ...v) {writes.push(v); return 1;}};
}
const gate = on => ({enabled: async ids => new Set(on ? ids : [])}), work = {onStop() {}, stopping: false, track: p => p};
async function hit(rec, {headers = {}, path = '/api/purchase-orders', user = {}, status = 200} = {}) {
  const res = new EventEmitter(); res.statusCode = status;
  const all = {'x-backoffice-store-id': 's1', ...headers};
  rec.middleware({originalUrl: path, get: h => all[h], user: {tokenType: 'BACKOFFICE_USER', role: 'EMPLOYEE', id: 'u1', companyId: 'c1', ...user}}, res, () => {});
  res.emit('finish');
}

test('recording starts only after the setting, the module and the employee notice', async () => {
  const at = new Date('2026-12-26T08:00:00Z'), action = {headers: {'x-mws-user-action': '1'}};
  const run = async (options, module = true, time = at, request = action) => {const db = recorderDb(options), rec = createActivityRecorder({db, work, moduleGate: gate(module), now: () => time}); await hit(rec, request); await rec.flush(); return db.writes;};
  const [row] = await run({});
  const saved = JSON.parse(row.at(-1));
  assert.deepEqual(saved, {userId: 'u1', day: '2026-12-26', a: [600], p: []});
  assert.ok(row.includes(ACTIVITY_DAY));
  assert.equal((await run({enabled: false})).length, 0);
  assert.equal((await run({seenAt: null})).length, 0);
  assert.equal((await run({}, false)).length, 0);
  assert.equal((await run({}, true, new Date('2026-12-26T06:59:00Z'))).length, 0, 'πριν την ενημέρωση');
  assert.equal((await run({}, true, at, {})).length, 0, 'αυτόματη ανανέωση');
  assert.equal((await run({}, true, at, {...action, status: 403})).length, 0);
  for (const user of [{role: 'OWNER'}, {isSuperAdmin: true}, {supportContext: {}}, {tokenType: 'STORE_OPERATOR'}]) assert.equal((await run({}, true, at, {...action, user})).length, 0);
  const [presence] = await run({}, true, at, {path: '/api/backoffice-staff/activity-presence', ...action});
  assert.deepEqual(JSON.parse(presence.at(-1)).p, [600]);
  const [claude] = await run({}, true, at, {headers: {'x-mws-via': 'claude'}});
  assert.deepEqual(JSON.parse(claude.at(-1)).a, [600]);
});

test('an employee session cannot change or read the report settings', async () => {
  const db = {$queryRaw: async () => [], $executeRaw: async () => {throw Error('write');}};
  await assert.rejects(setActivitySettings(db, {tokenType: 'BACKOFFICE_USER', id: 'u1', sessionId: 's', companyId: 'c1', role: 'EMPLOYEE', staffAccess: true}, 's1', {enabled: false}, {moduleGate: gate(true)}), e => e.status === 403);
});

const people = [{name: 'Μαρία Δοκιμή', informed: true, activeMinutes: 32, idleMinutes: 60, connectedMinutes: 92, work: [{label: 'Οριστικοποίηση τιμολογίου', count: 4}],
  days: [{day: '2026-12-22', activeMinutes: 32, idleMinutes: 60, connectedMinutes: 92, first: 540, last: 631, gaps: [[571, 631]]}]}, {name: 'Νίκος Δοκιμή', informed: false, activeMinutes: 0, idleMinutes: 0, connectedMinutes: 0, days: [], work: []}];
test('the report explains what a gap means and never calls it sitting', async () => {
  const input = {stores: [{name: 'LAB', enabledAt: '2026-12-22T06:00:00Z', people}], from: '2026-12-21', to: '2026-12-27'}, {subject, text} = activityEmail(input), sections = activitySections(input);
  assert.match(subject, /21\/12\/2026 – 27\/12\/2026 · LAB/);
  const all = text + sections.map(s => `${s.heading}\n${s.text}`).join('\n');
  assert.match(all, /χωρίς καταγεγραμμένη ενέργεια 1ω 00λ/); assert.match(all, /Δεν σημαίνει ότι ο εργαζόμενος δεν εργαζόταν/);
  assert.match(all, /09:31–10:31/); assert.match(all, /Οριστικοποίηση τιμολογίου 4/); assert.match(all, /μετρά από 22\/12\/2026/);
  assert.doesNotMatch(all, /κάθε?ται|καθόταν|τεμπέλ/i);
  const pdf = await buildReportPdf({title: 'Εβδομαδιαία αναφορά BackOffice', storeName: 'LAB', generatedAt: '28/12/2026', sections});
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
});

test('one email per owner and week, from Monday 08:45, only to the owner address', async () => {
  const claimed = new Set(), sent = [], stores = [{id: 's1', name: 'Α', companyId: 'c1'}, {id: 's2', name: 'Β', companyId: 'c1'}];
  const db = {async $queryRaw(s, ...v) {const q = s.join('?');
    if (q.includes('DISTINCT ON ("storeId")')) return stores.map(x => ({storeId: x.id, companyId: 'c1', details: {enabled: true, email: 'owner@example.com', enabledAt: '2026-12-22T06:00:00Z'}}));
    if (q.startsWith('INSERT INTO')) {if (claimed.has(v[0])) return []; claimed.add(v[0]); return [{id: v[0]}];}
    return [];}, async $executeRaw() {return 1;}};
  const go = iso => runWeeklyActivity(db, {stores, now: new Date(iso), buildPdf: async () => Buffer.from('%PDF'), send: async m => {sent.push(m); return {accepted: [m.to]};}});
  await go('2026-12-28T06:30:00Z'); assert.equal(sent.length, 0);
  await go('2026-12-28T06:50:00Z'); await go('2026-12-28T07:00:00Z'); await go('2026-12-30T07:00:00Z');
  assert.equal(sent.length, 1); assert.equal(sent[0].to, 'owner@example.com'); assert.match(sent[0].filename, /2026-12-21_2026-12-27/);
});

// Εύρημα LAB 26/12/2026: η ρύθμιση είχε μπει σε οθόνη που δεν ανοίγει από κανένα μενού.
test('the owner setting is mounted on the reachable «Προσωπικό & Πρόγραμμα» page, never for staff sessions', () => {
  const main = readFileSync(new URL('../../client/src/main.jsx', import.meta.url), 'utf8');
  const at = main.indexOf('<ActivityReportSettings'), line = main.slice(main.lastIndexOf('\n', at), main.indexOf('\n', at));
  assert.ok(at > 0); assert.match(line, /page==="workforce"&&\(user\.role==="OWNER"\|\|user\.role==="SUPER_ADMIN"\|\|supportContext\)/);
  assert.ok(main.indexOf('if(user.staffAccess)return') < at, 'ο εργαζόμενος επιστρέφει νωρίτερα σε δική του οθόνη');
});
