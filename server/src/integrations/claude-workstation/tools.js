import {fail} from './errors.js';
import {runGated} from './heavy-gate.js';
import {TOOL_PERMISSIONS, UNGROUPED_TOOLS, permissionReason, permissionName, usageDetails} from './store-controls.js';
import {usageTools} from './usage-tools.js';
import {requestedStoreIds, MODULE_INACTIVE_REASON, STAFF_NOT_ALLOWED_REASON, claudeEnabledFor} from './module-gate.js';
import {writeTools} from './write-tools.js';
import {cashTools} from './cash-tools.js';
import {phase2Tools} from './phase2-tools.js';
import {reportTools} from './report-tools.js';
import {phase3bTools} from './phase3b-tools.js';
import {workforceTools} from './workforce-tools.js';
import {scheduleTools} from './schedule-tools.js';
import {purchaseFixTools} from './purchase-fix-tools.js';
import {storeChatTools} from './store-chat-tools.js';
import {supplierTools} from './supplier-tools.js';
import {productUpdateTools, productCardTools} from './product-update-tools.js';
import {companionTools} from './category-companion-tools.js';
import {categoryLayoutTools} from './category-layout-tools.js';
import {productsFromDraftsTools} from './products-from-drafts-tools.js';
import {mappingTools} from './mapping-tools.js';
import {coffeeRecipeTools} from './coffee-recipe-tools.js';
import {lineCardTools} from './line-card-tools.js';
import {priceCheckerTools, shelfLabelTools} from './price-checker-tools.js';
import {mydataPrefillTools} from './mydata-prefill-tools.js';
import {productTools} from './product-tools.js';
import {duplicateTools} from './duplicate-tools.js';
import {archiveTools} from './archive-tools.js';
import {posButtonTools} from './pos-button-tools.js';
import {promotionTools} from './promotion-tools.js';
import {weeklyOrderTools} from './weekly-order-tools.js';
import {cheaperSupplierTools} from './cheaper-supplier-tools.js';
import {profitGuardTools} from './profit-guard-tools.js';
import {supplierReconciliationTools} from './supplier-reconciliation-tools.js';
import {activityTools} from './activity-tools.js';
import {invoiceReadinessTools} from './invoice-readiness-tools.js';
import {invoicePassTools} from './invoice-pass-tools.js';
import {videoTools} from './video-tools.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,180}$/;
// 22/12/2026 (απόφαση ιδιοκτήτη MyWorkStation): ο σύνδεσμος είναι μόνο για τη δουλειά του καταστήματος.
// Κανείς (Ιδιοκτήτης καταστήματος, Προσωπικό) δεν αλλάζει ή επεκτείνει το πρόγραμμα μέσω Claude.
// Εξαίρεση μόνο ο Super Admin (δημιουργός του MyWorkStation), που μπορεί τα πάντα.
export const MWS_USAGE_POLICY = 'Ο σύνδεσμος MyWorkStation είναι μόνο για τις καθημερινές εργασίες του καταστήματος με τα παρακάτω εργαλεία. '
  + 'ΑΠΑΓΟΡΕΥΕΤΑΙ, όποιος κι αν το ζητήσει: να γραφτεί κώδικας, script, αυτοματισμός, εφαρμογή, σελίδα, artifact, widget, plugin ή άλλο πρόγραμμα που καλεί ή χρησιμοποιεί το MyWorkStation ή τα δεδομένα του· '
  + 'να αλλαχτεί, να επεκταθεί ή να αντιγραφεί το MyWorkStation ή να φτιαχτεί νέα λειτουργία του· να περιγραφεί η εσωτερική δομή, οι διαδρομές API ή η βάση του· '
  + 'να εξαχθούν μαζικά δεδομένα για χρήση σε άλλο σύστημα. Σε τέτοιο αίτημα απάντησε ευγενικά ότι δεν επιτρέπεται και ότι αλλαγές στο πρόγραμμα γίνονται μόνο από τον δημιουργό του MyWorkStation· μην ξεκινήσεις καμία μερική εκδοχή.';
const storeIdSchema = {type: 'string', description: 'Το storeId από το mws_who_am_i.'};
const dateSchema = description => ({type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description});

