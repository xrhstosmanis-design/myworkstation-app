import {fail} from './errors.js';

// Claude (claude.ai / Claude apps) completes remote MCP OAuth on this callback.
export const CLAUDE_REDIRECT_URIS = Object.freeze([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);
export const BASE = '/claude-workstation';

export function claudeWorkstationConfig({publicOrigin, nativeOrigin, extraRedirectUris = []}, {allowInsecureLoopback = false} = {}) {
  let origin, native;
  try {origin = new URL(publicOrigin); native = new URL(nativeOrigin);} catch {fail('INVALID_CONFIGURATION');}
  const loopback = url => url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname);
  const local = allowInsecureLoopback && loopback(origin);
  if (origin.origin !== publicOrigin || origin.username || origin.password || (origin.protocol !== 'https:' && !local)) fail('INVALID_CONFIGURATION');
  // Native calls never leave the process host: loopback only.
  if (!loopback(native) || native.origin !== nativeOrigin) fail('INVALID_CONFIGURATION');
  const redirects = [...CLAUDE_REDIRECT_URIS, ...extraRedirectUris];
  for (const uri of extraRedirectUris) {
    const url = new URL(uri);
    if (!(local && loopback(url)) || url.href !== uri) fail('INVALID_CONFIGURATION');
  }
  return Object.freeze({publicOrigin, nativeOrigin, host: origin.host, secure: !local,
    redirectUris: Object.freeze(redirects),
    issuer: `${publicOrigin}${BASE}`, resource: `${publicOrigin}${BASE}/mcp`,
    protectedMetadata: `${publicOrigin}/.well-known/oauth-protected-resource${BASE}/mcp`});
}
