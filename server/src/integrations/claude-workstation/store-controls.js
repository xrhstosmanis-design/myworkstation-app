import {randomUUID} from 'node:crypto';

// Αίτημα ιδιοκτήτη 30/12/2026: διακόπτες ανά κατάστημα (μόνο Super Admin), όροι χρήσης και αναφορά χρήσης.
// Ό,τι είναι κλειστό το αρνείται το MyWorkStation, ανεξάρτητα από το τι θα ζητηθεί από το Claude.
export const CLAUDE_PERMISSIONS = Object.freeze([
  {key: 'REPORTS', name: 'Αναφορές και έλεγχοι', description: 'Διαβάζει πωλήσεις, ταμεία, αγορές, αποθήκη και προσωπικό. Δεν αλλάζει τίποτα.'},
  {key: 'INVOICES', name: 'Τιμολόγια και προμηθευτές', description: 'Περνάει, διορθώνει, οριστικοποιεί και αρχειοθετεί τιμολόγια· νέοι προμηθευτές και αντιστοιχίσεις.'},
  {key: 'PRODUCTS', name: 'Τιμές και είδη', description: 'Νέα είδη, τιμές, συγχωνεύσεις, προσφορές, ετικέτες, πλήκτρα POS και συνταγές.'},
  {key: 'PAYMENTS', name: 'Πληρωμές και ταμείο', description: 'Καταγράφει πληρωμές προμηθευτών, διορθώνει τρόπο πληρωμής και κλείνει ελέγχους βάρδιας.'},
  {key: 'MESSAGES', name: 'Μηνύματα και email', description: 'Διαβάζει και γράφει στο Chat του καταστήματος, στέλνει αναφορές και email σε προμηθευτές.'},
  {key: 'SCHEDULE', name: 'Πρόγραμμα προσωπικού', description: 'Φτιάχνει, αλλάζει και δημοσιεύει το εβδομαδιαίο πρόγραμμα βαρδιών και ορίζει τύπους βαρδιών.'},
].map(Object.freeze));
export const PERMISSION_KEYS = Object.freeze(CLAUDE_PERMISSIONS.map(p => p.key));
// Κατάστημα χωρίς ρύθμιση: μόνο ανάγνωση.
export const DEFAULT_PERMISSIONS = Object.freeze(['REPORTS']);

const group = (permission, names) => names.split(/\s+/).filter(Boolean).map(name => [`mws_${name}`, permission]);
// Κάθε εργαλείο ανήκει σε μία ομάδα. Εργαλείο που λείπει από εδώ απορρίπτεται (fail closed)· το ελέγχει test.
export const TOOL_PERMISSIONS = Object.freeze(Object.fromEntries([
  ...group('REPORTS', `sales_analysis purchase_invoices video_events video_clip cash_shifts cash_paper_sheets cash_reconciliation
    operator_anomalies store_health sales_report inventory_report expenses supplier_reports mydata_status workforce purchase_invoice_detail
    invoice_originals product_card_options invoice_duplicate_check coffee_recipes recipe_costs supplier_mapping_suggestions
    price_checker_overview price_checker_quote shelf_labels_pending invoicepass_overview invoicepass_read invoicepass_photos invoicepass_compare
    invoicepass_orders mydata_coverage promotions find_supplier find_products supplier_mappings supplier_open_invoices weekly_order_proposal
    cheaper_suppliers profit_guard invoice_readiness store_activity store_pending supplier_reconciliation supplier_email_candidates
    supplier_statement_results schedule`),
  ...group('INVOICES', `prepare_invoice_purchase_orders prepare_purchase_invoice_correction prepare_finalize_purchase_drafts prepare_invoice_assistant
    prepare_confirm_not_duplicate prepare_archive_purchase_invoices prepare_drafts_as_expense prepare_supplier_expense_rule prepare_value_credit_notes
    prepare_new_supplier prepare_merge_suppliers prepare_apply_saved_mappings prepare_set_supplier_mappings prepare_move_purchase_lines
    prepare_mydata_prefill prepare_mydata_sync prepare_mydata_xml_drafts prepare_purchase_invoice_draft prepare_invoicepass`),
  ...group('PRODUCTS', `prepare_new_product prepare_merge_products prepare_new_products prepare_pos_category_buttons prepare_pos_category_follow
    prepare_pos_category_move prepare_product_update prepare_product_card prepare_category_companion prepare_category_layout
    prepare_hide_empty_categories prepare_delete_hidden_categories prepare_products_from_drafts prepare_coffee_recipes prepare_price_checker
    prepare_shelf_labels prepare_promotions`),
  ...group('PAYMENTS', 'prepare_supplier_payment prepare_payment_method_correction prepare_closed_shift_credit prepare_cash_review'),
  ...group('MESSAGES', 'store_chat prepare_chat_message prepare_report_email prepare_supplier_emails prepare_supplier_statement_requests'),
  ...group('SCHEDULE', 'prepare_schedule prepare_shift_types'),
]));
// Χωρίς κατάστημα στο αίτημα: ποιος είμαι, εκτέλεση έτοιμης ενέργειας (ελέγχεται από το εργαλείο που την ετοίμασε), αναφορά χρήσης.
export const UNGROUPED_TOOLS = Object.freeze(['mws_who_am_i', 'mws_confirm', 'mws_claude_usage']);