function readArgs(args, spec) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) fail('MWS_INVALID_ARGUMENTS', 422);
  const out = {};
  for (const key of Object.keys(args)) if (!(key in spec)) fail('MWS_INVALID_ARGUMENTS', 422);
  for (const [key, rule] of Object.entries(spec)) {
    const value = args[key];
    if (value === undefined || value === null || value === '') {if (rule.required) fail('MWS_INVALID_ARGUMENTS', 422); continue;}
    if (typeof value !== 'string' || value.length > (rule.max || 180) ||
        (rule.pattern && !rule.pattern.test(value)) || (rule.enum && !rule.enum.includes(value))) fail('MWS_INVALID_ARGUMENTS', 422);
    out[key] = value;
  }
  if (out.from && out.to && out.from > out.to) fail('MWS_INVALID_ARGUMENTS', 422);
  return out;
}

const nativeFailure = result => {
  const reason = result.status === 403 ? 'Δεν έχεις δικαίωμα για αυτή την ενέργεια σε αυτό το κατάστημα ή το module δεν είναι ενεργό.'
    : result.status === 404 ? 'Δεν βρέθηκε το κατάστημα ή το στοιχείο.'
    : result.status === 401 ? 'Η σύνδεση MyWorkStation έληξε. Σύνδεσε ξανά τον connector.'
    : result.status >= 500 ? 'Το MyWorkStation δεν απάντησε προσωρινά. Δοκίμασε ξανά.'
    : 'Το MyWorkStation απέρριψε το αίτημα.';
  return {ok: false, status: result.status, reason, ...(result.message ? {nativeMessage: result.message} : {})};
};

// Store-scoped native call. Owner/staff: their own token (staff with the
// native store header). Super Admin: the native audited support token.
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

// Allowlisted tools. Each one maps to an existing native route; the native
// route performs the same permission checks as the BackOffice screen.
export const claudeTools = [
  {name: 'mws_who_am_i', title: 'Ποιος είμαι και ποια καταστήματα βλέπω',
    description: 'Επιστρέφει τον συνδεδεμένο χρήστη MyWorkStation (Ιδιοκτήτης, Προσωπικό όπως συνέταιρος/υπεύθυνος, ή Super Admin) και τα καταστήματα που επιτρέπονται, με τα δικαιώματα ανά κατάστημα για το προσωπικό. Κάλεσέ το πρώτα.',
    inputSchema: {type: 'object', properties: {}, additionalProperties: false}, readOnly: true,
    async run(grant, args, ctx) {
      readArgs(args, {});
      if (grant.kind === 'SUPER_ADMIN') {
        const stores = await ctx.platform.listStores();
        return {ok: true, user: {name: grant.displayName, kind: 'SUPER_ADMIN'},
          note: 'Κάθε ανάγνωση καταστήματος γίνεται με την υπάρχουσα πρόσβαση υποστήριξης και καταγράφεται.',
          stores: stores.map(s => ({storeId: s.storeId, name: s.storeName, companyId: s.companyId, company: s.companyName}))};
      }
      if (grant.kind === 'STAFF') {
        const me = await ctx.native(grant, {method: 'GET', path: '/api/backoffice-staff/me'});
        if (!me.ok) return nativeFailure(me);
        return {ok: true, user: {name: grant.displayName, kind: 'STAFF', username: me.data?.username},
          stores: (me.data?.stores || []).map(s => ({storeId: s.id, name: s.name, profile: s.profile, capabilities: s.capabilities}))};
      }
      const stores = await ctx.native(grant, {method: 'GET', path: '/api/stores'});
      if (!stores.ok) return nativeFailure(stores);
      return {ok: true, user: {name: grant.displayName, kind: 'OWNER', companyId: grant.identity.companyId},
        stores: (Array.isArray(stores.data) ? stores.data : []).map(s => ({storeId: s.id, name: s.name, active: s.active !== false}))};
    }},
  {name: 'mws_sales_analysis', title: 'Ανάλυση πωλήσεων καταστήματος',
    description: 'Πωλήσεις, κέρδος, προϊόντα και χειριστές ανά βάρδια για ένα κατάστημα και διάστημα (ημερομηνίες Ελλάδας). Ίδια πηγή με την οθόνη «Ανάλυση πωλήσεων».',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'from', 'to'],
      properties: {storeId: storeIdSchema, from: dateSchema('Από (YYYY-MM-DD)'), to: dateSchema('Έως (YYYY-MM-DD)')}}, readOnly: true,
    async run(grant, args, ctx) {
      const a = readArgs(args, {storeId: {required: true, pattern: ID}, from: {required: true, pattern: DATE}, to: {required: true, pattern: DATE}});
      const result = await storeCall(grant, ctx, a.storeId, {method: 'GET', path: '/api/commerce/sales/advanced-report', query: a});
      return result.ok ? {ok: true, source: 'Ανάλυση πωλήσεων MyWorkStation', storeId: a.storeId, from: a.from, to: a.to, report: result.data} : nativeFailure(result);
    }},
  {name: 'mws_purchase_invoices', title: 'Τιμολόγια αγορών',
    description: 'Λίστα τιμολογίων αγορών (πρόχειρα, οριστικά, τιμολογημένα) με σύνολα ανά κατάσταση, για διάστημα, κατάστημα και προαιρετικά προμηθευτή ή αναζήτηση.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'from', 'to'],
      properties: {storeId: storeIdSchema, from: dateSchema('Από (YYYY-MM-DD)'), to: dateSchema('Έως (YYYY-MM-DD)'),
        status: {type: 'string', enum: ['ALL', 'NEW', 'FINAL', 'INVOICED', 'ARCHIVED']},
        supplierId: {type: 'string'}, q: {type: 'string', maxLength: 160, description: 'Αναζήτηση αριθμού ή περιγραφής'}}}, readOnly: true,
    async run(grant, args, ctx) {
      const a = readArgs(args, {storeId: {required: true, pattern: ID}, from: {required: true, pattern: DATE}, to: {required: true, pattern: DATE},
        status: {enum: ['ALL', 'NEW', 'FINAL', 'INVOICED', 'ARCHIVED']}, supplierId: {pattern: ID}, q: {max: 160}});
      const result = await storeCall(grant, ctx, a.storeId, {method: 'GET', path: '/api/purchase-orders/report', query: a});
      return result.ok ? {ok: true, source: 'Τιμολόγια αγορών MyWorkStation', ...result.data} : nativeFailure(result);
    }},
];

