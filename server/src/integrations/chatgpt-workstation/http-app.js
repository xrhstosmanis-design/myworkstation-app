import express from 'express';
import {randomBytes} from 'node:crypto';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {CallToolRequestSchema, ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {createWorkstationReportCore} from './report-core.js';
import {createWorkstationOAuth, WORKSTATION_SCOPE} from './oauth-service.js';
import {consentPage} from './consent-page.js';

const BASE = '/chatgpt-workstation';
const cookieName = 'mws_real_consent';
const metadataPaths = ['/.well-known/oauth-authorization-server/chatgpt-workstation', '/.well-known/oauth-protected-resource/chatgpt-workstation/mcp'];
const paths = new Set([...metadataPaths, ...['authorize', 'context', 'consent', 'token', 'revoke', 'disconnect'].map(p => `${BASE}/oauth/${p}`), `${BASE}/mcp`]);

export function createWorkstationHttpRouter({config, authority, authenticate, createSession, listStores, buildFile, definitions, now = Date.now, oauthFactory = createWorkstationOAuth}) {
  if (typeof authenticate !== 'function') throw new Error('Existing session authentication is required');
  const router = express.Router();
  const oauth = oauthFactory({config, authority, now});
  const core = createWorkstationReportCore({authorize: oauth.verifyAccessToken, createSession, listStores, buildFile, definitions, publicOrigin: config.publicOrigin, now});
  const challenge = `Bearer resource_metadata="${config.protectedMetadata}", scope="${(oauth.requiredScopes || [WORKSTATION_SCOPE]).join(' ')}"`;
  const wrapped = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const sameOrigin = (req, res, next) => req.get('origin') === config.publicOrigin ? next() : res.status(403).json({error: 'origin_rejected'});
  const pendingInput = req => ({requestId: req.body?.requestId, csrf: req.body?.csrf,
    cookie: String(req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)});
  router.use((req, res, next) => {
    if (!paths.has(req.path) && !/^\/chatgpt-workstation\/files\/[A-Za-z0-9_-]{43}$/.test(req.path)) return next('router');
    res.set({'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY'});
    if (req.get('host') !== config.host || (req.get('origin') && ![config.publicOrigin, 'https://chatgpt.com'].includes(req.get('origin')))) return res.status(403).json({error: 'origin_rejected'});
    if (Number(req.get('content-length') || 0) > 16_384 ||
        (req.body !== undefined && Buffer.byteLength(JSON.stringify(req.body)) > 16_384)) return res.status(413).json({error: 'request_too_large'});
    next();
  });
  router.use(express.json({limit: '16kb'}), express.urlencoded({extended: false, limit: '8kb', parameterLimit: 12}));
  router.get(metadataPaths[0], (_req, res) => res.json(oauth.metadata()));
  router.get(metadataPaths[1], (_req, res) => res.json(oauth.protectedMetadata()));
  router.get(`${BASE}/oauth/authorize`, wrapped(async (req, res) => {
    const request = await oauth.begin(req.query), nonce = randomBytes(24).toString('base64url');
    res.set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
    res.cookie(cookieName, request.cookie, {httpOnly: true, secure: config.secure, sameSite: 'lax', path: `${BASE}/oauth`, maxAge: 300_000});
    res.type('html').send(consentPage({...request, nonce, renewable: oauth.metadata().grant_types_supported.includes('refresh_token')}));
  }));
  router.post(`${BASE}/oauth/context`, sameOrigin, authenticate, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).some(k => !['requestId', 'csrf'].includes(k))) return res.status(400).json({error: 'invalid_request'});
    res.json(await oauth.context(pendingInput(req), req));
  }));
  router.post(`${BASE}/oauth/consent`, sameOrigin, authenticate, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).some(k => !['requestId', 'csrf', 'decision'].includes(k))) return res.status(400).json({error: 'invalid_request'});
    res.json(await oauth.consent(pendingInput(req), req, req.body?.decision));
  }));
  router.post(`${BASE}/oauth/token`, wrapped(async (req, res) => res.json(await oauth.exchange(req.body))));
  router.post(`${BASE}/oauth/revoke`, wrapped(async (req, res) => {await oauth.revoke(req.body); res.status(200).end();}));
  router.post(`${BASE}/oauth/disconnect`, sameOrigin, authenticate, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).length) return res.status(400).json({error: 'invalid_request'});
    res.json(await oauth.disconnect(req));
  }));
  router.get(`${BASE}/files/:fileId`, wrapped(async (req, res) => {
    const artifact = await core.downloadFile(req.params.fileId);
    res.set({'Content-Type': artifact.mimeType, 'Content-Disposition': 'attachment; filename="' + artifact.filename + '"'}).send(artifact.buffer);
  }));
  router.post(`${BASE}/mcp`, wrapped(async (req, res) => {
    const authorization = req.get('authorization') || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    await oauth.verifyAccessToken(token);
    const server = new Server({name: 'myworkstation', version: '0.1.0'}, {capabilities: {tools: {}}});
    server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: (await core.listTools(token)).map(tool => ({...tool, _meta: {securitySchemes: [{type: 'oauth2', scopes: [WORKSTATION_SCOPE]}]}}))}));
    server.setRequestHandler(CallToolRequestSchema, async request => {
      try {
        const result = await core.callTool(token, request.params.name, request.params.arguments || {});
        return {content: [{type: 'text', text: JSON.stringify(result)}, ...(result.downloadUrl ? [{type: 'resource_link', uri: result.downloadUrl, name: result.filename, mimeType: result.mimeType}] : [])], structuredContent: result};
      } catch (error) {
        return {isError: true, content: [{type: 'text', text: 'Η ανάγνωση δεν ολοκληρώθηκε. Έλεγξε το κατάστημα, την πρόσβαση ή τη σύνδεση. Δεν εμφανίζεται εκτίμηση ή μηδενικό αποτέλεσμα.'}],
          ...(error.status === 401 ? {_meta: {'mcp/www_authenticate': [challenge]}} : {})};
      }
    });
    const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined, enableJsonResponse: true,
      enableDnsRebindingProtection: true, allowedHosts: [config.host], allowedOrigins: [config.publicOrigin, 'https://chatgpt.com']});
    res.once('close', () => {void transport.close().catch(() => {}); void server.close().catch(() => {});});
    try {await server.connect(transport); await transport.handleRequest(req, res, req.body);}
    catch (error) {await transport.close(); await server.close(); throw error;}
  }));
  router.all(`${BASE}/mcp`, (_req, res) => res.status(405).set('Allow', 'POST').json({error: 'method_not_allowed'}));
  router.use((_req, res) => res.status(405).json({error: 'method_not_allowed'}));
  router.use((error, _req, res, _next) => {
    if (res.headersSent) return res.end();
    if ([401, 403].includes(error.status)) res.set('WWW-Authenticate', challenge);
    const known = typeof error.code === 'string' && /^[a-zA-Z_]{1,60}$/.test(error.code);
    const status = error.type === 'entity.too.large' ? 413 : error.status || 503;
    res.status(status).json({error: known ? error.code : status >= 500 ? 'temporarily_unavailable' : 'invalid_request', iss: config.issuer});
  });
  return router;
}
