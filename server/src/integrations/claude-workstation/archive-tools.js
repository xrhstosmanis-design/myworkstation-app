import {ALL_NOTE, bulkOffset, pickDrafts} from './bulk-pick.js';
import {fail} from './errors.js';
import {summarizeOrder} from './purchase-fix-tools.js';

// Λίστα ιδιοκτήτη §1 (21/12/2026): μαζική αρχειοθέτηση πρόχειρων (έως 50) με αιτιολογία και επαναφορά.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const str = (v, {max = 180, min = 0, pattern, required = false} = {}) => {
  if (v === undefined || v === null || v === '') {if (required) fail('MWS_INVALID_ARGUMENTS', 422); return undefined;}
  if (typeof v !== 'string' || v.trim().length < min || v.length > max || (pattern && !pattern.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim();
};
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const failure = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Δεν έχεις δικαίωμα αρχειοθέτησης σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, async () => {while (i < items.length) {const k = i++; out[k] = await fn(items[k]);}}));
  return out;
}
export const EXPENSE_CATEGORIES = {ELECTRICITY: 'Ρεύμα (ΔΕΗ)', TELECOM: 'Τηλεφωνία/Internet', INSURANCE: 'Ασφάλιστρα', BANK: 'Τράπεζα/προμήθειες', RENT: 'Ενοίκιο', SERVICES: 'Υπηρεσίες', EQUIPMENT: 'Εξοπλισμός', OTHER: 'Άλλο'};
export const CREDIT_CATEGORIES = {TURNOVER_DISCOUNT: 'Έκπτωση τζίρου', RETURN_PROGRAM: 'Πρόγραμμα επιστροφών', PRICE_DIFFERENCE: 'Διαφορά τιμής', PROMOTION: 'Προωθητική ενέργεια', OTHER: 'Άλλο'};
// Ποσά επικεφαλίδας (για πρόχειρα myDATA χωρίς γραμμές).
async function headerOf(grant, ctx, storeId, orderId) {
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/printed-total`, query: {storeId}});
  return r.ok ? r.data : null;
}
export const ARCHIVE_REASONS = {OLD: 'Παλιό', DUPLICATE_POS: 'Διπλό POS', NOT_MERCHANDISE: 'Δεν είναι εμπόρευμα', CANCELLED: 'Ακυρωμένο'};
const REFUSAL = {FINAL_WITH_STOCK: 'Οριστικό με καταχωρημένο απόθεμα.', NOT_FOUND: 'Δεν βρέθηκε.', NOT_DRAFT: 'Δεν είναι πρόχειρο.', AWAITING_INVOICE: 'Σε αναμονή τιμολογίου.', REOPENED: 'Έχει επαναφερθεί.',
  POSTED: 'Έχει καταχωριστεί/κινήσει απόθεμα.', NOT_CREDIT_NOTE: 'Δεν είναι πιστωτικό.', NO_SUPPLIER: 'Χωρίς προμηθευτή.', NO_NUMBER: 'Χωρίς αριθμό.', NO_DOCUMENT: 'Χωρίς παραστατικό.', BAD_AMOUNTS: 'Ποσά που δεν συμφωνούν.', ALREADY_POSTED: 'Υπάρχει ήδη εγκεκριμένο πιστωτικό με τον ίδιο αριθμό.', DOCUMENT_NOT_DRAFT: 'Το παραστατικό δεν είναι πρόχειρο.', PAID: 'Έχει πληρωμή.', PAID_OWNER_ONLY: 'Έχει πληρωμή· το αρχειοθετεί μόνο ο Ιδιοκτήτης ή ο Super Admin.', PAID_NOT_BEFORE_STOCKTAKE: 'Έχει πληρωμή και δεν είναι πριν από οριστική απογραφή του καταστήματος.', NOT_ARCHIVED: 'Δεν είναι αρχειοθετημένο.'};

export const archiveTools = [
  {name: 'mws_prepare_archive_purchase_invoices', title: 'Προετοιμασία αρχειοθέτησης/επαναφοράς τιμολογίων αγοράς', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) αρχειοθέτηση έως 50 πρόχειρων τιμολογίων αγοράς ενός καταστήματος μαζί, με υποχρεωτική αιτιολογία (π.χ. «προμήθεια τράπεζας», «διπλό POS/myDATA», «πριν από την έναρξη 7/11/2026»), ή επαναφορά από αρχειοθέτηση (restore=true). Για «όλα τα πρόχειρα πριν από ημερομηνία Χ» πάρε πρώτα τη λίστα με mws_purchase_invoices (status NEW). Αρχειοθετούνται μόνο πρόχειρα χωρίς καταχώριση, απόθεμα ή πληρωμή· τα υπόλοιπα φαίνονται ως «δεν επιτρέπεται». Με archivePaid=true (μόνο αν το ζήτησε ρητά ο χρήστης) και τα πληρωμένα, εφόσον είναι πριν από οριστική απογραφή του καταστήματος· η πληρωμή μένει όπως είναι. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds', 'reason'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}}, reason: {type: 'string', minLength: 3, maxLength: 250}, restore: {type: 'boolean'},
      archivePaid: {type: 'boolean', description: 'true = και πρόχειρα με πληρωμή, μόνο πριν από οριστική απογραφή. Η πληρωμή δεν αλλάζει.'},
      reasonCategory: {type: 'string', enum: Object.keys(ARCHIVE_REASONS), description: 'Υποχρεωτικό για αρχειοθέτηση: OLD παλιό, DUPLICATE_POS διπλό POS, NOT_MERCHANDISE δεν είναι εμπόρευμα, CANCELLED ακυρωμένο'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'reason', 'restore', 'reasonCategory', 'archivePaid']);
      // Συνομιλία που άνοιξε πριν προστεθεί το πεδίο το στέλνει ως κείμενο: δεκτά μόνο ακριβώς «true»/«false».
      const archivePaid = {true: true, false: false}[String(args.archivePaid ?? false)];
      if (archivePaid === undefined) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Η αρχειοθέτηση μέσω Claude γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), reason = str(args.reason, {min: 3, max: 300, required: true});
      const restore = args.restore === true;
      if (args.restore !== undefined && typeof args.restore !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.reasonCategory !== undefined && !ARCHIVE_REASONS[args.reasonCategory]) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!restore && !args.reasonCategory) return {ok: false, reason: 'Διάλεξε κατηγορία: παλιό, διπλό POS, δεν είναι εμπόρευμα ή ακυρωμένο.', categories: ARCHIVE_REASONS};
      const fullReason = restore ? reason : `${ARCHIVE_REASONS[args.reasonCategory]}: ${reason}`;
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const orderIds = args.orderIds.map(x => str(x, {pattern: ID, required: true}));
      if (new Set(orderIds).size !== orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(orderIds, 5, async orderId => {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
        if (!r.ok) return {orderId, eligible: false, why: r.status === 404 ? 'Δεν βρέθηκε στο κατάστημα.' : 'Δεν διαβάστηκε.'};
        const o = summarizeOrder(r.data);
        // Αρχειοθέτηση: πρόχειρο, ή οριστικό που περιμένει τιμολόγηση (χωρίς απόθεμα).
        const why = restore ? (o.status === 'ARCHIVED' ? null : `Κατάσταση ${o.status}.`)
          : o.reopenVersion ? REFUSAL.REOPENED
          : o.status === 'NEW' ? (o.awaitingInvoice ? REFUSAL.AWAITING_INVOICE : null)
          : o.status === 'FINAL' ? (o.awaitingInvoice ? null : 'Οριστικό με καταχωρημένο απόθεμα.') : `Κατάσταση ${o.status}.`;
        return {orderId, invoiceNumber: o.invoiceNumber, supplier: o.supplierName, date: o.invoiceIssueDate, gross: o.totals.gross, status: o.status,
          eligible: !why, ...(why ? {why} : {})};
      });
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: restore ? 'Κανένα αρχειοθετημένο τιμολόγιο για επαναφορά.' : 'Κανένα πρόχειρο που μπορεί να αρχειοθετηθεί.', rows};
      const c = ctx.confirmations.create(grant, {action: restore ? 'UNARCHIVE_PURCHASES' : 'ARCHIVE_PURCHASES', storeId, payload: {storeId, orderIds: ok.map(r => r.orderId), reason: fullReason, ...(!restore && archivePaid ? {archivePaid: true} : {})}});
      return {ok: true, action: restore ? 'Επαναφορά από αρχειοθέτηση' : 'Αρχειοθέτηση τιμολογίων (πρόχειρα / οριστικά χωρίς απόθεμα)', storeId, reason: fullReason, count: ok.length,
        totalGross: Math.round(ok.reduce((t, r) => t + (r.gross || 0), 0) * 100) / 100, invoices: ok, notAllowed: rows.filter(r => !r.eligible),
        effect: restore ? 'Επιστρέφουν στην προηγούμενη κατάσταση (πρόχειρο ή οριστικό που περιμένει τιμολόγηση) (και η θυρίδα myDATA στην προηγούμενη κατάσταση).' : `Φεύγουν από τα πρόχειρα· δεν αγγίζεται απόθεμα, πληρωμές ή myDATA. Επαναφέρονται με restore=true.${archivePaid ? ' Όσα έχουν πληρωμή αρχειοθετούνται μόνο αν είναι πριν από οριστική απογραφή· η πληρωμή τους μένει στη βάρδια και στον προμηθευτή.' : ''}`, ...c};
    }},
  {name: 'mws_prepare_drafts_as_expense', title: 'Προετοιμασία «έξοδο, όχι εμπόρευμα»', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) χαρακτηρισμό έως 50 πρόχειρων τιμολογίων αγοράς ως ΕΞΟΔΟ, όχι εμπόρευμα (προμήθειες τράπεζας, εξοπλισμός όπως κινητά/tablet/scanner, σιδηρικά, παλέτες, έξοδα νομιμοποίησης). Για καθένα δημιουργείται εγκεκριμένο παραστατικό εξόδου (ίδιος αριθμός, ημερομηνία, εκδότης, καθαρή αξία/ΦΠΑ/σύνολο) χωρίς είδη και χωρίς κίνηση αποθήκης, και το πρόχειρο αγοράς αρχειοθετείται με την αιτιολογία. Μόνο τιμολόγια (όχι πιστωτικά) με θετικά ποσά. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds', 'reason'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}}, category: {type: 'string', enum: Object.keys(EXPENSE_CATEGORIES)}, reason: {type: 'string', minLength: 3, maxLength: 140, description: 'π.χ. «προμήθεια τράπεζας», «εξοπλισμός: scanner»'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'reason', 'category']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (args.category !== undefined && !EXPENSE_CATEGORIES[args.category]) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = str(args.storeId, {pattern: ID, required: true}), reason = (args.category ? `${EXPENSE_CATEGORIES[args.category]}: ` : '') + str(args.reason, {min: 3, max: 140, required: true});
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const orderIds = args.orderIds.map(x => str(x, {pattern: ID, required: true}));
      if (new Set(orderIds).size !== orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(orderIds, 5, async orderId => {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
        if (!r.ok) return {orderId, eligible: false, why: 'Δεν βρέθηκε στο κατάστημα.'};
        const o = summarizeOrder(r.data), h = o.lineCount ? null : await headerOf(grant, ctx, storeId, orderId);
        const credit = Boolean(r.data?.order?.isCreditNote || r.data?.order?.documentType === 'CREDIT_NOTE' || h?.documentType === 'CREDIT_NOTE');
        // Πρόχειρο myDATA χωρίς γραμμές: τα ποσά της επικεφαλίδας.
        const t = h?.header ? {net: h.header.totalNet, vat: h.header.totalVat, gross: h.header.totalGross} : o.totals, cents = v => Math.round(Number(v || 0) * 100);
        const why = o.status !== 'NEW' ? `Κατάσταση ${o.status}.` : o.awaitingInvoice ? REFUSAL.AWAITING_INVOICE : o.reopenVersion ? REFUSAL.REOPENED
          : credit ? 'Πιστωτικό: δεν γίνεται έξοδο.' : !(cents(t.net) > 0 && cents(t.gross) > 0) ? 'Χωρίς θετικά ποσά.' : cents(t.net) + cents(t.vat) !== cents(t.gross) ? 'Καθαρή + ΦΠΑ ≠ σύνολο.' : null;
        const date = String(o.invoiceIssueDate || r.data?.order?.createdAt || '').slice(0, 10);
        return {orderId, invoiceNumber: o.invoiceNumber, supplier: o.supplierName ?? (h?.issuerVat ? `ΑΦΜ ${h.issuerVat}` : null), date, net: t.net, vat: t.vat, gross: t.gross,
          eligible: !why && /^\d{4}-\d{2}-\d{2}$/.test(date), ...(why ? {why} : /^\d{4}-\d{2}-\d{2}$/.test(date) ? {} : {why: 'Χωρίς ημερομηνία.'})};
      });
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Κανένα πρόχειρο δεν μπορεί να γίνει έξοδο.', rows};
      const docs = ok.map(r => ({orderId: r.orderId, documentNumber: String(r.invoiceNumber || `ΧΩΡΙΣ-ΑΡ-${r.orderId.slice(0, 8)}`).slice(0, 80), documentDate: r.date,
        issuer: String(r.supplier || 'Άγνωστος εκδότης').slice(0, 100), description: reason.slice(0, 140), totalNet: r.net, totalVat: r.vat, totalGross: r.gross,
        idempotencyKey: `claude-expense-${r.orderId}`}));
      const c = ctx.confirmations.create(grant, {action: 'DRAFTS_AS_EXPENSE', storeId, payload: {storeId, reason, docs}});
      return {ok: true, action: 'Χαρακτηρισμός ως «έξοδο, όχι εμπόρευμα»', storeId, reason, count: ok.length, totalGross: Math.round(ok.reduce((t, r) => t + r.gross, 0) * 100) / 100,
        invoices: ok, notAllowed: rows.filter(r => !r.eligible),
        effect: 'Για καθένα: εγκεκριμένο παραστατικό εξόδου χωρίς είδη/απόθεμα· το πρόχειρο αγοράς αρχειοθετείται με την αιτιολογία. Το έξοδο δεν συνδέεται με καρτέλα προμηθευτή.', ...c};
    }},
  {name: 'mws_prepare_supplier_expense_rule', title: 'Προετοιμασία κανόνα «προμηθευτής = πάντα έξοδο»', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) κανόνα προμηθευτή «πάντα έξοδο, όχι εμπόρευμα», κεντρικά για όλα τα καταστήματα της εταιρείας (π.χ. κάρτες PAYSAFE/χρόνος ομιλίας, ρεύμα, τηλεφωνία). Μετά την έγκριση, σε κάθε λήψη myDATA τα νέα πρόχειρα τιμολόγια (1.1–1.6) αυτού του προμηθευτή γίνονται αυτόματα εγκεκριμένο παραστατικό εξόδου με τα ποσά του myDATA, χωρίς είδη και χωρίς απόθεμα, και το πρόχειρο αρχειοθετείται. remove=true καταργεί τον κανόνα. Μόνο Ιδιοκτήτης/Super Admin· mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'supplierId'], properties: {storeId: {type: 'string'}, supplierId: {type: 'string'},
      category: {type: 'string', enum: Object.keys(EXPENSE_CATEGORIES)}, reason: {type: 'string', minLength: 3, maxLength: 140}, remove: {type: 'boolean'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'supplierId', 'category', 'reason', 'remove']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), supplierId = str(args.supplierId, {pattern: ID, required: true});
      const remove = args.remove === true;
      if (args.remove !== undefined && typeof args.remove !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
      if (!remove && !EXPENSE_CATEGORIES[args.category]) return {ok: false, reason: 'Διάλεξε κατηγορία εξόδου.', categories: EXPENSE_CATEGORIES};
      const reason = remove ? undefined : str(args.reason, {min: 3, max: 140, required: true});
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/supplier-expense-rules', query: {storeId, supplierId}});
      if (!r.ok) return failure(r);
      if (!r.data?.supplier) return {ok: false, reason: 'Δεν βρέθηκε ο προμηθευτής.'};
      const current = (r.data.rules || []).find(x => x.supplierId === supplierId) || null;
      if (remove && !current) return {ok: false, reason: 'Ο προμηθευτής δεν έχει κανόνα εξόδου.'};
      const payload = remove ? {storeId, supplierId, remove: true} : {storeId, supplierId, category: args.category, reason};
      const c = ctx.confirmations.create(grant, {action: 'SUPPLIER_EXPENSE_RULE', storeId, payload});
      return {ok: true, action: remove ? 'Κατάργηση κανόνα «πάντα έξοδο»' : 'Κανόνας «πάντα έξοδο, όχι εμπόρευμα»', storeId,
        supplier: {id: r.data.supplier.id, name: r.data.supplier.name, taxId: r.data.supplier.taxId},
        current: current ? {category: EXPENSE_CATEGORIES[current.category] || current.category, reason: current.reason} : null,
        ...(remove ? {} : {category: EXPENSE_CATEGORIES[args.category], reason}),
        effect: remove ? 'Τα επόμενα τιμολόγια του προμηθευτή μένουν κανονικά πρόχειρα αγοράς. Όσα έγιναν ήδη έξοδα δεν αλλάζουν.'
          : 'Κεντρικά, σε όλα τα καταστήματα: στην επόμενη λήψη myDATA (και ανά 15′) κάθε νέο πρόχειρο τιμολόγιο 1.1–1.6 αυτού του προμηθευτή γίνεται εγκεκριμένο παραστατικό εξόδου με τα ποσά του myDATA, χωρίς είδη/απόθεμα, και το πρόχειρο αρχειοθετείται. Το έξοδο δεν συνδέεται με καρτέλα προμηθευτή. Πληρωμένα ή επαναφερμένα πρόχειρα, πιστωτικά και αυτοτιμολογήσεις δεν αγγίζονται.', ...c};
    }},
  {name: 'mws_prepare_value_credit_notes', title: 'Προετοιμασία πιστωτικών «μόνο αξίας»', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) καταχώριση έως 50 πρόχειρων ΠΙΣΤΩΤΙΚΩΝ αγοράς ως «μόνο αξίας» (έκπτωση, διαφορά τιμής, bonus): εγκεκριμένο πιστωτικό στην καρτέλα του προμηθευτή, χωρίς είδη και χωρίς κίνηση αποθήκης· το πρόχειρο με τις ποσότητες αρχειοθετείται. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds', 'reason'], properties: {storeId: {type: 'string'},
      orderIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}, description: 'Κωδικοί πρόχειρων.' + ALL_NOTE}, reason: {type: 'string', minLength: 3, maxLength: 250, description: 'π.χ. «Red Bull Νοέμβριος», «BLU return program»'},
      category: {type: 'string', enum: Object.keys(CREDIT_CATEGORIES)}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'reason', 'category']);
      if (!CREDIT_CATEGORIES[args.category]) return {ok: false, reason: 'Διάλεξε κατηγορία πιστωτικού.', categories: CREDIT_CATEGORIES};
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      const storeId = str(args.storeId, {pattern: ID, required: true}), reason = str(args.reason, {min: 3, max: 250, required: true}), category = args.category;
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const offset = bulkOffset(args.orderIds), picked = offset === null ? null
        : await pickDrafts(req => storeCall(grant, ctx, storeId, req), {storeId, kind: 'CREDIT', offset, limit: 50});
      if (picked && !picked.ok) return picked;
      if (picked && !picked.ids.length) return {ok: false, reason: 'Δεν υπάρχουν άλλα πρόχειρα πιστωτικά με προμηθευτή.', total: picked.total};
      const orderIds = (picked ? picked.ids : args.orderIds).map(x => str(x, {pattern: ID, required: true}));
      if (new Set(orderIds).size !== orderIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(orderIds, 5, async orderId => {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/detail`, query: {storeId}});
        if (!r.ok) return {orderId, eligible: false, why: 'Δεν βρέθηκε στο κατάστημα.'};
        const o = summarizeOrder(r.data), h = await headerOf(grant, ctx, storeId, orderId);
        const credit = Boolean(r.data?.order?.isCreditNote || r.data?.order?.documentType === 'CREDIT_NOTE' || h?.documentType === 'CREDIT_NOTE');
        // Το πιστωτικό καταχωρείται με τα ποσά της επικεφαλίδας (ό,τι κι αν λένε οι γραμμές).
        const t = h?.header ? {net: h.header.totalNet, vat: h.header.totalVat, gross: h.header.totalGross} : o.totals, cents = v => Math.round(Math.abs(Number(v || 0)) * 100);
        const why = o.status !== 'NEW' ? `Κατάσταση ${o.status}.` : o.awaitingInvoice ? REFUSAL.AWAITING_INVOICE : o.reopenVersion ? REFUSAL.REOPENED
          : !credit ? 'Δεν είναι πιστωτικό.' : !o.supplierName ? 'Χωρίς προμηθευτή.' : !o.invoiceNumber ? 'Χωρίς αριθμό.' : !(cents(t.gross) > 0) ? 'Χωρίς ποσό.'
          : Math.abs(cents(t.net) + cents(t.vat) - cents(t.gross)) > 1 ? 'Καθαρή + ΦΠΑ ≠ σύνολο.' : null;
        return {orderId, invoiceNumber: o.invoiceNumber, supplier: o.supplierName, date: o.invoiceIssueDate, net: t.net, vat: t.vat, gross: t.gross, lines: o.lines?.length ?? null,
          eligible: !why, ...(why ? {why} : {})};
      });
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Κανένα πρόχειρο πιστωτικό δεν μπορεί να καταχωριστεί «μόνο αξίας».', rows};
      const c = ctx.confirmations.create(grant, {action: 'VALUE_CREDIT_NOTES', storeId, payload: {storeId, orderIds: ok.map(r => r.orderId), reason, category}});
      return {ok: true, action: 'Πιστωτικά «μόνο αξίας»', storeId, category: CREDIT_CATEGORIES[category], reason, count: ok.length, ...(picked ? {readyInStore: picked.total, offset} : {}), totalGross: Math.round(ok.reduce((t, r) => t + Math.abs(r.gross || 0), 0) * 100) / 100,
        creditNotes: ok, notAllowed: rows.filter(r => !r.eligible),
        effect: 'Για καθένα: εγκεκριμένο πιστωτικό (ίδιος αριθμός, ημερομηνία, ποσά) στην καρτέλα του προμηθευτή, χωρίς είδη και χωρίς κίνηση αποθήκης· το πρόχειρο αρχειοθετείται με την αιτιολογία. Μειώνει το υπόλοιπο του προμηθευτή.', ...c};
    }},
];

