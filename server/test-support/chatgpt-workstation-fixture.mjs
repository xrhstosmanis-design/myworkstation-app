import {createHash} from 'node:crypto';
import {createWorkstationAuthority} from '../src/integrations/chatgpt-workstation/authority.js';
import {workstationOAuthConfig, createWorkstationOAuth, WORKSTATION_SCOPE} from '../src/integrations/chatgpt-workstation/oauth-service.js';

export function workstationFixture(origin = 'https://mws.example.invalid') {
  let time = 1800000000000;
  const user = {id: 'fixture-actor', sessionId: 'fixture-session', sessionVersion: 1, role: 'OWNER', platformRole: 'SUPER_ADMIN', isSuperAdmin: true,
    tokenType: 'BACKOFFICE_USER', companyId: 'platform', mustChangePassword: false};
  const state = {session: {userId: user.id, expiresAt: new Date(time + 3600000), revokedAt: null,
    user: {id: user.id, role: 'SUPER_ADMIN', fullName: 'Fictional Super Admin', sessionVersion: 1, totpEnabled: true, mustChangePassword: false}}};
  const authenticate = (req, res, next) => {
    if (req.headers.authorization !== 'Bearer fixture-native') return res.status(401).json({error: 'login_required'});
    req.user = {...user}; next();
  };
  const now = () => time, db = {userSession: {findUnique: async () => structuredClone(state.session)}};
  const authority = createWorkstationAuthority({authenticate, db, allowedActorIds: [user.id], now});
  const config = workstationOAuthConfig({publicOrigin: origin, actorId: user.id, clientId: 'fixture-real-client', redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect'}, {allowInsecureLoopback: true});
  const oauth = createWorkstationOAuth({config, authority, now}), verifier = 'x'.repeat(43);
  const query = {response_type: 'code', client_id: config.clientId, redirect_uri: config.redirectUri, scope: WORKSTATION_SCOPE,
    resource: config.resource, state: 'fixture-state', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url'), ui_locales: 'en-US'};
  const bodyFor = code => ({grant_type: 'authorization_code', client_id: config.clientId, redirect_uri: config.redirectUri,
    resource: config.resource, code, code_verifier: verifier});
  const request = () => ({headers: {authorization: 'Bearer fixture-native'}, user: {...user}});
  return {state, user, authenticate, authority, config, oauth, query, bodyFor, request, now, advance: ms => {time += ms;}};
}
