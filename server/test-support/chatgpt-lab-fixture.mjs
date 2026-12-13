import {createHash} from "node:crypto";
import {createLabAuthority, LAB_BINDING} from "../src/integrations/chatgpt-lab/authority.js";
import {createLabOAuth, labOAuthConfig, LAB_SCOPE} from "../src/integrations/chatgpt-lab/oauth-service.js";

export function fixture(origin = 'https://lab.example.invalid') {
  let time = 1_800_000_000_000;
  const state = {entitled: true, session: {id: 'fixture-session', userId: 'fixture-owner', expiresAt: new Date(time + 3_600_000), revokedAt: null,
    user: {id: 'fixture-owner', fullName: 'Fictional Owner', role: 'SUPER_ADMIN', companyId: 'platform-company', sessionVersion: 1, mustChangePassword: false, totpEnabled: true}},
    store: {id: LAB_BINDING.storeId, companyId: LAB_BINDING.companyId, active: true, name: 'ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ',
      company: {id: LAB_BINDING.companyId, name: 'MYWORKSTATION LAB', active: true}}};
  const db = {userSession: {findUnique: async ({where}) => where.id === state.session.id ? structuredClone(state.session) : null},
    store: {findUnique: async ({where}) => where.id === LAB_BINDING.storeId ? structuredClone(state.store) : null}};
  const authority = createLabAuthority({db, actorId: 'fixture-owner', now: () => time, checkEntitlement: async () => state.entitled});
  const config = labOAuthConfig({publicOrigin: origin, actorId: 'fixture-owner', clientId: 'fixture-client',
    redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect'}, {allowInsecureLoopback: true});
  const oauth = createLabOAuth({config, authority, now: () => time});
  const user = {id: 'fixture-owner', sessionId: 'fixture-session', sessionVersion: 1, platformRole: 'SUPER_ADMIN', role: 'OWNER',
    tokenType: 'BACKOFFICE_USER', isSuperAdmin: true, companyId: 'platform-company', mustChangePassword: false};
  const verifier = 'x'.repeat(43);
  const query = {response_type: 'code', client_id: config.clientId, redirect_uri: config.redirectUri, resource: config.resource,
    scope: LAB_SCOPE, state: 'fixture-client-state', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')};
  const bodyFor = code => ({grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: config.redirectUri,
    resource: config.resource, code, code_verifier: verifier});
  const code = async () => {
    const pending = oauth.begin(query);
    const result = await oauth.consent(pending, user, 'allow');
    return new URL(result.redirect).searchParams.get('code');
  };
  return {state, db, authority, config, oauth, user, verifier, query, bodyFor, code, now: () => time, advance: ms => {time += ms;}};
}
