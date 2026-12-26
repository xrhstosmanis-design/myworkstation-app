// 26/12/2026 — «Έλεγχος προμηθευτών» στον Claude (μόνο με το module· Claude-only, χωρίς κουμπί στο BackOffice).
import {fail} from './errors.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/, MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const ownerOnly = grant => grant.kind === 'STAFF' ? {ok: false, reason: 'Μόνο για τον Ιδιοκτήτη ή τον Super Admin.'} : null;
export const supplierReconciliationTools = [
  {name: 'mws_supplier_reconciliation', title: 'Έλεγχος προμηθευτών (MyWorkStation, myDATA, πληρωμές)', readOnly: true,
    description: 'Μόνο ανάγνωση. Για ένα κατάστημα και έναν μήνα (YYYY-MM), ανά προμηθευτή: παραστατικά myDATA που λείπουν από το MyWorkStation, παραστατικά του MyWorkStation που δεν υπάρχουν στο myDATA, διαφορές ποσού, πλήθος/σύνολα και των δύο, πληρωμές του μήνα και υπόλοιπο. Για αναφορά σε τιμολόγιο γράφε προμηθευτή, αριθμό και ημερομηνία. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'month'], properties: {
      storeId: {type: 'string'}, month: {type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$', description: 'Μήνας YYYY-MM'}}},
    async run(grant, args, ctx) {
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Ο έλεγχος προμηθευτών είναι για τον Ιδιοκτήτη ή τον Super Admin.'};
      const extra = Object.keys(args || {}).filter(k => !['storeId', 'month'].includes(k));
      if (extra.length || typeof args.storeId !== 'string' || !ID.test(args.storeId) || typeof args.month !== 'string' || !MONTH.test(args.month)) fail('MWS_INVALID_ARGUMENTS', 422);
      const request = {method: 'GET', path: '/api/commerce/supplier-reconciliation', query: {storeId: args.storeId, month: args.month}};
      const r = grant.kind === 'SUPER_ADMIN' ? await ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, args.storeId)}) : await ctx.native(grant, {...request, storeId: args.storeId});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Ο έλεγχος προμηθευτών δεν διαβάστηκε.'};
      return {ok: true, source: 'Έλεγχος προμηθευτών MyWorkStation', ...r.data};
    }},
  {name: 'mws_supplier_email_candidates', title: 'Email προμηθευτών: ποιοι λείπουν και προτάσεις', readOnly: true,
    description: 'Μόνο ανάγνωση. Προμηθευτές του καταστήματος με κίνηση (180 ημέρες) χωρίς email και υποψήφια email από το κείμενο των τιμολογίων τους. Χρειάζονται για το μηνιαίο αίτημα καρτέλας πελάτη. Καταχώριση μόνο με mws_prepare_supplier_emails και ρητό ναι· το κατάστημα μπορεί να τα περάσει και στην καρτέλα προμηθευτή του BackOffice.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      const no = ownerOnly(grant); if (no) return no;
      if (Object.keys(args || {}).some(k => k !== 'storeId') || typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/supplier-email-candidates', query: {storeId: args.storeId}});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Δεν διαβάστηκαν τα email προμηθευτών.'};
      return {ok: true, ...r.data};
    }},
  {name: 'mws_prepare_supplier_emails', title: 'Προετοιμασία email προμηθευτών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) email για έως 100 προμηθευτές (supplierId από mws_supplier_email_candidates ή mws_supplier_reconciliation). Δείξε τη λίστα (προμηθευτής → email) και μετά mws_confirm μόνο με ρητό ναι. Δεν αντικαθιστά υπάρχον email. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'emails'], properties: {
      storeId: {type: 'string'},
      emails: {type: 'array', minItems: 1, maxItems: 100, items: {type: 'object', additionalProperties: false, required: ['supplierId', 'email'],
        properties: {supplierId: {type: 'string'}, email: {type: 'string', maxLength: 120}}}}}},
    async run(grant, args, ctx) {
      const no = ownerOnly(grant); if (no) return no;
      if (Object.keys(args || {}).some(k => !['storeId', 'emails'].includes(k)) || typeof args.storeId !== 'string' || !ID.test(args.storeId) || !Array.isArray(args.emails) || !args.emails.length || args.emails.length > 100) fail('MWS_INVALID_ARGUMENTS', 422);
      const list = args.emails.map(e => ({supplierId: String(e?.supplierId || ''), email: String(e?.email || '').trim().toLowerCase()}));
      const bad = list.filter(e => !ID.test(e.supplierId) || !EMAIL.test(e.email));
      if (bad.length) return {ok: false, reason: 'Μη έγκυρο email ή προμηθευτής.', invalid: bad};
      const r = await storeCall(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/supplier-email-candidates', query: {storeId: args.storeId}});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Δεν διαβάστηκαν οι προμηθευτές.'};
      const known = new Map((r.data?.withoutEmail || []).map(s => [s.supplierId, s]));
      const ready = list.filter(e => known.has(e.supplierId)), skipped = list.filter(e => !known.has(e.supplierId));
      if (!ready.length) return {ok: false, reason: 'Κανένας από αυτούς δεν είναι προμηθευτής του καταστήματος χωρίς email.', skipped};
      const c = ctx.confirmations.create(grant, {action: 'SET_SUPPLIER_EMAILS', storeId: args.storeId, payload: {storeId: args.storeId, emails: ready}});
      return {ok: true, action: 'Καταχώριση email προμηθευτών', storeId: args.storeId,
        emails: ready.map(e => ({supplier: known.get(e.supplierId).supplierName, email: e.email})),
        ...(skipped.length ? {skipped: skipped.map(e => ({...e, reason: 'Έχει ήδη email ή δεν έχει κίνηση στο κατάστημα'}))} : {}),
        effect: 'Συμπληρώνεται το email στην καρτέλα κάθε προμηθευτή (για το μηνιαίο αίτημα καρτέλας). Δεν αλλάζει τίποτα άλλο.', ...c};
    }},
  {name: 'mws_prepare_supplier_statement_requests', title: 'Προετοιμασία αιτημάτων καρτέλας πελάτη', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ στέλνει) email προς τους προμηθευτές του καταστήματος με αίτημα καρτέλας πελάτη για έναν μήνα (YYYY-MM): όλοι με κίνηση τον μήνα που έχουν email και δεν έχει σταλεί ήδη αίτημα (ή όσοι supplierIds δοθούν). Δείξε τη λίστα (προμηθευτής → email), όσους δεν έχουν email και τις αποκλίσεις, και μετά mws_confirm μόνο με ρητό ναι. Οι απαντήσεις αναγνωρίζονται από τον κωδικό στο θέμα. Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'month'], properties: {
      storeId: {type: 'string'}, month: {type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$'},
      supplierIds: {type: 'array', maxItems: 200, items: {type: 'string'}, description: 'Προαιρετικά μόνο αυτοί'}}},
    async run(grant, args, ctx) {
      const no = ownerOnly(grant); if (no) return no;
      if (Object.keys(args || {}).some(k => !['storeId', 'month', 'supplierIds'].includes(k)) || typeof args.storeId !== 'string' || !ID.test(args.storeId)
        || typeof args.month !== 'string' || !MONTH.test(args.month) || (args.supplierIds !== undefined && (!Array.isArray(args.supplierIds) || args.supplierIds.some(x => typeof x !== 'string' || !ID.test(x))))) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/supplier-statement-requests', query: {storeId: args.storeId, month: args.month}});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Δεν διαβάστηκαν οι προμηθευτές του μήνα.'};
      const p = r.data || {}, want = args.supplierIds ? new Set(args.supplierIds) : null;
      const ready = (p.ready || []).filter(s => !want || want.has(s.supplierId));
      const brief = s => ({supplier: s.supplierName, email: s.email || null});
      if (!ready.length) return {ok: false, reason: 'Δεν υπάρχει προμηθευτής με email που να μην έχει ήδη αίτημα για τον μήνα.',
        withoutEmail: (p.withoutEmail || []).map(brief), alreadyRequested: (p.requested || []).map(brief)};
      const c = ctx.confirmations.create(grant, {action: 'SEND_SUPPLIER_STATEMENT_REQUESTS', storeId: args.storeId, payload: {storeId: args.storeId, month: args.month, supplierIds: ready.map(s => s.supplierId)}});
      return {ok: true, action: 'Αποστολή αιτημάτων καρτέλας πελάτη', storeId: args.storeId, month: args.month, send: ready.map(brief),
        withoutEmail: (p.withoutEmail || []).map(brief), alreadyRequested: (p.requested || []).map(brief),
        issues: (p.issues || []).map(i => ({supplier: i.supplierName, missingInMws: i.missingInMws.length, notInMydata: i.notInMydata.length, amountDiffs: i.amountDiffs.length})),
        effect: 'Φεύγει ένα email σε κάθε προμηθευτή της λίστας από το MyWorkStation, για λογαριασμό της επιχείρησης, με αίτημα καρτέλας πελάτη του μήνα. Ένα ανά προμηθευτή και μήνα· δεν επαναλαμβάνεται.', ...c};
    }},
  {name: 'mws_supplier_statement_results', title: 'Καρτέλες προμηθευτών: αιτήματα και απαντήσεις', readOnly: true,
    description: 'Μόνο ανάγνωση. Για ένα κατάστημα και μήνα (YYYY-MM): σε ποιους προμηθευτές στάλθηκε αίτημα καρτέλας πελάτη, ποιοι απάντησαν, και για κάθε απάντηση η σύγκριση με το MyWorkStation (παραστατικά που λείπουν από κάθε πλευρά, διαφορές ποσού, πληρωμές, υπόλοιπο). Μόνο Ιδιοκτήτης/Super Admin.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'month'], properties: {storeId: {type: 'string'}, month: {type: 'string', pattern: '^\\d{4}-(0[1-9]|1[0-2])$'}}},
    async run(grant, args, ctx) {
      const no = ownerOnly(grant); if (no) return no;
      if (Object.keys(args || {}).some(k => !['storeId', 'month'].includes(k)) || typeof args.storeId !== 'string' || !ID.test(args.storeId) || typeof args.month !== 'string' || !MONTH.test(args.month)) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, args.storeId, {method: 'GET', path: '/api/commerce/supplier-statement-results', query: {storeId: args.storeId, month: args.month}});
      if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Δεν διαβάστηκαν οι καρτέλες.'};
      return {ok: true, source: 'Καρτέλες προμηθευτών MyWorkStation', ...r.data};
    }},
];

