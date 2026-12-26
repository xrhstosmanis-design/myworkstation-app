import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {clearSupportSession, dropStaleSupportSession, supportContextIsStale} from '../../client/src/utils/support-session-cleanup.mjs';

const token = claims => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
const storage = values => {const m = new Map(Object.entries(values)); return {getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), keys: () => [...m.keys()]};};
const lab = {companyId: 'lab', companyName: 'ΕΡΓΑΣΤΗΡΙΟ', storeId: 's1', storeName: 'ΔΟΚΙΜΩΝ', destination: 'BACKOFFICE'}, stored = JSON.stringify(lab);
const support = {tokenType: 'BACKOFFICE_USER', id: 'a', isSuperAdmin: true, companyId: 'lab', supportContext: lab};

test('a live support session keeps its customer, also after renewal', () => {
  assert.equal(supportContextIsStale(token(support), stored), false);
  assert.equal(supportContextIsStale(token({...support, exp: 2}), stored), false);
  const local = storage({token: token(support), supportContext: stored, user: '{}'}), temp = storage({platformToken: 'p'});
  assert.equal(dropStaleSupportSession(local, temp), false);
  assert.deepEqual([local.keys(), temp.keys()], [['token', 'supportContext', 'user'], ['platformToken']]);
});

test('a customer label left over from an earlier session is dropped together with its old return token', () => {
  const fresh = token({tokenType: 'BACKOFFICE_USER', id: 'a', isSuperAdmin: true, companyId: 'platform'});
  const local = storage({token: fresh, supportContext: stored, user: '{}', platformUser: '{}'}), temp = storage({platformToken: 'expired', other: 'x'});
  assert.equal(dropStaleSupportSession(local, temp), true);
  assert.deepEqual([local.keys(), temp.keys()], [['token', 'platformUser'], ['other']]);
});

test('another company, another store, no token and unreadable data all count as stale', () => {
  for (const other of [{...lab, companyId: 'kat'}, {...lab, storeId: 's2'}, {...lab, storeId: null}]) assert.equal(supportContextIsStale(token({...support, supportContext: other}), stored), true);
  assert.equal(supportContextIsStale(null, stored), true);
  assert.equal(supportContextIsStale('bad', stored), true);
  assert.equal(supportContextIsStale(token(support), '{bad'), true);
});

test('ordinary sessions and a till opened from the BackOffice are left alone', () => {
  const owner = token({tokenType: 'BACKOFFICE_USER', id: 'o', companyId: 'c'});
  assert.equal(supportContextIsStale(owner, null), false);
  assert.equal(supportContextIsStale(owner, 'null'), false);
  assert.equal(supportContextIsStale(token({tokenType: 'STORE_OPERATOR'}), stored), false);
});

test('the cleanup runs on every platform login and logout, and before the BackOffice reads its context', () => {
  const read = f => readFileSync(new URL(`../../client/src/${f}`, import.meta.url), 'utf8');
  const login = read('components/platform/PlatformSecureLogin.jsx'), admin = read('components/platform/PlatformAdminApp.jsx'), entry = read('entry.jsx');
  assert.ok(login.indexOf('clearSupportSession(localStorage,sessionStorage)') > 0 && login.indexOf('clearSupportSession(localStorage,sessionStorage)') < login.indexOf('localStorage.setItem("token"'));
  assert.match(admin, /removeItem\("platformUser"\);clearSupportSession\(localStorage,sessionStorage\)/);
  assert.ok(entry.indexOf('if(defaultBackoffice)dropStaleSupportSession(') > 0 && entry.indexOf('if(defaultBackoffice)dropStaleSupportSession(') < entry.indexOf('if(defaultBackoffice)installBackofficeDocumentBoundary('));
});
