import {hkdfSync} from 'node:crypto';
import {claudeWorkstationConfig} from './config.js';
import {createClaudeAuthority} from './authority.js';
import {createNativeClient} from './native-client.js';
import {createClaudeWorkstationRouter} from './http-app.js';
import {createPlatformAccess} from './platform.js';
import {createModuleGate} from './module-gate.js';
import {listReportRecipients, buildReportPdf, createReportMailer} from './report-email.js';
import express from 'express';
import {fileURLToPath} from 'node:url';
import {createHelpChatRouter} from './help-chat-routes.js';
import {createHelpStore, createAnthropicClient, loadManual} from './help-chat-core.js';
import {createConfirmations} from './confirmations.js';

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
  const platform = createPlatformAccess({db, native}), send = createReportMailer({env});
  // Company/store of a send are resolved server-side from the grant, never from tool input.
  const scope = async (grant, storeId) => {
    const [row] = await db.$queryRaw`SELECT s."id",s."name",s."companyId" FROM "Store" s WHERE s."id"=${storeId} AND s."active"=TRUE LIMIT 1`;
    if (!row || (grant.kind !== 'SUPER_ADMIN' && row.companyId !== grant.identity.companyId)) throw Object.assign(Error('MWS_STORE_NOT_FOUND'), {code: 'MWS_STORE_NOT_FOUND', status: 404});
    return {companyId: row.companyId, storeId: row.id, storeName: row.name};
  };
  const reportMail = {scope, recipients: s => listReportRecipients(db, s), pdf: buildReportPdf, send};
  const authority = createClaudeAuthority({authenticate, db}), moduleGate = createModuleGate({db});
  // 23/12/2026: Βοήθεια Claude μέσα στο MyWorkStation (κλειδί ANTHROPIC_API_KEY στον server· χωρίς αυτό «μη ρυθμισμένο»).
  const help = createHelpChatRouter({authority, native, platform, moduleGate, confirmations: createConfirmations(), db,
    store: createHelpStore(db), anthropic: createAnthropicClient({apiKey: env.ANTHROPIC_API_KEY}),
    manual: loadManual(fileURLToPath(new URL('../../../../docs/manual/', import.meta.url))), model: env.CLAUDE_HELP_MODEL || 'claude-sonnet-5-5'});
  const mcp = createClaudeWorkstationRouter({config, authority, native,
    platform, reportMail, moduleGate,
    oauthOptions: {secret: deriveOAuthKey(env.CLAUDE_WORKSTATION_SECRET || env.JWT_SECRET), renewNative, logoutNative}});
  const root = express.Router();
  root.use(help);
  root.use(mcp);
  return root;
}
