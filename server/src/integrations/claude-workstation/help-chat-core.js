// 23/12/2026 — Chat βοήθειας με Claude (απόφαση ιδιοκτήτη MyWorkStation).
// Όλοι οι χρήστες ενός καταστήματος με ενεργό module «Σύνδεση με Claude» γράφουν ένα πρόβλημα
// («δεν μπορώ να περάσω αυτή την πληρωμή»). Ο Claude δουλεύει με το ΔΙΚΟ ΤΟΥΣ grant και τα ίδια
// allowlisted εργαλεία του συνδέσμου:
//   1. GUIDE: μόνο ανάγνωση + εγχειρίδιο → εξηγεί αιτία και βήματα. Δεν αλλάζει τίποτα.
//   2. ACT (μόνο αφού ο χρήστης πατήσει «Δεν λύθηκε»): μπορεί να ΕΤΟΙΜΑΣΕΙ ενέργεια (mws_prepare_*).
//      Εκτέλεση μόνο από τον χρήστη με το κουμπί «Επιβεβαίωση» (mws_confirm δεν δίνεται στο μοντέλο).
//   3. Κλιμάκωση στον Super Admin.
// Καμία αλλαγή σχήματος: το ιστορικό είναι StoreOperatorAudit (CLAUDE_HELP_*).
import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative} from 'node:path';
import {randomUUID} from 'node:crypto';
import {MWS_USAGE_POLICY} from './tools.js';

export const HELP_EVENT = 'CLAUDE_HELP_MESSAGE';
export const HELP_ESCALATED = 'CLAUDE_HELP_ESCALATED';
export const HELP_RESOLVED = 'CLAUDE_HELP_RESOLVED';
export const HELP_MODES = ['GUIDE', 'ACT'];
const MAX_TOOL_ROUNDS = 8, MAX_RESULT_CHARS = 24_000, MAX_HISTORY = 20;
const NEVER_TO_MODEL = new Set(['mws_confirm']);
export const THREAD_ID = /^hc_[A-Za-z0-9_-]{8,64}$/;

// ---------- Εγχειρίδιο (docs/manual) ως εργαλείο αναζήτησης ----------
export function loadManual(root) {
  const docs = [];
  const walk = dir => {
    let names = [];
    try {names = readdirSync(dir);} catch {return;}
    for (const name of names) {
      const path = join(dir, name);
      let st; try {st = statSync(path);} catch {continue;}
      if (st.isDirectory()) walk(path);
      else if (name.endsWith('.md') && st.size < 400_000) {
        try {docs.push({file: relative(root, path), text: readFileSync(path, 'utf8')});} catch {/* skip */}
      }
    }
  };
  walk(root);
  return docs;
}
const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function searchManual(docs, query, {limit = 5, size = 1200} = {}) {
  const terms = [...new Set(fold(query).split(/[^\p{L}\p{N}]+/u).filter(t => t.length >= 3))].slice(0, 12);
  if (!terms.length) return [];
  const hits = [];
  for (const doc of docs) {
    const folded = fold(doc.text);
    let score = 0, first = -1;
    for (const t of terms) {
      let i = folded.indexOf(t), n = 0;
      while (i !== -1 && n < 50) {n++; if (first === -1 || i < first) first = i; i = folded.indexOf(t, i + t.length);}
      if (n) score += 1 + Math.log(n);
    }
    if (score) hits.push({doc, score, first});
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit).map(h => {
    const start = Math.max(0, h.first - 200);
    return {file: h.doc.file, excerpt: h.doc.text.slice(start, start + size)};
  });
}
const manualTool = {name: 'mws_help_manual', description: 'Αναζήτηση στις οδηγίες χρήσης του MyWorkStation (BackOffice, POS, τιμολόγια, πληρωμές, ταμείο κ.λπ.). Χρησιμοποίησέ το για να πεις στον χρήστη ΠΟΥ να πατήσει.',
  input_schema: {type: 'object', additionalProperties: false, required: ['q'], properties: {q: {type: 'string', maxLength: 200}}}};

// ---------- Εργαλεία προς το μοντέλο ανά λειτουργία ----------
export function toolsForMode(list, mode) {
  return [manualTool, ...list.filter(t => !NEVER_TO_MODEL.has(t.name) && (mode === 'ACT' || t.annotations?.readOnlyHint === true))
    .map(t => ({name: t.name, description: String(t.description || t.title || '').slice(0, 1000), input_schema: t.inputSchema}))];
}