export const permissionName = key => CLAUDE_PERMISSIONS.find(p => p.key === key)?.name || key;
export const permissionReason = key => `Η ενέργεια «${permissionName(key)}» δεν είναι ανοιχτή για το Claude σε αυτό το κατάστημα. Την ανοίγει μόνο ο διαχειριστής του MyWorkStation.`;

export const TERMS_VERSION = '2026-12-30';
export const TERMS = Object.freeze([
  'Χρησιμοποιώ το Claude μόνο για τις καθημερινές εργασίες των δικών μου καταστημάτων.',
  'Δεν φτιάχνω με αυτό πρόγραμμα, εφαρμογή ή αυτοματισμό που αντιγράφει, αλλάζει ή παρακάμπτει το MyWorkStation, ούτε βγάζω μαζικά στοιχεία για άλλο σύστημα.',
  'Ελέγχω κάθε προεπισκόπηση πριν πω «ναι». Για τις αλλαγές που εγκρίνω έχω εγώ την ευθύνη.',
  'Δεν μοιράζομαι τον λογαριασμό μου. Κάθε χρήστης συνδέεται με τον δικό του.',
  'Γνωρίζω ότι κάθε κίνηση του Claude στο MyWorkStation καταγράφεται (χρήστης, ώρα, κατάστημα, ενέργεια, αποτέλεσμα) και τη βλέπει ο διαχειριστής του MyWorkStation. Η συνομιλία μου με το Claude δεν καταγράφεται.',
  'Σε χρήση εκτός όρων, η πρόσβαση του Claude μπορεί να περιοριστεί ή να διακοπεί.',
]);

