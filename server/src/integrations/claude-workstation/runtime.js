import {hkdfSync} from 'node:crypto';
import {claudeWorkstationConfig} from './config.js';
import {createClaudeAuthority} from './authority.js';
import {createNativeClient} from './native-client.js';
import {createClaudeWorkstationRouter} from './http-app.js';
import {createPlatformAccess} from './platform.js';

// Durable OAuth key: derived from the existing server secret, separate purpose.
export function deriveOAuthKey(serverSecret) {
  if (typeof serverSecret !== 'string' || serverSecret.length < 16) throw Error('CLAUDE_WORKSTATION_SECRET_REQUIRED');
  return Buffer.from(hkdfSync('sha256', serverSecret, 'mws-claude-workstation', 'oauth-tokens-v1', 32));
}

export function createRuntimeRouter({env, db, authenticate}) {
  const config = claudeWorkstationConfig({publicOrigin: env.CLAUDE_WORKSTATION_PUBLIC_ORIGIN,
    nativeOrigin: `http://127.0.0.1:${Number(env.PORT) || 8080}`});
  const native = createNativeClient({nativeOrigin: config.nativeOrigin});
  const asGrant = authorization => ({kind: 'OWNER', identity: {authorization}});
  const renewNative = async authorization => {
    const r = await native(asGrant(authorization), {method: 'POST', path: '/api/auth/renew', body: {}});
    return r.ok && typeof r.data?.token === 'string' ? 'Bearer ' + r.data.token : null;
  };
  const logoutNative = async authorization => {await native(asGrant(authorization), {method: 'POST', path: '/api/auth/logout', body: {}});};
  return createClaudeWorkstationRouter({config, authority: createClaudeAuthority({authenticate, db}), native,
    platform: createPlatformAccess({db, native}),
    oauthOptions: {secret: deriveOAuthKey(env.CLAUDE_WORKSTATION_SECRET || env.JWT_SECRET), renewNative, logoutNative}});
}
