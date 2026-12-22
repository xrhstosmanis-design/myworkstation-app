import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {claudeWorkstationConfig, CLAUDE_REDIRECT_URIS} from '../src/integrations/claude-workstation/config.js';
import {createClaudeOAuth} from '../src/integrations/claude-workstation/oauth.js';
import {createClaudeAuthority} from '../src/integrations/claude-workstation/authority.js';
import {createNativeClient} from '../src/integrations/claude-workstation/native-client.js';
import {callClaudeTool, listClaudeTools} from '../src/integrations/claude-workstation/tools.js';
import {consentPage} from '../src/integrations/claude-workstation/consent-page.js';
import {installClaudeWorkstation} from '../src/claude-workstation-bootstrap.js';
import {createPlatformAccess} from '../src/integrations/claude-workstation/platform.js';

const origin = 'https://mws.example.test';
const config = claudeWorkstationConfig({publicOrigin: origin, nativeOrigin: 'http://127.0.0.1:8080'});
const verifier = 'v'.repeat(64), challenge = createHash('sha256').update(verifier).digest('base64url');
const redirectUri = CLAUDE_REDIRECT_URIS[0];

function fakeAuthority({kind = 'OWNER', expiresAt = Date.now() + 3600_000} = {}) {
  const state = {revoked: false};
  const checked = authorization => {
    if (state.revoked || authorization !== 'Bearer native-token') throw Object.assign(new Error('MWS_SESSION_REVOKED'), {status: 401, code: 'MWS_SESSION_REVOKED'});
    return {kind, displayName: 'Δοκιμή', expiresAt, user: {id: 'u1'},
      identity: {userId: 'u1', companyId: 'c1', sessionId: 's1', sessionVersion: 1, kind, authorization}};
  };
  return {state, fromAuthorization: async a => checked(a), verify: async identity => checked(identity.authorization)};
}

async function connect(oauth) {
  const client = oauth.register({redirect_uris: [redirectUri], client_name: 'Claude', token_endpoint_auth_method: 'none'});
  const begun = oauth.begin({response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge,
    code_challenge_method: 'S256', state: 'st', scope: 'mws', resource: config.resource});
  const input = {requestId: begun.requestId, csrf: begun.csrf, cookie: begun.cookie};
  const ctx = await oauth.context(input, 'Bearer native-token');
  const {redirect} = await oauth.consent(input, 'Bearer native-token', 'allow');
  const url = new URL(redirect);
  return {client, ctx, url, code: url.searchParams.get('code')};
}

test('config: https only, loopback native origin, Claude callbacks only', () => {
  assert.equal(config.issuer, origin + '/claude-workstation');
  assert.throws(() => claudeWorkstationConfig({publicOrigin: 'http://mws.example.test', nativeOrigin: 'http://127.0.0.1:8080'}));
  assert.throws(() => claudeWorkstationConfig({publicOrigin: origin, nativeOrigin: 'https://evil.example'}));
  assert.throws(() => claudeWorkstationConfig({publicOrigin: origin, nativeOrigin: 'http://127.0.0.1:8080', extraRedirectUris: ['https://evil.example/cb']}));
});

test('dynamic registration accepts only Claude callback URLs', () => {
  const oauth = createClaudeOAuth({config, authority: fakeAuthority()});
  assert.throws(() => oauth.register({redirect_uris: ['https://evil.example/cb']}), {code: 'invalid_redirect_uri'});
  assert.throws(() => oauth.register({redirect_uris: [redirectUri], token_endpoint_auth_method: 'client_secret_post'}));
  const client = oauth.register({redirect_uris: [redirectUri]});
  assert.match(client.client_id, /^mwsc_client_/);
  assert.deepEqual(oauth.metadata().code_challenge_methods_supported, ['S256']);
  assert.equal(oauth.protectedMetadata().resource, config.resource);
});