export const supplierReconciliationConfirm = {
  async SEND_SUPPLIER_STATEMENT_REQUESTS(grant, ctx, item) {
    const {storeId, month, supplierIds} = item.payload;
    const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/supplier-statement-requests', body: {storeId, month, supplierIds}, timeout: 150_000});
    if (!r.ok) return {ok: false, status: r.status, reason: r.message || 'Η αποστολή απορρίφθηκε.'};
    return {ok: (r.data?.results || []).every(x => x.status === 'ACCEPTED'), done: 'SEND_SUPPLIER_STATEMENT_REQUESTS', month, sent: r.data?.sent || 0,
      results: (r.data?.results || []).map(x => ({supplier: x.supplierName, to: x.to, status: x.status === 'ACCEPTED' ? 'Στάλθηκε' : 'Αβέβαιο'})), skipped: r.data?.skipped || []};
  },
  async SET_SUPPLIER_EMAILS(grant, ctx, item) {
    const {storeId, emails} = item.payload, results = [];
    for (const e of emails) {
      const r = await storeCall(grant, ctx, storeId, {method: 'PATCH', path: `/api/commerce/suppliers/${encodeURIComponent(e.supplierId)}`, body: {email: e.email}});
      results.push({supplierId: e.supplierId, email: e.email, ok: r.ok, ...(r.ok ? {name: r.data?.name} : {reason: r.message || 'Απορρίφθηκε'})});
    }
    return {ok: results.every(x => x.ok), done: 'SET_SUPPLIER_EMAILS', saved: results.filter(x => x.ok).length, failed: results.filter(x => !x.ok).length, results};
  },
};