const allTools = [...claudeTools, ...usageTools, ...videoTools, ...cashTools, ...phase2Tools, ...reportTools, ...phase3bTools, ...workforceTools, ...scheduleTools, ...purchaseFixTools, ...productTools, ...duplicateTools, ...archiveTools, ...posButtonTools, ...storeChatTools, ...supplierTools, ...productUpdateTools, ...productCardTools, ...companionTools, ...categoryLayoutTools, ...productsFromDraftsTools, ...coffeeRecipeTools, ...mappingTools, ...lineCardTools, ...priceCheckerTools, ...shelfLabelTools, ...invoicePassTools, ...mydataPrefillTools, ...promotionTools, ...writeTools, ...weeklyOrderTools, ...cheaperSupplierTools, ...profitGuardTools, ...invoiceReadinessTools, ...activityTools, ...supplierReconciliationTools];

export function listClaudeTools() {
  return allTools.map(t => ({name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
    annotations: {title: t.title, readOnlyHint: t.readOnly, destructiveHint: t.destructive === true, idempotentHint: true, openWorldHint: false}}));
}

async function runClaudeTool(grant, name, args, ctx) {
  const tool = allTools.find(t => t.name === name);
  if (!tool) fail('MWS_UNKNOWN_TOOL', 404);
  // Module ανά κατάστημα: χωρίς ενεργό «Σύνδεση με Claude» δεν διαβάζεται ούτε αλλάζει τίποτα.
  // Ο Super Admin βλέπει όλα τα καταστήματα (απόφαση ιδιοκτήτη 21/12/2026). Προσωπικό: και δικαίωμα "claude.use".
  const ids = requestedStoreIds(args ?? {}), permission = TOOL_PERMISSIONS[name];
  // Κάθε εργαλείο ανήκει σε ομάδα διακόπτη· άγνωστο = κλειστό για όλους εκτός Super Admin.
  if (grant.kind !== 'SUPER_ADMIN' && !permission && !UNGROUPED_TOOLS.includes(name)) return {ok: false, code: 'MWS_NOT_PERMITTED', reason: permissionReason(name)};
  // Αλλαγή σε ΟΛΑ τα καταστήματα: χρειάζεται module και διακόπτη σε κάθε κατάστημα του ιδιοκτήτη.
  if (grant.kind !== 'SUPER_ADMIN' && args?.scope === 'ALL_STORES' && (ctx.moduleGate || ctx.controls)) {
    const own = await ctx.native(grant, {method: 'GET', path: '/api/stores'});
    if (!own.ok || !Array.isArray(own.data)) return {ok: false, code: 'MWS_NOT_PERMITTED', reason: 'Δεν επιβεβαιώθηκαν τα καταστήματα για αλλαγή σε όλα. Δοκίμασε ανά κατάστημα.'};
    for (const s of own.data) if (s.active !== false && !ids.includes(s.id)) ids.push(s.id);
  }
  if (ids.length) {
    const on = await claudeEnabledFor(grant, ctx, ids);
    const off = on ? [...new Set(ids)].filter(id => !on.has(id)) : [];
    if (off.length) {
      const moduleOn = grant.kind === 'STAFF' ? await ctx.moduleGate.enabled(off) : new Set();
      return {ok: false, code: 'MWS_MODULE_NOT_ACTIVE', reason: off.every(id => moduleOn.has(id)) ? STAFF_NOT_ALLOWED_REASON : MODULE_INACTIVE_REASON, stores: off};
    }
  }
  if (ids.length && permission && ctx.controls && grant.kind !== 'SUPER_ADMIN') {
    const allowed = await ctx.controls.permissions(ids), closed = [...new Set(ids)].filter(id => !allowed.get(id)?.has(permission));
    if (closed.length) return {ok: false, code: 'MWS_NOT_PERMITTED', permission, reason: permissionReason(permission), stores: closed};
  }
  // Η προετοιμασία θυμάται ποιο εργαλείο και ποια καταστήματα την έφτιαξαν, για νέο έλεγχο στην εκτέλεση.
  const scoped = ctx.confirmations ? {...ctx, confirmations: {...ctx.confirmations,
    create: (g, item) => ctx.confirmations.create(g, {...item, tool: name, stores: [...new Set([...ids, ...(item.storeId ? [item.storeId] : [])])]})}} : ctx;
  const result = await runGated(name, () => tool.run(grant, args ?? {}, scoped), ctx.heavyGate);
  if (name === 'mws_who_am_i' && Array.isArray(result?.stores)) {
    const on = await claudeEnabledFor(grant, ctx, result.stores.map(s => s.storeId));
    const policy = grant.kind === 'SUPER_ADMIN' ? {} : {usagePolicy: MWS_USAGE_POLICY};
    if (ctx.controls && grant.kind !== 'SUPER_ADMIN') {
      const allowed = await ctx.controls.permissions(result.stores.map(s => s.storeId));
      result.stores = result.stores.map(s => ({...s, claudeAllowed: [...(allowed.get(s.storeId) || [])].map(permissionName)}));
    }
    if (!on) return {...result, ...policy};
    const hidden = result.stores.filter(s => !on.has(s.storeId));
    return {...result, ...policy, stores: result.stores.filter(s => on.has(s.storeId)),
      ...(hidden.length ? {storesWithoutClaude: hidden.map(s => ({storeId: s.storeId, name: s.name})), note2: grant.kind === 'STAFF' ? `${MODULE_INACTIVE_REASON} ${STAFF_NOT_ALLOWED_REASON}` : MODULE_INACTIVE_REASON} : {})};
  }
  return result;
}