export const archiveConfirm = {
  async VALUE_CREDIT_NOTES(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/purchase-orders/value-only-credit', body: item.payload});
    if (!r.ok) return failure(r);
    return {ok: r.data?.ok !== false, done: r.data?.done ?? 0, refused: r.data?.refused ?? 0,
      results: (r.data?.results || []).map(x => ({orderId: x.orderId, ok: x.ok, ...(x.creditDocumentId ? {creditDocumentId: x.creditDocumentId} : {}),
        ...(x.idempotent ? {already: true} : {}), ...(x.ok ? {} : {why: REFUSAL[x.reason] || x.reason})}))};
  },
  async ARCHIVE_PURCHASES(grant, ctx, item) {return batch(grant, ctx, item, 'archive-batch');},
  async UNARCHIVE_PURCHASES(grant, ctx, item) {return batch(grant, ctx, item, 'unarchive-batch');},
  async SUPPLIER_EXPENSE_RULE(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/supplier-expense-rules', body: item.payload});
    if (!r.ok) return failure(r);
    return {ok: r.data?.ok !== false, supplier: r.data?.supplierName, removed: Boolean(r.data?.removed), ...(r.data?.category ? {category: EXPENSE_CATEGORIES[r.data.category]} : {}),
      next: r.data?.removed ? 'Ο κανόνας καταργήθηκε.' : 'Εφαρμόζεται στην επόμενη λήψη myDATA (αυτόματα ανά 15′).'};
  },
  // Πρώτα το παραστατικό εξόδου (idempotent) και η έγκρισή του, μετά αρχειοθέτηση μόνο όσων έγιναν έξοδο.
  async DRAFTS_AS_EXPENSE(grant, ctx, item) {
    const {storeId, reason, docs} = item.payload, base = `/api/transactions/stores/${encodeURIComponent(storeId)}/expense-documents`, results = [];
    for (const {orderId, ...doc} of docs) {
      const c = await storeCall(grant, ctx, storeId, {method: 'POST', path: base, body: doc});
      if (!c.ok) {results.push({orderId, ok: false, why: c.message || 'Το παραστατικό εξόδου απορρίφθηκε.'}); continue;}
      const a = await storeCall(grant, ctx, storeId, {method: 'POST', path: `${base}/${encodeURIComponent(c.data.id)}/approve`, body: {}});
      results.push(a.ok ? {orderId, ok: true, expenseDocumentId: c.data.id} : {orderId, ok: false, expenseDocumentId: c.data.id, why: a.message || 'Η έγκριση εξόδου απορρίφθηκε.'});
    }
    const done = results.filter(r => r.ok).map(r => r.orderId);
    let archived = null;
    if (done.length) {
      const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/purchase-orders/archive-batch',
        body: {storeId, orderIds: done, reason: `Έξοδο, όχι εμπόρευμα: ${reason}`.slice(0, 300)}});
      archived = r.ok ? (r.data?.results || []) : null;
    }
    return {ok: results.every(r => r.ok) && archived !== null, expenses: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results,
      archived: archived === null ? 'Τα έξοδα καταχωρήθηκαν· η αρχειοθέτηση των πρόχειρων απέτυχε — ξανατρέξε την αρχειοθέτηση.' : archived.filter(x => x.ok).length};
  },
};
async function batch(grant, ctx, item, path) {
  const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/purchase-orders/${path}`, body: item.payload});
  if (!r.ok) return failure(r);
  return {ok: r.data?.ok !== false, done: r.data?.done ?? 0, refused: r.data?.refused ?? 0,
    results: (r.data?.results || []).map(x => ({orderId: x.orderId, ok: x.ok, ...(x.idempotent ? {already: true} : {}), ...(x.paidKept ? {paymentKept: true} : {}), ...(x.ok ? {} : {why: REFUSAL[x.reason] || x.reason})}))};
}