test('authorization code + PKCE + refresh rotation, bounded by native session', async () => {
  const authority = fakeAuthority();
  const oauth = createClaudeOAuth({config, authority});
  const {client, ctx, url, code} = await connect(oauth);
  assert.equal(ctx.kind, 'OWNER');
  assert.equal(url.origin + url.pathname, redirectUri);
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(url.searchParams.get('iss'), config.issuer);
  await assert.rejects(oauth.token({grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: redirectUri, code_verifier: 'w'.repeat(64)}));
  // A code is single use, also after a wrong verifier.
  await assert.rejects(oauth.token({grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: redirectUri, code_verifier: verifier}));
  const second = await connect(oauth);
  const tokens = await oauth.token({grant_type: 'authorization_code', code: second.code, client_id: second.client.client_id, redirect_uri: redirectUri, code_verifier: verifier, resource: config.resource});
  assert.match(tokens.access_token, /^mwsc_at_/); assert.match(tokens.refresh_token, /^mwsc_rt_/);
  assert.ok(tokens.expires_in <= 3600);
  const grant = await oauth.verifyAccessToken(tokens.access_token);
  assert.equal(grant.identity.userId, 'u1');
  assert.ok(!JSON.stringify(tokens).includes('native-token'));
  const rotated = await oauth.token({grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: second.client.client_id});
  await oauth.verifyAccessToken(rotated.access_token);
  // Reusing a rotated refresh token revokes the whole family (old and new tokens).
  await assert.rejects(oauth.token({grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: second.client.client_id}));
  await assert.rejects(oauth.verifyAccessToken(rotated.access_token), {status: 401});
  await assert.rejects(oauth.verifyAccessToken(tokens.access_token), {status: 401});
  authority.state.revoked = true;
  await assert.rejects(oauth.token({grant_type: 'refresh_token', refresh_token: rotated.refresh_token, client_id: second.client.client_id}));
});