export function systemPrompt({mode, store, user, today}) {
  return [
    'Είσαι η «Βοήθεια MyWorkStation»: βοηθάς ανθρώπους ενός καταστήματος να λύσουν πρόβλημα στη δουλειά τους με το MyWorkStation (BackOffice/POS).',
    `Κατάστημα: «${store.name}» (storeId ${store.id}). Χρήστης: ${user.name} (${user.kind}). Σήμερα (Ελλάδα): ${today}.`,
    'Γράφε στα ελληνικά, απλά και σύντομα, με αριθμημένα βήματα όταν ο χρήστης πρέπει να πατήσει κάτι. Μην επινοείς κουμπιά: βρες τα με το mws_help_manual και πες αν δεν είσαι σίγουρος.',
    'Πρώτα διάγνωσε με τα εργαλεία ανάγνωσης (με τα δικαιώματα του χρήστη) ΓΙΑΤΙ δεν γίνεται κάτι· μην εκτιμάς ποσά που δεν επέστρεψε εργαλείο.',
    mode === 'GUIDE'
      ? 'Λειτουργία ΟΔΗΓΙΕΣ: δεν αλλάζεις τίποτα και δεν ετοιμάζεις ενέργειες. Εξήγησε αιτία και βήματα. Αν ο χρήστης δεν μπορεί να το κάνει μόνος του, πες του ότι μπορεί να πατήσει «Δεν λύθηκε» για να το ετοιμάσεις εσύ.'
      : 'Λειτουργία ΕΝΕΡΓΕΙΑ: ο χρήστης πάτησε «Δεν λύθηκε». Μπορείς να ΕΤΟΙΜΑΣΕΙΣ την ενέργεια με τα εργαλεία mws_prepare_* (ΜΙΑ τη φορά όπου γίνεται). Δεν εκτελείς ποτέ τίποτα· η εκτέλεση γίνεται μόνο όταν ο χρήστης πατήσει «Επιβεβαίωση» κάτω από την προεπισκόπηση. Περίγραψε καθαρά τι θα γίνει. Αν το εργαλείο αρνηθεί λόγω δικαιωμάτων, εξήγησέ το.',
    'Αν δεν βρίσκεις λύση ή φαίνεται σφάλμα του προγράμματος, πες στον χρήστη να πατήσει «Στείλε στον διαχειριστή».',
    MWS_USAGE_POLICY,
  ].join('\n');
}

const clip = (value, n = MAX_RESULT_CHARS) => {const s = typeof value === 'string' ? value : JSON.stringify(value); return s.length > n ? s.slice(0, n) + '…[περικόπηκε]' : s;};
function pendingFrom(name, result) {
  if (!/^mws_prepare_/.test(name) || !result || typeof result !== 'object') return [];
  if (typeof result.confirmationId !== 'string') return [];
  const {confirmationId, expiresInMinutes, ...preview} = result;
  return [{confirmationId, tool: name, action: typeof preview.action === 'string' ? preview.action : name, expiresInMinutes: expiresInMinutes ?? null, preview}];
}

// ---------- Ένας γύρος συνομιλίας με tool loop ----------
export async function runHelpTurn({anthropic, tools, callTool, manual, mode, store, user, today, history, message, model}) {
  const messages = [...history.slice(-MAX_HISTORY).map(m => ({role: m.role, content: m.text})), {role: 'user', content: message}];
  const pending = [], used = [];
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const res = await anthropic({model, max_tokens: 1500, system: systemPrompt({mode, store, user, today}),
      tools: round === MAX_TOOL_ROUNDS ? undefined : tools, messages});
    const blocks = Array.isArray(res?.content) ? res.content : [];
    const calls = blocks.filter(b => b.type === 'tool_use');
    if (!calls.length || res.stop_reason !== 'tool_use') {
      const text = blocks.filter(b => b.type === 'text').map(b => b.text).join('\n').trim();
      return {text: text || 'Δεν μπόρεσα να απαντήσω. Δοκίμασε ξανά ή πάτησε «Στείλε στον διαχειριστή».', pending, used};
    }
    messages.push({role: 'assistant', content: blocks});
    const results = [];
    for (const call of calls) {
      let out;
      if (!tools.some(t => t.name === call.name)) out = {ok: false, reason: 'Το εργαλείο δεν επιτρέπεται σε αυτή τη λειτουργία.'};
      else if (call.name === manualTool.name) out = {ok: true, results: searchManual(manual, call.input?.q)};
      else {
        try {
          // Το κατάστημα της συνομιλίας μόνο· ο Claude δεν αλλάζει κατάστημα.
          const args = {...(call.input || {})};
          if ('storeId' in args || call.name.startsWith('mws_prepare_')) args.storeId = store.id;
          if (Array.isArray(args.storeIds)) args.storeIds = [store.id];
          out = await callTool(call.name, args);
        } catch (error) {out = {ok: false, reason: 'Το εργαλείο απέτυχε.', code: error?.code || null};}
      }
      used.push(call.name);
      pending.push(...pendingFrom(call.name, out));
      results.push({type: 'tool_result', tool_use_id: call.id, content: clip(out)});
    }
    messages.push({role: 'user', content: results});
  }
  return {text: 'Η διερεύνηση πήρε πολλά βήματα. Πάτησε «Στείλε στον διαχειριστή».', pending, used};
}