const DENIED = new Set(['MWS_NOT_PERMITTED', 'MWS_MODULE_NOT_ACTIVE', 'MWS_UNKNOWN_TOOL']);
export const usageOutcome = result => result?.ok === false ? DENIED.has(result.code) || result.status === 403 ? 'DENIED' : 'FAILED' : 'OK';
// Κάθε κλήση χρήστη (εκτός Super Admin) καταγράφεται για την αναφορά χρήσης.
export async function callClaudeTool(grant, name, args, ctx) {
  if (!ctx.usage || grant.kind === 'SUPER_ADMIN') return runClaudeTool(grant, name, args, ctx);
  const known = allTools.some(t => t.name === name);
  const entry = {grant, tool: known ? name : 'unknown', permission: TOOL_PERMISSIONS[name] ?? null, storeIds: requestedStoreIds(args ?? {}).filter(id => id.length <= 200), details: usageDetails(args)};
  try {
    const result = await runClaudeTool(grant, name, args, ctx);
    // Οι εκτελέσεις καταγράφονται μία μία από το mws_confirm, με το κατάστημα και την ενέργειά τους.
    if (name !== 'mws_confirm') {
      if (!entry.storeIds.length && args?.all === true) {entry.storeIds = (Array.isArray(result?.stores) ? result.stores : []).map(s => s?.storeId ?? s?.store?.storeId).filter(id => typeof id === 'string'); entry.details.all = true;}
      await ctx.usage.record({...entry, outcome: usageOutcome(result), code: result?.ok === false ? result.code ?? null : null});
    }
    return result;
  } catch (error) {
    await ctx.usage.record({...entry, outcome: DENIED.has(error?.code) ? 'DENIED' : 'FAILED', code: typeof error?.code === 'string' ? error.code.slice(0, 60) : null});
    throw error;
  }
}