let ready;
export function ensureClaudeControlsSchema(db) {
  return ready || (ready = (async () => {
    const [table] = await db.$queryRaw`SELECT to_regclass('"ClaudeStorePermission"')::text AS "name"`;
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ClaudeStorePermission" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,
      "permissions" JSONB NOT NULL,"updatedBy" TEXT,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "ClaudeUsageLog" ("id" TEXT PRIMARY KEY,"at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      "event" TEXT NOT NULL,"companyId" TEXT,"storeId" TEXT,"userId" TEXT NOT NULL,"userName" TEXT,"userKind" TEXT NOT NULL,
      "tool" TEXT,"permission" TEXT,"outcome" TEXT NOT NULL,"code" TEXT,"details" JSONB)`);
    await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ClaudeUsageLog_at_idx" ON "ClaudeUsageLog" ("at")`);
    await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "ClaudeUsageLog_store_at_idx" ON "ClaudeUsageLog" ("storeId","at")`);
    // Μία φορά, στην πρώτη δημιουργία: όσα καταστήματα δουλεύουν ήδη με Claude δεν χάνουν τίποτα.
    if (!table?.name) await db.$executeRaw`INSERT INTO "ClaudeStorePermission" ("storeId","companyId","permissions","updatedBy")
      SELECT m."storeId",m."companyId",${JSON.stringify(PERMISSION_KEYS)}::jsonb,'initial' FROM "StorePaidModule" m
      WHERE m."moduleKey"='CLAUDE_CONNECTOR' AND m."active"=TRUE ON CONFLICT ("storeId") DO NOTHING`;
  })().catch(error => {ready = null; throw error;}));
}

const clean = list => PERMISSION_KEYS.filter(k => Array.isArray(list) && list.includes(k));

export function createStoreControls({db, ttlMs = 15_000}) {
  const cache = new Map();
  async function permissions(storeIds) {
    const ids = [...new Set(storeIds.filter(id => typeof id === 'string' && id))], out = new Map(), missing = [], t = Date.now();
    for (const id of ids) {const hit = cache.get(id); if (hit && hit.until > t) out.set(id, hit.set); else missing.push(id);}
    if (missing.length) {
      const rows = await db.$queryRaw`SELECT "storeId","permissions" FROM "ClaudeStorePermission" WHERE "storeId"=ANY(${missing}::text[])`;
      const found = new Map(rows.map(r => [r.storeId, clean(r.permissions)]));
      if (cache.size > 5000) cache.clear();
      for (const id of missing) {const set = new Set(found.get(id) ?? DEFAULT_PERMISSIONS); cache.set(id, {set, until: t + ttlMs}); out.set(id, set);}
    }
    return out;
  }
  return {permissions};
}

export async function readStorePermissions(db, storeId) {
  await ensureClaudeControlsSchema(db);
  const [row] = await db.$queryRaw`SELECT "permissions","updatedAt" FROM "ClaudeStorePermission" WHERE "storeId"=${storeId}`;
  return {permissions: row ? clean(row.permissions) : [...DEFAULT_PERMISSIONS], configured: Boolean(row), updatedAt: row?.updatedAt || null};
}
export async function writeStorePermissions(db, {storeId, companyId, permissions, actorId}) {
  await ensureClaudeControlsSchema(db);
  await db.$executeRaw`INSERT INTO "ClaudeStorePermission" ("storeId","companyId","permissions","updatedBy","updatedAt")
    VALUES (${storeId},${companyId},${JSON.stringify(clean(permissions))}::jsonb,${actorId},NOW())
    ON CONFLICT ("storeId") DO UPDATE SET "permissions"=EXCLUDED."permissions","updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW()`;
}

// Καταγραφή χρήσης. Κρατά τι ζητήθηκε από το MyWorkStation, όχι τη συνομιλία και όχι ποσά, ονόματα ή κείμενα.
const LOGGED_ARGS = ['from', 'to', 'scope', 'status', 'action', 'report'];
const LIST_ARGS = ['orderIds', 'productIds', 'items', 'lines', 'inboxIds', 'storeIds', 'products', 'barcodes'];
export function usageDetails(args) {
  const out = {};
  for (const k of LOGGED_ARGS) if (typeof args?.[k] === 'string') out[k] = args[k].slice(0, 40);
  for (const k of LIST_ARGS) if (Array.isArray(args?.[k])) out[k] = args[k].length;
  return out;
}
export function createUsageLog({db, alert = null, onError = error => console.error('claude usage log', error?.code || error?.message)}) {
  return {
    async record({grant, event = 'TOOL', tool = null, permission = null, storeIds = [], outcome, code = null, details = {}}) {
      try {
        const ids = [...new Set(storeIds)].slice(0, 20), {userId, companyId} = grant.identity;
        for (const storeId of ids.length ? ids : [null]) await db.$executeRaw`INSERT INTO "ClaudeUsageLog"
          ("id","event","companyId","storeId","userId","userName","userKind","tool","permission","outcome","code","details")
          VALUES (${randomUUID()},${event},${companyId ?? null},${storeId},${userId},${String(grant.displayName || '').slice(0, 120)},${grant.kind},
            ${tool},${permission},${outcome},${code},${JSON.stringify(details)}::jsonb)`;
        // Η ειδοποίηση τρέχει στο παρασκήνιο: δεν καθυστερεί και δεν αλλάζει την απάντηση.
        if (alert) for (const storeId of ids) void alert.check({grant, storeId, outcome});
      } catch (error) {onError(error);}
    },
  };
}

const HEAVY_DAY = 300;
// Αναφορά χρήσης για τον Super Admin: ανά χρήστη, τι έκανε, τι του αρνήθηκε το πρόγραμμα και τι θέλει προσοχή.
export async function claudeUsageReport(db, {storeId = null, days = 30} = {}) {
  await ensureClaudeControlsSchema(db);
  const span = Math.min(Math.max(Number.parseInt(days, 10) || 30, 1), 92), since = new Date(Date.now() - span * 86_400_000);
  const users = await db.$queryRaw`SELECT l."userId",MAX(l."userName") AS "userName",MAX(l."userKind") AS "userKind",l."storeId",MAX(s."name") AS "storeName",
      COUNT(*) FILTER (WHERE l."tool" NOT LIKE 'mws_prepare_%' AND l."event"='TOOL')::int AS "reads",
      COUNT(*) FILTER (WHERE l."event"='ACTION' AND l."outcome"='OK')::int AS "actions",
      COUNT(*) FILTER (WHERE l."outcome"='FAILED')::int AS "failed",COUNT(*) FILTER (WHERE l."outcome"='DENIED')::int AS "denied",
      MIN(l."at") AS "firstAt",MAX(l."at") AS "lastAt",
      EXISTS (SELECT 1 FROM "ClaudeUsageLog" t WHERE t."userId"=l."userId" AND t."event"='TERMS' AND t."code"=${TERMS_VERSION}) AS "termsAccepted"
    FROM "ClaudeUsageLog" l LEFT JOIN "Store" s ON s."id"=l."storeId"
    WHERE l."at">=${since} AND l."event"<>'TERMS' AND l."storeId" IS NOT NULL AND (${storeId}::text IS NULL OR l."storeId"=${storeId})
    GROUP BY l."userId",l."storeId" ORDER BY MAX(l."at") DESC LIMIT 200`;
  const heavy = await db.$queryRaw`SELECT l."userId",l."storeId",(l."at" AT TIME ZONE 'Europe/Athens')::date::text AS "day",COUNT(*)::int AS "calls" FROM "ClaudeUsageLog" l
    WHERE l."at">=${since} AND l."storeId" IS NOT NULL AND (${storeId}::text IS NULL OR l."storeId"=${storeId})
    GROUP BY 1,2,3 HAVING COUNT(*)>=${HEAVY_DAY} ORDER BY 4 DESC LIMIT 50`;
  const events = await db.$queryRaw`SELECT l."at",l."userName",l."storeId",s."name" AS "storeName",l."event",l."tool",l."permission",l."outcome",l."code",l."details"
    FROM "ClaudeUsageLog" l LEFT JOIN "Store" s ON s."id"=l."storeId"
    WHERE l."at">=${since} AND l."event"<>'TERMS' AND (${storeId}::text IS NULL OR l."storeId"=${storeId})
      AND (l."event"='ACTION' OR l."outcome"<>'OK') ORDER BY l."at" DESC LIMIT 200`;
  const attention = [
    ...users.filter(u => u.denied > 0).map(u => ({kind: 'DENIED', userName: u.userName, storeId: u.storeId, storeName: u.storeName,
      text: `Ζήτησε ${u.denied} φορές κάτι που δεν επιτρέπεται.`})),
    ...heavy.map(h => {const u = users.find(x => x.userId === h.userId && x.storeId === h.storeId); return {kind: 'HEAVY', userName: u?.userName ?? null, storeId: h.storeId, storeName: u?.storeName ?? null,
      text: `${h.calls} ζητήσεις σε μία μέρα (${h.day.split('-').reverse().join('/')}). Δες αν βγάζει μαζικά στοιχεία.`};}),
    ...users.filter(u => !u.termsAccepted).map(u => ({kind: 'TERMS', userName: u.userName, storeId: u.storeId, storeName: u.storeName,
      text: 'Συνδέθηκε πριν μπουν οι όροι χρήσης και δεν τους έχει αποδεχτεί.'})),
  ];
  return {days: span, since, users, attention, events, note: 'Καταγράφεται ό,τι ζήτησε το Claude από το MyWorkStation. Η συνομιλία του χρήστη με το Claude δεν φαίνεται.'};
}
