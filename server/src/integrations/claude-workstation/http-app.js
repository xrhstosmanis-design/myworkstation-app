import express from 'express';
import {randomBytes} from 'node:crypto';
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StreamableHTTPServerTransport} from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {CallToolRequestSchema, ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {BASE} from './config.js';
import {createClaudeOAuth, CLAUDE_SCOPE} from './oauth.js';
import {consentPage} from './consent-page.js';
import {TERMS_VERSION} from './store-controls.js';
import {listClaudeTools, callClaudeTool, MWS_USAGE_POLICY} from './tools.js';
import {createConfirmations} from './confirmations.js';

const cookieName = 'mws_claude_consent';
const asMeta = ['/.well-known/oauth-authorization-server' + BASE, BASE + '/.well-known/oauth-authorization-server'];
const prMeta = ['/.well-known/oauth-protected-resource' + BASE + '/mcp', BASE + '/.well-known/oauth-protected-resource'];
const oauthPaths = ['authorize', 'register', 'context', 'consent', 'token', 'revoke', 'disconnect'].map(p => `${BASE}/oauth/${p}`);
const mcpPaths = [`${BASE}/mcp`, `${BASE}/mcp/`];
const paths = new Set([...asMeta, ...prMeta, ...oauthPaths, ...mcpPaths]);

const toolError = error => {
  const code = error?.code;
  const text = code === 'MWS_INVALID_ARGUMENTS' ? 'Μη έγκυρα στοιχεία αιτήματος (ένα από storeId/storeIds/all, ημερομηνίες YYYY-MM-DD, έως 62 ημέρες ή 31 για συμφωνία).'
    : code === 'MWS_STORE_REQUIRED' ? 'Χρειάζεται κατάστημα (storeId από το mws_who_am_i).'
    : code === 'MWS_RESULT_TOO_LARGE' ? 'Το αποτέλεσμα είναι πολύ μεγάλο. Ζήτησε μικρότερο διάστημα ή πιο στενό φίλτρο.'
    : code === 'MWS_BUSY' ? 'Τρέχουν ήδη άλλες βαριές αναφορές. Ζήτησε τες μία μία και δοκίμασε ξανά σε ένα λεπτό.'
    : code === 'MWS_UNKNOWN_TOOL' ? 'Άγνωστο εργαλείο.'
    : code === 'MWS_SMTP_NOT_CONFIGURED' ? 'Η αποστολή email δεν είναι ρυθμισμένη στον server.'
    : code === 'MWS_TOO_MANY_RECIPIENTS' ? 'Πάνω από 100 παραλήπτες. Επίλεξε συγκεκριμένους (only).'
    : code === 'MWS_COMPARE_INCOMPLETE_DAY' ? 'Η σύγκριση γίνεται μόνο για ολοκληρωμένες ημέρες (έως χθες, ώρα Ελλάδας). Χωρίς σύγκριση μπορείς να δεις και τη σημερινή μέρα.'
    : code === 'MWS_TOO_MANY_STORES' ? 'Πάνω από 20 καταστήματα. Επίλεξε συγκεκριμένα καταστήματα (storeIds).'
    : code === 'MWS_STORE_NOT_FOUND' ? 'Δεν βρέθηκε ενεργό κατάστημα με αυτό το storeId.'
    : code === 'MWS_CONFIRMATION_NOT_FOUND' ? 'Η προετοιμασία έληξε ή δεν ανήκει σε αυτή τη σύνδεση. Ετοίμασε ξανά την ενέργεια.'
    : code === 'MWS_CONFIRMATION_RUNNING' ? 'Η ενέργεια εκτελείται ήδη. Περίμενε το αποτέλεσμα πριν δοκιμάσεις ξανά.'
    : 'Η ενέργεια δεν ολοκληρώθηκε. Έλεγξε το κατάστημα, την πρόσβαση ή τη σύνδεση. Δεν εμφανίζεται εκτίμηση ή μηδενικό αποτέλεσμα.';
  return {isError: true, content: [{type: 'text', text}]};
};

export function createClaudeWorkstationRouter({config, authority, native, platform, reportMail, moduleGate, controls, usage, usageReport, videoEnabled, now = Date.now, oauthFactory = createClaudeOAuth, oauthOptions = {}}) {
  const tools = {native, platform, reportMail, moduleGate, controls, usage, usageReport, videoEnabled, publicOrigin: config.publicOrigin, confirmations: createConfirmations({now})};
  const router = express.Router();
  const oauth = oauthFactory({config, authority, now, ...oauthOptions});
  const challenge = `Bearer resource_metadata="${config.protectedMetadata}", scope="${CLAUDE_SCOPE}"`;
  const wrapped = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res)).catch(next);
  const sameOrigin = (req, res, next) => req.get('origin') === config.publicOrigin ? next() : res.status(403).json({error: 'origin_rejected'});
  const bearer = req => req.get('authorization') || '';
  const pendingInput = req => ({requestId: req.body?.requestId, csrf: req.body?.csrf,
    cookie: String(req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1)});

  router.use((req, res, next) => {
    if (!paths.has(req.path)) return next('router');
    res.set({'Cache-Control': 'no-store', 'Pragma': 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY'});
    if (String(req.get('host') || '').toLowerCase().replace(/:443$/, '') !== config.host) return res.status(403).json({error: 'host_rejected'});
    if (Number(req.get('content-length') || 0) > 65_536) return res.status(413).json({error: 'request_too_large'});
    next();
  });
  router.use(express.json({limit: '64kb'}), express.urlencoded({extended: false, limit: '16kb', parameterLimit: 20}));
  for (const p of asMeta) router.get(p, (_req, res) => res.set('Access-Control-Allow-Origin', '*').json(oauth.metadata()));
  for (const p of prMeta) router.get(p, (_req, res) => res.set('Access-Control-Allow-Origin', '*').json(oauth.protectedMetadata()));
  router.post(`${BASE}/oauth/register`, wrapped(async (req, res) => res.status(201).json(oauth.register(req.body))));
  router.get(`${BASE}/oauth/authorize`, wrapped(async (req, res) => {
    const request = oauth.begin(req.query), nonce = randomBytes(24).toString('base64url');
    res.set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`);
    res.cookie(cookieName, request.cookie, {httpOnly: true, secure: config.secure, sameSite: 'lax', path: `${BASE}/oauth`, maxAge: 600_000});
    res.type('html').send(consentPage({...request, nonce, clientName: 'Claude'}));
  }));
  router.post(`${BASE}/oauth/context`, sameOrigin, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).some(k => !['requestId', 'csrf'].includes(k))) return res.status(400).json({error: 'invalid_request'});
    res.json(await oauth.context(pendingInput(req), bearer(req)));
  }));
  router.post(`${BASE}/oauth/consent`, sameOrigin, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).some(k => !['requestId', 'csrf', 'decision', 'terms'].includes(k))) return res.status(400).json({error: 'invalid_request'});
    // Όροι χρήσης (30/12/2026): χωρίς ρητή αποδοχή της τρέχουσας έκδοσης δεν γίνεται σύνδεση. Super Admin εξαιρείται.
    if (req.body?.decision === 'allow') {
      const who = await authority.fromAuthorization(bearer(req));
      if (who.kind !== 'SUPER_ADMIN') {
        if (req.body?.terms !== TERMS_VERSION) return res.status(400).json({error: 'Διάβασε και αποδέξου πρώτα τους όρους χρήσης.'});
        const result = await oauth.consent(pendingInput(req), bearer(req), 'allow');
        if (usage) await usage.record({grant: who, event: 'TERMS', outcome: 'OK', code: TERMS_VERSION});
        return res.json(result);
      }
    }
    res.json(await oauth.consent(pendingInput(req), bearer(req), req.body?.decision));
  }));
  router.post(`${BASE}/oauth/token`, wrapped(async (req, res) => res.json(await oauth.token(req.body))));
  router.post(`${BASE}/oauth/revoke`, wrapped(async (req, res) => {oauth.revoke(req.body); res.status(200).end();}));
  router.post(`${BASE}/oauth/disconnect`, sameOrigin, wrapped(async (req, res) => {
    if (Object.keys(req.body || {}).length) return res.status(400).json({error: 'invalid_request'});
    res.json(await oauth.disconnect(bearer(req)));
  }));
  router.post(mcpPaths, wrapped(async (req, res) => {
    const authorization = bearer(req);
    const grant = await oauth.verifyAccessToken(authorization.startsWith('Bearer ') ? authorization.slice(7) : '');
    const server = new Server({name: 'myworkstation', title: 'MyWorkStation', version: '0.1.0'}, {capabilities: {tools: {}},
      instructions: 'MyWorkStation: πρώτα mws_who_am_i για χρήστη και καταστήματα. Ημερομηνίες YYYY-MM-DD σε ώρα Ελλάδας. Μην εκτιμάς ποσά που δεν επέστρεψε εργαλείο. Καταχωρήσεις: πρώτα mws_prepare_*, δείξε την προεπισκόπηση, και mws_confirm μόνο μετά από ρητό ναι του χρήστη. Για τιμολόγιο από φωτογραφία διάβασε όλες τις τυπωμένες γραμμές, βρες προμηθευτή (ΑΦΜ) και είδη, και σημείωσε ό,τι είναι αβέβαιο.' + (grant.kind === 'SUPER_ADMIN' ? '' : ' ' + MWS_USAGE_POLICY)});
    server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: listClaudeTools()}));
    server.setRequestHandler(CallToolRequestSchema, async request => {
      try {
        const {_content: extra, ...result} = await callClaudeTool(grant, request.params.name, request.params.arguments, tools);
        return {content: [{type: 'text', text: JSON.stringify(result)}, ...(Array.isArray(extra) ? extra : [])], structuredContent: result, ...(result.ok === false ? {isError: true} : {})};
      } catch (error) {return toolError(error);}
    });
    const transport = new StreamableHTTPServerTransport({sessionIdGenerator: undefined, enableJsonResponse: true});
    res.once('close', () => {void transport.close().catch(() => {}); void server.close().catch(() => {});});
    try {await server.connect(transport); await transport.handleRequest(req, res, req.body);}
    catch (error) {await transport.close(); await server.close(); throw error;}
  }));
  // Unauthenticated probes of any method get the OAuth challenge, so clients
  // that probe with GET/HEAD discover the authorization server too.
  router.all(mcpPaths, wrapped(async (req, res) => {
    const authorization = bearer(req);
    await oauth.verifyAccessToken(authorization.startsWith('Bearer ') ? authorization.slice(7) : '');
    res.status(405).set('Allow', 'POST').json({error: 'method_not_allowed'});
  }));
  router.use((_req, res) => res.status(405).json({error: 'method_not_allowed'}));
  router.use((error, _req, res, _next) => {
    if (res.headersSent) return res.end();
    if (error.status === 401) res.set('WWW-Authenticate', challenge);
    const known = typeof error.code === 'string' && /^[a-zA-Z_]{1,60}$/.test(error.code);
    const status = error.type === 'entity.too.large' ? 413 : error.type === 'entity.parse.failed' ? 400 : error.status || 503;
    res.status(status).json({error: known ? error.code : status >= 500 ? 'temporarily_unavailable' : 'invalid_request'});
  });
  return router;
}