export function createAnthropicClient({apiKey, fetchImpl = fetch, timeoutMs = 90_000}) {
  if (!apiKey) return null;
  return async body => {
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {method: 'POST', signal: AbortSignal.timeout(timeoutMs),
      headers: {'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json'},
      body: JSON.stringify(Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)))});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(Error('CLAUDE_HELP_PROVIDER'), {status: 503, providerStatus: res.status});
    console.info('CLAUDE_HELP_USAGE', JSON.stringify({model: data?.model, usage: data?.usage || null}));
    return data;
  };
}

// ---------- Αποθήκευση (StoreOperatorAudit) ----------
export function createHelpStore(db) {
  return {
    async add({companyId, storeId, actorId, eventType = HELP_EVENT, details}) {
      const id = randomUUID();
      await db.$executeRaw`INSERT INTO "StoreOperatorAudit" ("id","companyId","storeId","operatorId","actorId","eventType","details")
        VALUES (${id},${companyId},${storeId},${null},${actorId},${eventType},${JSON.stringify(details)}::jsonb)`;
      return id;
    },
    async thread(storeId, threadId) {
      return db.$queryRaw`SELECT "id","eventType","details","createdAt" FROM "StoreOperatorAudit"
        WHERE "storeId"=${storeId} AND "eventType" IN (${HELP_EVENT},${HELP_ESCALATED},${HELP_RESOLVED}) AND "details"->>'threadId'=${threadId}
        ORDER BY "createdAt","id" LIMIT 200`;
    },
    async threadsOf(storeId, actorId, all) {
      return db.$queryRaw`SELECT "details"->>'threadId' AS "threadId", MIN("createdAt") AS "startedAt", MAX("createdAt") AS "lastAt",
          (array_agg("details"->>'text' ORDER BY "createdAt") FILTER (WHERE "details"->>'role'='user'))[1] AS "title",
          BOOL_OR("eventType"=${HELP_ESCALATED}) AS "escalated", BOOL_OR("eventType"=${HELP_RESOLVED}) AS "resolved"
        FROM "StoreOperatorAudit" WHERE "storeId"=${storeId} AND "eventType" IN (${HELP_EVENT},${HELP_ESCALATED},${HELP_RESOLVED})
          AND (${all}::boolean OR "actorId"=${actorId})
        GROUP BY 1 ORDER BY MAX("createdAt") DESC LIMIT 30`;
    },
    async escalations(status) {
      return db.$queryRaw`SELECT e."id",e."storeId",s."name" AS "storeName",c."name" AS "companyName",e."details",e."createdAt",
          r."createdAt" AS "resolvedAt", r."details"->>'note' AS "resolution"
        FROM "StoreOperatorAudit" e JOIN "Store" s ON s."id"=e."storeId" JOIN "Company" c ON c."id"=e."companyId"
        LEFT JOIN LATERAL (SELECT x."createdAt",x."details" FROM "StoreOperatorAudit" x WHERE x."storeId"=e."storeId" AND x."eventType"=${HELP_RESOLVED}
          AND x."details"->>'escalationId'=e."id" ORDER BY x."createdAt" DESC LIMIT 1) r ON TRUE
        WHERE e."eventType"=${HELP_ESCALATED} AND (${status}='ALL' OR (${status}='OPEN' AND r."createdAt" IS NULL) OR (${status}='RESOLVED' AND r."createdAt" IS NOT NULL))
        ORDER BY e."createdAt" DESC LIMIT 200`;
    },
  };
}

export const newThreadId = () => 'hc_' + randomUUID().replace(/-/g, '').slice(0, 24);
