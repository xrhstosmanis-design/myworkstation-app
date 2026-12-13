// Read-only HTTPS installation smoke: no credentials, account consent or tool calls.
import assert from 'node:assert/strict';

const [origin, revision] = process.argv.slice(2);
if (!origin || new URL(origin).origin !== origin || new URL(origin).protocol !== 'https:' || !/^[a-f0-9]{40}$/.test(revision || '')) {
  throw new Error('Usage: node tools/chatgpt-lab/check-installation.mjs https://canonical-origin EXPECTED_REVISION');
}
const issuer = `${origin}/chatgpt-lab`;
const resource = `${issuer}/mcp`;
async function read(path, options) {
  const response = await fetch(`${origin}${path}`, {...options, redirect: 'error', signal: AbortSignal.timeout(20000)});
  assert.match(response.headers.get('content-type') || '', /application\/json/i, `Expected JSON at ${path}`);
  return {response, body: await response.json()};
}
const health = await read('/api/health');
assert.equal(health.response.status, 200);
assert.equal(health.body.ok, true);
assert.equal(health.body.revision, revision, 'Unexpected deployed revision');
const auth = await read('/.well-known/oauth-authorization-server/chatgpt-lab');
assert.equal(auth.response.status, 200);
assert.equal(auth.body.issuer, issuer);
assert.equal(auth.body.authorization_endpoint, `${issuer}/oauth/authorize`);
assert.equal(auth.body.token_endpoint, `${issuer}/oauth/token`);
assert.deepEqual(auth.body.code_challenge_methods_supported, ['S256']);
assert.deepEqual(auth.body.token_endpoint_auth_methods_supported, ['none']);
assert.deepEqual(auth.body.scopes_supported, ['lab:preview']);
const protectedResource = await read('/.well-known/oauth-protected-resource/chatgpt-lab/mcp');
assert.equal(protectedResource.response.status, 200);
assert.equal(protectedResource.body.resource, resource);
assert.deepEqual(protectedResource.body.authorization_servers, [issuer]);
// No bearer is supplied; this must reject before any authenticated MCP work.
const denied = await read('/chatgpt-lab/mcp', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
assert.equal(denied.response.status, 401);
assert.ok(denied.response.headers.get('www-authenticate')?.includes(`resource_metadata="${origin}/.well-known/oauth-protected-resource/chatgpt-lab/mcp"`));
console.log(`Installation checks passed at ${revision}: healthy revision, OAuth/PKCE metadata and anonymous MCP denial. Account connection and tool acceptance remain NOT TESTED.`);