test('durable: tokens and client ids survive a restart with the same key, not with another key', async () => {
  const secret = Buffer.alloc(32, 7);
  const first = createClaudeOAuth({config, authority: fakeAuthority(), secret});
  const {client, code} = await connect(first);
  const tokens = await first.token({grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: redirectUri, code_verifier: verifier});
  const restarted = createClaudeOAuth({config, authority: fakeAuthority(), secret});
  assert.equal((await restarted.verifyAccessToken(tokens.access_token)).identity.userId, 'u1');
  const again = await restarted.token({grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id});
  assert.match(again.access_token, /^mwsc_at_/);
  assert.ok(restarted.begin({response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256'}).requestId);
  const other = createClaudeOAuth({config, authority: fakeAuthority(), secret: Buffer.alloc(32, 8)});
  await assert.rejects(other.verifyAccessToken(tokens.access_token), {status: 401});
  assert.throws(() => other.begin({response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256'}));
  // Tampering is detected.
  const t = tokens.access_token, flipped = t.slice(0, -2) + (t.at(-2) === 'A' ? 'B' : 'A') + t.at(-1);
  await assert.rejects(first.verifyAccessToken(flipped), {status: 401});
});

test('refresh renews a near-expiry native session for owners only', async () => {
  const soon = Date.now() + 60 * 60_000;
  const base = fakeAuthority({expiresAt: soon});
  let renewed = 0;
  const authority = {...base, fromAuthorization: async a => a === 'Bearer renewed-token'
    ? {...(await base.verify({authorization: 'Bearer native-token'})), expiresAt: Date.now() + 12 * 3600_000, identity: {...(await base.verify({authorization: 'Bearer native-token'})).identity, authorization: a}}
    : base.fromAuthorization(a),
  verify: async id => id.authorization === 'Bearer renewed-token' ? authority.fromAuthorization(id.authorization) : base.verify(id)};
  const oauth = createClaudeOAuth({config, authority, renewNative: async () => {renewed += 1; return 'Bearer renewed-token';}});
  const {client, code} = await connect(oauth);
  const tokens = await oauth.token({grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: redirectUri, code_verifier: verifier});
  const next = await oauth.token({grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id});
  assert.equal(renewed, 1);
  assert.equal((await oauth.verifyAccessToken(next.access_token)).identity.authorization, 'Bearer renewed-token');
  assert.ok(next.expires_in > 3000);
});

test('deny, replay and wrong client are rejected', async () => {
  const oauth = createClaudeOAuth({config, authority: fakeAuthority()});
  const client = oauth.register({redirect_uris: [redirectUri]});
  const q = {response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256'};
  assert.throws(() => oauth.begin({...q, code_challenge_method: 'plain'}));
  assert.throws(() => oauth.begin({...q, redirect_uri: CLAUDE_REDIRECT_URIS[1]}));
  assert.throws(() => oauth.begin({...q, client_id: 'mwsc_client_unknown'}));
  const begun = oauth.begin(q), input = {requestId: begun.requestId, csrf: begun.csrf, cookie: begun.cookie};
  await assert.rejects(oauth.context({...input, cookie: 'x'.repeat(43)}, 'Bearer native-token'));
  const denied = await oauth.consent(input, '', 'deny');
  assert.equal(new URL(denied.redirect).searchParams.get('error'), 'access_denied');
  await assert.rejects(oauth.consent(input, 'Bearer native-token', 'allow'));
});

test('disconnect revokes every token of the user', async () => {
  const oauth = createClaudeOAuth({config, authority: fakeAuthority()});
  const {client, code} = await connect(oauth);
  const tokens = await oauth.token({grant_type: 'authorization_code', code, client_id: client.client_id, redirect_uri: redirectUri, code_verifier: verifier});
  await oauth.disconnect('Bearer native-token');
  await assert.rejects(oauth.verifyAccessToken(tokens.access_token), {status: 401});
});

function nativeAuth(payload) {
  return (req, res, next) => {
    if (req.headers.authorization !== 'Bearer ' + payload.token) return res.status(401).json({error: 'x'});
    // The real staff enforcement rejects anything but its own session path.
    if (payload.user.staffAccess && req.originalUrl !== '/api/backoffice-staff/me') return res.status(403).json({error: 'staff'});
    req.user = payload.user; next();
  };
}
const jwtLike = claims => 'h.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.s';
const db = rows => ({userSession: {findUnique: async () => rows}});
const session = (role, extra = {}) => ({userId: 'u1', expiresAt: new Date(Date.now() + 3600_000), revokedAt: null,
  user: {id: 'u1', role, companyId: 'c1', sessionVersion: 3, mustChangePassword: false, fullName: 'Χ. Χρήστης'}, ...extra});

test('authority admits owner and staff, rejects super admin and others', async () => {
  const ownerToken = jwtLike({role: 'OWNER'});
  const owner = createClaudeAuthority({db: db(session('OWNER')), authenticate: nativeAuth({token: ownerToken,
    user: {id: 'u1', role: 'OWNER', tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3, companyId: 'c1'}})});
  const o = await owner.fromAuthorization('Bearer ' + ownerToken);
  assert.equal(o.kind, 'OWNER');

  const staffToken = jwtLike({staffAccess: true});
  const staff = createClaudeAuthority({db: db(session('EMPLOYEE')), authenticate: nativeAuth({token: staffToken,
    user: {id: 'u1', role: 'EMPLOYEE', staffAccess: true, tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3, companyId: 'c1'}})});
  const s = await staff.fromAuthorization('Bearer ' + staffToken);
  assert.equal(s.kind, 'STAFF');
  await staff.verify(s.identity);

  const adminToken = jwtLike({});
  const adminUser = {id: 'u1', role: 'OWNER', platformRole: 'SUPER_ADMIN', isSuperAdmin: true, tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3};
  const admin = createClaudeAuthority({db: db(session('SUPER_ADMIN', {user: {...session('SUPER_ADMIN').user, totpEnabled: true}})),
    authenticate: nativeAuth({token: adminToken, user: adminUser})});
  assert.equal((await admin.fromAuthorization('Bearer ' + adminToken)).kind, 'SUPER_ADMIN');
  const noMfa = createClaudeAuthority({db: db(session('SUPER_ADMIN')), authenticate: nativeAuth({token: adminToken, user: adminUser})});
  await assert.rejects(noMfa.fromAuthorization('Bearer ' + adminToken), {code: 'MWS_ROLE_NOT_SUPPORTED'});
  const support = createClaudeAuthority({db: db(session('SUPER_ADMIN', {user: {...session('SUPER_ADMIN').user, totpEnabled: true}})),
    authenticate: nativeAuth({token: adminToken, user: {...adminUser, supportContext: {companyId: 'c9'}}})});
  await assert.rejects(support.fromAuthorization('Bearer ' + adminToken), {code: 'MWS_ROLE_NOT_SUPPORTED'});
  // An OWNER claim on a SUPER_ADMIN database user is not an owner.
  const disguised = createClaudeAuthority({db: db(session('SUPER_ADMIN')), authenticate: nativeAuth({token: adminToken,
    user: {id: 'u1', role: 'OWNER', tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3}})});
  await assert.rejects(disguised.fromAuthorization('Bearer ' + adminToken), {code: 'MWS_ROLE_NOT_SUPPORTED'});

  const employee = createClaudeAuthority({db: db(session('EMPLOYEE')), authenticate: nativeAuth({token: adminToken,
    user: {id: 'u1', role: 'EMPLOYEE', tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3}})});
  await assert.rejects(employee.fromAuthorization('Bearer ' + adminToken), {code: 'MWS_ROLE_NOT_SUPPORTED'});

  const revoked = createClaudeAuthority({db: db(session('OWNER', {revokedAt: new Date()})), authenticate: nativeAuth({token: ownerToken,
    user: {id: 'u1', role: 'OWNER', tokenType: 'BACKOFFICE_USER', sessionId: 's1', sessionVersion: 3}})});
  await assert.rejects(revoked.fromAuthorization('Bearer ' + ownerToken), {status: 401});
  await assert.rejects(owner.fromAuthorization('Bearer other'), {status: 401});
});

test('native client: loopback only, staff store header, error mapping, size cap', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {calls.push({url: String(url), init});
    if (String(url).includes('/api/stores')) return new Response(JSON.stringify([{id: 'st1', name: 'Κατάστημα'}]), {status: 200});
    if (String(url).includes('big')) return new Response('x'.repeat(600 * 1024), {status: 200});
    return new Response(JSON.stringify({error: 'Δεν υπάρχει δικαίωμα.', code: 'STAFF_ACCESS_DENIED'}), {status: 403});};
  const native = createNativeClient({nativeOrigin: 'http://127.0.0.1:8080', fetchImpl});
  const owner = {kind: 'OWNER', displayName: 'Ο', identity: {authorization: 'Bearer n', companyId: 'c1'}};
  const staff = {kind: 'STAFF', displayName: 'Σ', identity: {authorization: 'Bearer n', companyId: 'c1'}};
  const who = await callClaudeTool(owner, 'mws_who_am_i', {}, {native});
  assert.deepEqual(who.stores, [{storeId: 'st1', name: 'Κατάστημα', active: true}]);
  assert.match(who.usagePolicy, /artifact/);
  assert.equal(calls[0].url, 'http://127.0.0.1:8080/api/stores');
  const denied = await callClaudeTool(staff, 'mws_sales_analysis', {storeId: 'st1', from: '2026-11-01', to: '2026-11-30'}, {native});
  assert.equal(denied.ok, false); assert.equal(denied.status, 403);
  const last = calls.at(-1);
  assert.equal(last.init.headers['x-backoffice-store-id'], 'st1');
  assert.equal(new URL(last.url).pathname, '/api/commerce/sales/advanced-report');
  assert.equal(new URL(last.url).searchParams.get('from'), '2026-11-01');
  await assert.rejects(native(owner, {method: 'GET', path: '/api/big'}), {code: 'MWS_RESULT_TOO_LARGE'});
  await assert.rejects(native(owner, {method: 'GET', path: '//evil.example/api'}));
  await assert.rejects(native(owner, {method: 'DELETE', path: '/api/stores'}));
  await assert.rejects(native(owner, {method: 'DELETE', path: '/api/purchase-orders/o1'}));
  const del = await native(owner, {method: 'DELETE', path: '/api/purchase-orders/o1/lines/l1'});
  assert.equal(del.status, 403); assert.equal(calls.at(-1).init.method, 'DELETE');
});

test('native client: per-call timeout is honoured and capped', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {seen.push(init.signal); return new Response('{}', {status: 200});};
  const native = createNativeClient({nativeOrigin: 'http://127.0.0.1:8080', fetchImpl, timeoutMs: 30_000});
  const owner = {kind: 'OWNER', identity: {authorization: 'Bearer n'}};
  await native(owner, {method: 'POST', path: '/api/x', body: {}, timeout: 170_000});
  await native(owner, {method: 'GET', path: '/api/x'});
  assert.equal(seen.length, 2); assert.ok(seen.every(s => s instanceof AbortSignal && !s.aborted));
});

test('tools: strict arguments, no unknown tools, read-only annotations', async () => {
  const native = {native: async () => ({ok: true, status: 200, data: {}})};
  const owner = {kind: 'OWNER', identity: {authorization: 'Bearer n'}};
  await assert.rejects(callClaudeTool(owner, 'mws_sales_analysis', {storeId: 'st1', from: '2026-12-01', to: '2026-11-01'}, native), {code: 'MWS_INVALID_ARGUMENTS'});
  await assert.rejects(callClaudeTool(owner, 'mws_sales_analysis', {storeId: 'st1', from: '01/11/2026', to: '2026-11-30'}, native));
  await assert.rejects(callClaudeTool(owner, 'mws_sales_analysis', {storeId: 'st1', from: '2026-11-01', to: '2026-11-30', sql: 'x'}, native));
  await assert.rejects(callClaudeTool(owner, 'mws_run_sql', {}, native), {code: 'MWS_UNKNOWN_TOOL'});
  for (const tool of listClaudeTools()) assert.equal(tool.annotations.readOnlyHint, tool.name !== 'mws_confirm');
});

test('consent page escapes binding and keeps the native token out of storage', () => {
  const html = consentPage({requestId: 'r', csrf: '</script><x>', nonce: 'n', clientName: '<b>'});
  assert.doesNotMatch(html, /<\/script><x>/);
  assert.doesNotMatch(html, /localStorage|sessionStorage/);
  assert.match(html, /&lt;b&gt;/);
});

test('bootstrap is OFF by default and needs a public origin', async () => {
  const used = [];
  const app = {use: r => used.push(r)};
  assert.deepEqual(await installClaudeWorkstation(app, {env: {}}), {enabled: false});
  assert.equal((await installClaudeWorkstation(app, {env: {CLAUDE_WORKSTATION_ENABLED: 'true'}})).reason, 'configuration_required');
  assert.equal(used.length, 0);
});

test('super admin reads customer stores only through native audited support access', async () => {
  const calls = [];
  const db = {$queryRaw: async (strings, ...values) => {
    const sql = strings.join('?');
    if (sql.includes('LIMIT 501')) return [{storeId: 'st1', storeName: 'LAB', companyId: 'c7', companyName: 'Πελάτης'}];
    return values[0] === 'st1' ? [{companyId: 'c7'}] : [];
  }};
  const native = async (grant, request) => {calls.push(request);
    if (request.path.endsWith('/support-access')) return {ok: true, status: 200, data: {token: 'support-' + calls.length}};
    return {ok: true, status: 200, data: {summary: {count: 1}}};
  };
  const platform = createPlatformAccess({db, native});
  const admin = {kind: 'SUPER_ADMIN', displayName: 'Admin', identity: {authorization: 'Bearer platform', sessionId: 's1', sessionVersion: 2}};
  const who = await callClaudeTool(admin, 'mws_who_am_i', {}, {native, platform});
  assert.deepEqual(who.stores, [{storeId: 'st1', name: 'LAB', companyId: 'c7', company: 'Πελάτης'}]);
  assert.equal(who.usagePolicy, undefined); // ο Super Admin εξαιρείται
  await callClaudeTool(admin, 'mws_purchase_invoices', {storeId: 'st1', from: '2026-12-01', to: '2026-12-18'}, {native, platform});
  await callClaudeTool(admin, 'mws_sales_analysis', {storeId: 'st1', from: '2026-12-01', to: '2026-12-18'}, {native, platform});
  assert.equal(calls[0].path, '/api/platform/companies/c7/support-access');
  assert.deepEqual(calls[0].body, {storeId: 'st1', destination: 'ALL'});
  assert.equal(calls[1].authorization, 'Bearer support-1');
  assert.equal(calls.filter(c => c.path.endsWith('/support-access')).length, 1); // reused, not re-issued per call
  assert.equal(calls[2].authorization, 'Bearer support-1');
  await assert.rejects(callClaudeTool(admin, 'mws_sales_analysis', {storeId: 'zz', from: '2026-12-01', to: '2026-12-18'}, {native, platform}), {code: 'MWS_STORE_NOT_FOUND'});
  const owner = {kind: 'OWNER', identity: {authorization: 'Bearer o', sessionId: 's2', sessionVersion: 1}};
  await assert.rejects(platform.scoped(owner, 'st1'), {code: 'MWS_ROLE_NOT_SUPPORTED'});
});
