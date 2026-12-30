import {ALL_NOTE, bulkOffset, pickDrafts} from './bulk-pick.js';
import {fail} from './errors.js';
import {planNotDuplicate, applyNotDuplicate} from './duplicate-tools.js';
import {call, mapLimit, n2} from './cash-tools.js';

// Τιμολόγηση οριστικών τιμολογίων αγορών και διόρθωση προβληματικών, μέσω
// των ίδιων native routes με το BackOffice (ίδιοι έλεγχοι δικαιωμάτων,
// διπλοεγγραφών, συνόλων, αποθέματος και επαναφοράς). Τίποτα δεν γράφεται
// στο prepare· το mws_confirm εκτελεί μία φορά τα βήματα που είδε ο χρήστης.

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const MAX_ORDERS = 50;

const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const id = v => {if (typeof v !== 'string' || !ID.test(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const text = (v, {min = 0, max = 500} = {}) => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim();
};
const number = (v, {min = 0, max = 1_000_000, positive = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (positive && v <= 0)) fail('MWS_INVALID_ARGUMENTS', 422);
  return v;
};
const native = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Δεν επιτρέπεται για αυτόν τον χρήστη ή το κατάστημα.'
  : r.status === 404 ? 'Δεν βρέθηκε.' : r.status === 409 ? 'Το MyWorkStation δεν επέτρεψε την αλλαγή.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
const base = orderId => `/api/purchase-orders/${encodeURIComponent(orderId)}`;

// Read-only path of the native detail (no display repair writes).
async function readDetail(grant, ctx, storeId, orderId) {
  return call(grant, ctx, storeId, {method: 'GET', path: `${base(orderId)}/detail`, query: {marginCheck: 'true', storeId}});
}

export function summarizeOrder(data) {
  const o = data?.order || {}, lines = Array.isArray(data?.lines) ? data.lines : [];
  const unmatched = lines.filter(l => !l.productId && Number(l.quantity) > 0 && (Number(l.unitCost) > 0 || Number(l.grossAmount) > 0));
  const packZero = lines.filter(l => l.invoiceUnit === 'PACKAGE' && Number(l.stockUnitsPerInvoiceUnit) <= 0);
  const warnings = [];
  if (!lines.length) warnings.push('Χωρίς γραμμές.');
  if (!o.supplierId) warnings.push('Χωρίς προμηθευτή.');
  if (unmatched.length) warnings.push(`${unmatched.length} γραμμές χωρίς αντιστοίχιση είδους.`);
  if (packZero.length) warnings.push(`${packZero.length} γραμμές κιβωτίου χωρίς τεμάχια ανά κιβώτιο.`);
  for (const c of Array.isArray(data?.cardChangeWarnings) ? data.cardChangeWarnings : [])
    warnings.push(c.kind === 'SIZE_MISMATCH' ? `«${c.name}» γράφει ${c.invoiceMl} ml αλλά πάει στην καρτέλα «${c.currentCard}». Έλεγξε το είδος.`
      : c.kind === 'CARD_MISMATCH' ? `«${c.name}» πάει στην καρτέλα «${c.currentCard}» που δεν μοιάζει· μήπως είναι η «${c.suggestedCard}»; Έλεγξε το είδος.`
      : `«${c.name}» πάει στην καρτέλα «${c.currentCard}», ενώ σε ${c.previousInvoices} προηγούμενα τιμολόγια πήγαινε στην «${c.previousCard}». Έλεγξε το είδος.`);
  for (const v of Array.isArray(data?.cardVatWarnings) ? data.cardVatWarnings : [])
    warnings.push(`«${v.currentCard}»${v.sku ? ` (${v.sku})` : ''}: το τιμολόγιο γράφει ΦΠΑ ${v.invoiceVat}% και η καρτέλα ${v.cardVat}%. Με τον ΦΠΑ της καρτέλας βγαίνει η απόδειξη· αν το τιμολόγιο είναι σωστό, διόρθωσε την καρτέλα.`);
  return {
    orderId: o.id, status: o.status, awaitingInvoice: Boolean(o.awaitingInvoice), reopenVersion: Number(o.reopenVersion) || 0,
    invoiceNumber: o.invoiceNumber || null, supplierId: o.supplierId || null, supplierName: o.supplierName || o.mydataIssuerName || null,
    invoiceIssueDate: o.invoiceIssueDate || null, description: o.description || null,
    totals: {net: n2(data?.totals?.net), vat: n2(data?.totals?.vat), gross: n2(data?.totals?.gross)},
    lineCount: lines.length, warnings,
    lines: lines.map(l => ({lineId: l.id, description: l.description, productId: l.productId || null, product: l.productName || null, sku: l.sku ?? null,
      supplierCode: l.supplierCode || null, quantity: Number(l.quantity), invoiceUnit: l.invoiceUnit || 'PIECE',
      stockUnitsPerInvoiceUnit: l.stockUnitsPerInvoiceUnit ?? null, unitCost: Number(l.unitCost), discount1: Number(l.discount1) || 0,
      discount2: Number(l.discount2) || 0, discount3: Number(l.discount3) || 0, vatRate: Number(l.vatRate), gift: Boolean(l.gift),
      exciseTotal: n2(l.exciseTotal || 0), net: n2(l.netAmount), gross: n2(l.grossAmount)})),
  };
}

const LINE_FIELDS = ['productId', 'description', 'supplierCode', 'quantity', 'unitCost', 'discount1', 'discount2', 'discount3', 'vatRate',
  'invoiceUnit', 'stockUnitsPerInvoiceUnit', 'gift', 'exciseTotal'];
const lineFieldSchema = {
  productId: {type: 'string', description: 'Από το mws_find_products'}, description: {type: 'string', maxLength: 250},
  supplierCode: {type: 'string', maxLength: 100}, quantity: {type: 'number', exclusiveMinimum: 0},
  unitCost: {type: 'number', minimum: 0, description: 'Τιμή μονάδας χωρίς ΦΠΑ, πριν από εκπτώσεις'},
  discount1: {type: 'number', minimum: -100, maximum: 100}, discount2: {type: 'number', minimum: -100, maximum: 100},
  discount3: {type: 'number', minimum: -100, maximum: 100}, vatRate: {type: 'number', minimum: 0, maximum: 100},
  invoiceUnit: {type: 'string', enum: ['PIECE', 'PACKAGE']}, stockUnitsPerInvoiceUnit: {type: 'number', minimum: 1}, gift: {type: 'boolean'},
  exciseTotal: {type: 'number', minimum: 0, description: 'ΕΦΚ της γραμμής (σύνολο, χωρίς ΦΠΑ). Μια γραμμή «Ειδικός Φόρος Κατανάλωσης» δεν γίνεται είδος: μοίρασε το ποσό της εδώ, στα είδη που αφορά, και διέγραψέ την'}};

function readLineFields(line, {requireCore = false} = {}) {
  const out = {};
  for (const [k, v] of Object.entries(line)) {
    if (v === undefined) continue;
    if (k === 'productId') out[k] = id(v);
    else if (k === 'description') out[k] = text(v, {min: 1, max: 250});
    else if (k === 'supplierCode') out[k] = text(v, {max: 100});
    else if (k === 'quantity') out[k] = number(v, {positive: true});
    else if (k === 'unitCost') out[k] = number(v);
    else if (/^discount[123]$/.test(k)) out[k] = number(v, {min: -100, max: 100});
    else if (k === 'vatRate') out[k] = number(v, {max: 100});
    else if (k === 'invoiceUnit') {if (!['PIECE', 'PACKAGE'].includes(v)) fail('MWS_INVALID_ARGUMENTS', 422); out[k] = v;}
    else if (k === 'stockUnitsPerInvoiceUnit') out[k] = number(v, {min: 1, max: 100000});
    else if (k === 'gift') {if (typeof v !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422); out[k] = v;}
    else if (k === 'exciseTotal') out[k] = number(v, {min: 0, max: 1000000});
  }
  if (requireCore && (!out.description || out.quantity === undefined || out.unitCost === undefined)) fail('MWS_INVALID_ARGUMENTS', 422);
  return out;
}

// Ποια διαδρομή χρειάζεται η διόρθωση, ανάλογα με την κατάσταση της αγοράς.
export function correctionPath(order, {lines, supplier}) {
  if (order.status === 'NEW') return 'DRAFT';
  if (order.status === 'FINAL' && order.awaitingInvoice) return lines || supplier ? 'RETURN_TO_DRAFT' : 'NONE';
  // INVOICED: ο native έλεγχος επαναφοράς/προμηθευτή δέχεται και τιμολογημένα· μετά τη νέα
  // οριστικοποίηση η κατάσταση «Τιμολογημένο» επανέρχεται (restoreInvoiced).
  if (order.status === 'FINAL' || order.status === 'INVOICED') return lines ? 'REOPEN' : supplier ? 'SUPPLIER_ONLY' : 'NONE';
  return 'LOCKED';
}

const PATH_LABEL = {
  DRAFT: 'Πρόχειρο: οι αλλαγές γίνονται απευθείας.',
  RETURN_TO_DRAFT: 'Οριστικό σε αναμονή τιμολόγησης (χωρίς καταχώριση αποθέματος): επιστρέφει σε πρόχειρο, διορθώνεται και οριστικοποιείται ξανά.',
  REOPEN: 'Οριστικό με καταχωρισμένο απόθεμα: ελεγχόμενη επαναφορά (αντιλογισμός αποθέματος), διόρθωση γραμμών και νέα οριστικοποίηση με το σωστό απόθεμα.',
  SUPPLIER_ONLY: 'Οριστικό: διόρθωση μόνο προμηθευτή, χωρίς αλλαγή αποθέματος ή χρημάτων.',
};


const ASSISTANT_DEFAULT = 'Διάβασε όλες τις φυσικές γραμμές και σελίδες του πρωτότυπου και πρότεινε διορθώσεις στο πρόχειρο (ποσότητες, τιμές, εκπτώσεις, ΦΠΑ, συσκευασίες) ώστε να συμφωνούν με τα τυπωμένα σύνολα.';

// Εικόνες → image content (σμίκρυνση). PDF → σελίδες ως εικόνες όπου το
// επιτρέπει το sharp, αλλιώς ως ενσωματωμένο PDF.
async function pageContent(page) {
  const url = String(page?.dataUrl || '');
  const data = url.split(',').pop();
  if (!data) return null;
  try {
    const {default: sharp} = await import('sharp');
    if (page.mimeType === 'application/pdf') {
      const buf = await sharp(Buffer.from(data, 'base64'), {density: 150, failOn: 'none'}).resize({width: 1800, height: 2400, fit: 'inside'}).jpeg({quality: 80}).toBuffer();
      return {type: 'image', data: buf.toString('base64'), mimeType: 'image/jpeg'};
    }
    const buf = await sharp(Buffer.from(data, 'base64'), {failOn: 'none'}).rotate()
      .resize({width: 1600, height: 2200, fit: 'inside', withoutEnlargement: true}).jpeg({quality: 72}).toBuffer();
    return {type: 'image', data: buf.toString('base64'), mimeType: 'image/jpeg'};
  } catch {
    if (page.mimeType === 'application/pdf') return {type: 'resource', resource: {uri: `mws://invoice/${encodeURIComponent(page.filename || 'original.pdf')}`, mimeType: 'application/pdf', blob: data}};
    return null;
  }
}

const pickLine = l => Object.fromEntries(Object.entries(l || {}).filter(([k, v]) => v !== null && v !== undefined && v !== '' && typeof v !== 'object').slice(0, 24));


// Λίστα ιδιοκτήτη 2 §1: διόρθωση του τυπωμένου συνόλου επικεφαλίδας (native GET/POST /:orderId/printed-total).
async function preparePrintedTotal(grant, ctx, {storeId, orderId, reason, args}) {
  const others = ['supplierId', 'updateLines', 'deleteLineIds', 'addLines', 'openForReview', 'finalizeOnly', 'refinalize', 'acceptNegativeStock'].filter(k => args[k] !== undefined);
  if (others.length) return {ok: false, reason: 'Το printedTotal διορθώνεται μόνο του· οι άλλες αλλαγές γίνονται σε ξεχωριστή διόρθωση.', others};
  const okNum = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9999999;
  if (!okNum(args.printedTotal) || (args.printedNet === undefined) !== (args.printedVat === undefined)
    || (args.printedNet !== undefined && !(okNum(args.printedNet) && okNum(args.printedVat)))) fail('MWS_INVALID_ARGUMENTS', 422);
  const query = {storeId, totalGross: String(args.printedTotal), ...(args.printedNet !== undefined ? {totalNet: String(args.printedNet), totalVat: String(args.printedVat)} : {})};
  const p = await call(grant, ctx, storeId, {method: 'GET', path: `${base(orderId)}/printed-total`, query});
  if (!p.ok) return native(p);
  if (p.data?.unchanged) return {ok: false, reason: 'Το σύνολο της επικεφαλίδας είναι ήδη αυτό.', ...p.data};
  const body = {storeId, totalGross: args.printedTotal, ...(args.printedNet !== undefined ? {totalNet: args.printedNet, totalVat: args.printedVat} : {}), reason: `${reason} · Από Claude`.slice(0, 300)};
  const c = ctx.confirmations.create(grant, {action: 'PURCHASE_PRINTED_TOTAL', storeId, payload: {orderId, body}});
  const gap = Math.round((Number(p.data.linesGross) - args.printedTotal) * 100) / 100;
  return {ok: true, action: 'Διόρθωση τυπωμένου συνόλου επικεφαλίδας', storeId, orderId, reason, before: p.data.before, after: p.data.after, linesGross: p.data.linesGross,
    ...(Math.abs(gap) > 0.05 ? {warning: `Οι γραμμές αθροίζουν ${p.data.linesGross} € — διαφορά ${gap} € από το νέο σύνολο. Έλεγξε ότι οι γραμμές είναι σωστές.`} : {}),
    effect: 'Αλλάζει μόνο το σύνολο του πρόχειρου παραστατικού· γραμμές, απόθεμα και πληρωμές δεν αλλάζουν. Καταγράφεται με την αιτιολογία.', ...c};
}

async function notDuplicatePlans(grant, ctx, storeId, list, readyIds) {
  if (list === undefined) return {ok: true, acks: {}, preview: []};
  if (!Array.isArray(list) || list.length > MAX_ORDERS) fail('MWS_INVALID_ARGUMENTS', 422);
  if (grant.kind === 'STAFF') return {ok: false, reason: 'Την παράκαμψη ελέγχου διπλού την κάνει μόνο ο Ιδιοκτήτης ή ο Super Admin.'};
  const acks = {}, preview = [];
  for (const e of list) {
    only(e, ['orderId', 'originalMark', 'reason']);
    const orderId = id(e.orderId);
    if (!readyIds.includes(orderId)) return {ok: false, reason: `Το ${orderId} δεν είναι στη λίστα που εκτελείται.`};
    if (acks[orderId]) fail('MWS_INVALID_ARGUMENTS', 422);
    const p = await planNotDuplicate(grant, ctx, storeId, orderId, {originalMark: e.originalMark, reason: e.reason});
    if (!p.ok) return {ok: false, orderId, reason: p.reason, ...(p.other ? {other: p.other} : {})};
    acks[orderId] = p.ack;
    preview.push({orderId, notDuplicateOf: p.other, originalMark: e.originalMark, reason: e.reason.trim()});
  }
  return {ok: true, acks, preview};
}

// 21/12/2026: τιμολόγηση χωρίς κίνηση αποθήκης (όπως η επιλογή γραμμών αποθήκης στο POS):
// το τιμολόγιο μπαίνει στην καρτέλα του προμηθευτή, καμία γραμμή δεν κινεί απόθεμα, με υποχρεωτική αιτιολογία.
const NO_STOCK_PROPS = {
  postStock: {type: 'boolean', description: 'false = τιμολόγηση ΧΩΡΙΣ κίνηση αποθήκης (καρτέλα προμηθευτή και πληρωμές κανονικά). Χρειάζεται stockReason.'},
  stockReason: {type: 'string', minLength: 5, maxLength: 300, description: 'Υποχρεωτική αιτιολογία όταν postStock=false'},
};
function noStockArgs(args) {
  if (args.postStock !== undefined && typeof args.postStock !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
  if (args.postStock !== false) {
    if (args.stockReason !== undefined) fail('MWS_INVALID_ARGUMENTS', 422);
    return null;
  }
  if (typeof args.stockReason !== 'string' || args.stockReason.trim().length < 5 || args.stockReason.length > 300) return {missing: true};
  return {reason: args.stockReason.trim()};
}
const stockLineIds = s => (s.lines || []).filter(l => l.productId).map(l => l.lineId);
async function headerOf(grant, ctx, storeId, orderId) {
  const r = await call(grant, ctx, storeId, {method: 'GET', path: `${base(orderId)}/printed-total`, query: {storeId}});
  return r.ok ? r.data : null;
}

export const purchaseFixTools = [
  {name: 'mws_purchase_invoice_detail', title: 'Λεπτομέρειες τιμολογίου αγοράς', readOnly: true,
    description: 'Επικεφαλίδα, γραμμές (με lineId), σύνολα και προειδοποιήσεις ενός τιμολογίου αγοράς. orderId από το mws_purchase_invoices. Χρησιμοποίησέ το πριν από διόρθωση.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId'], properties: {storeId: {type: 'string'}, orderId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId']);
      const storeId = id(args.storeId), orderId = id(args.orderId);
      const r = await readDetail(grant, ctx, storeId, orderId);
      return r.ok ? {ok: true, ...summarizeOrder(r.data)} : native(r);
    }},

  {name: 'mws_prepare_invoice_purchase_orders', title: 'Προετοιμασία τιμολόγησης οριστικών τιμολογίων', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) την Τιμολόγηση οριστικών τιμολογίων αγοράς (Οριστικό → Τιμολογημένο), έως 50 μαζί. Όσα είναι «σε αναμονή τιμολόγησης» καταχωρούν απόθεμα κατά την τιμολόγηση. Όσα έχουν προειδοποιήσεις εξαιρούνται, εκτός αν includeWithWarnings=true. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds'], properties: {
      storeId: {type: 'string'}, orderIds: {type: 'array', minItems: 1, maxItems: MAX_ORDERS, items: {type: 'string'}},
      includeWithWarnings: {type: 'boolean'}, ...NO_STOCK_PROPS, confirmNotDuplicate: {type: 'array', maxItems: MAX_ORDERS, description: 'Παράκαμψη ελέγχου διπλού για συγκεκριμένα τιμολόγια: μόνο όταν τα δύο έχουν διαφορετικό αριθμό και διαφορετικό MARK. Αιτιολογία και MARK του πρωτοτύπου υποχρεωτικά.',
        items: {type: 'object', additionalProperties: false, required: ['orderId', 'originalMark', 'reason'], properties: {orderId: {type: 'string'}, originalMark: {type: 'string'}, reason: {type: 'string', minLength: 10, maxLength: 500}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'includeWithWarnings', 'confirmNotDuplicate', 'postStock', 'stockReason']);
      const storeId = id(args.storeId);
      const noStock = noStockArgs(args);
      if (noStock?.missing) return {ok: false, reason: 'Για τιμολόγηση χωρίς κίνηση αποθήκης χρειάζεται αιτιολογία (stockReason).'};
      if (noStock && grant.kind === 'STAFF') return {ok: false, reason: 'Η τιμολόγηση χωρίς κίνηση αποθήκης γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > MAX_ORDERS) fail('MWS_INVALID_ARGUMENTS', 422);
      const ids = args.orderIds.map(id);
      if (new Set(ids).size !== ids.length) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.includeWithWarnings !== undefined && typeof args.includeWithWarnings !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(ids, 4, async orderId => {
        const r = await readDetail(grant, ctx, storeId, orderId);
        return r.ok ? summarizeOrder(r.data) : {orderId, error: native(r).reason};
      });
      const ready = [], skipped = [];
      for (const s of rows) {
        const brief = {orderId: s.orderId, invoiceNumber: s.invoiceNumber ?? null, supplier: s.supplierName ?? null, gross: s.totals?.gross ?? null};
        if (s.error) skipped.push({...brief, reason: s.error});
        else if (s.status !== 'FINAL') skipped.push({...brief, reason: `Κατάσταση ${s.status}: τιμολογούνται μόνο οριστικά.`});
        else if (noStock && !s.awaitingInvoice) skipped.push({...brief, reason: 'Το απόθεμα έχει ήδη καταχωριστεί με την οριστικοποίηση· δεν γίνεται τιμολόγηση χωρίς κίνηση αποθήκης.'});
        else if (s.warnings.length && args.includeWithWarnings !== true) skipped.push({...brief, reason: s.warnings.join(' ')});
        else ready.push({...brief, reopenVersion: s.reopenVersion, postsStock: noStock ? false : s.awaitingInvoice, warnings: s.warnings,
          ...(noStock ? {excludeStockLineIds: stockLineIds(s)} : {})});
      }
      if (!ready.length) return {ok: false, reason: 'Κανένα τιμολόγιο δεν είναι έτοιμο για τιμολόγηση.', skipped};
      const nd = await notDuplicatePlans(grant, ctx, storeId, args.confirmNotDuplicate, ready.map(r => r.orderId));
      if (!nd.ok) return nd;
      const c = ctx.confirmations.create(grant, {action: 'PURCHASE_INVOICE_BULK', storeId,
        payload: {orders: ready.map(r => ({orderId: r.orderId, reopenVersion: r.reopenVersion, ...(nd.acks[r.orderId] ? {notDuplicate: nd.acks[r.orderId]} : {}),
          ...(noStock ? {excludeStockLineIds: r.excludeStockLineIds, stockExclusionReason: noStock.reason} : {})}))}});
      return {ok: true, action: noStock ? 'Τιμολόγηση οριστικών τιμολογίων αγοράς ΧΩΡΙΣ κίνηση αποθήκης' : 'Τιμολόγηση οριστικών τιμολογίων αγοράς', storeId, count: ready.length,
        gross: n2(ready.reduce((s, r) => s + (r.gross || 0), 0)), postsStockCount: ready.filter(r => r.postsStock).length,
        ...(noStock ? {stockReason: noStock.reason, effect: 'Καταχωρούνται στην καρτέλα του προμηθευτή και συνδέονται με τις πληρωμές του· καμία γραμμή δεν κινεί απόθεμα. Καταγράφεται με την αιτιολογία και ενημερώνεται το κατάστημα όπως στο POS.'} : {}),
        ready: ready.map(({excludeStockLineIds, ...r}) => ({...r, ...(excludeStockLineIds ? {linesWithoutStock: excludeStockLineIds.length} : {})})), skipped, ...(nd.preview.length ? {notDuplicate: nd.preview} : {}), note: 'Ο server ελέγχει ξανά κάθε τιμολόγιο (σύνολα, αντιστοιχίσεις, διπλοεγγραφές). Όποιο απορριφθεί αναφέρεται χωριστά· τα υπόλοιπα προχωρούν.', ...c};
    }},

  {name: 'mws_prepare_purchase_invoice_correction', title: 'Προετοιμασία διόρθωσης τιμολογίου αγοράς', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) διόρθωση ενός τιμολογίου αγοράς: προμηθευτής, αλλαγή/διαγραφή/προσθήκη γραμμών. Διάβασε πρώτα mws_purchase_invoice_detail για lineId. Για οριστικό ή τιμολογημένο με καταχωρισμένο απόθεμα γίνεται ελεγχόμενη επαναφορά και νέα οριστικοποίηση (το τιμολογημένο ξανασημειώνεται «Τιμολογημένο»)· αν θα μείνει αρνητικό απόθεμα χρειάζεται acceptNegativeStock=true με ρητή αποδοχή του χρήστη. Αν refinalize=false, μένει πρόχειρο. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId', 'reason'], properties: {
      storeId: {type: 'string'}, orderId: {type: 'string'}, reason: {type: 'string', minLength: 5, maxLength: 500},
      supplierId: {type: 'string', description: 'Σωστός προμηθευτής (mws_find_supplier)'},
      updateLines: {type: 'array', maxItems: 200, items: {type: 'object', additionalProperties: false, required: ['lineId'],
        properties: {lineId: {type: 'string'}, ...lineFieldSchema}}},
      deleteLineIds: {type: 'array', maxItems: 200, items: {type: 'string'}},
      addLines: {type: 'array', maxItems: 200, items: {type: 'object', additionalProperties: false, required: ['description', 'quantity', 'unitCost'], properties: lineFieldSchema}},
      refinalize: {type: 'boolean', description: 'Προεπιλογή true: οριστικοποίηση ξανά μετά τη διόρθωση'},
      openForReview: {type: 'boolean', description: 'true: μόνο άνοιγμα ως πρόχειρο (χωρίς αλλαγές), ώστε να φανούν τα πρωτότυπα και να τρέξει ο βοηθός τιμολογίων'},
      finalizeOnly: {type: 'boolean', description: 'true: πρόχειρο που ελέγχθηκε και είναι σωστό οριστικοποιείται χωρίς καμία αλλαγή γραμμής (τα σύνολα μένουν ως έχουν)'},
      acceptNegativeStock: {type: 'boolean'},
      printedTotal: {type: 'number', minimum: 0, description: 'Το «Πληρωτέο / Τελική αξία» όπως είναι τυπωμένο, όταν το σύνολο της επικεφαλίδας γράφτηκε λάθος και οι γραμμές είναι σωστές. Μόνο του (χωρίς άλλες αλλαγές), σε πρόχειρο ή οριστικό που δεν τιμολογήθηκε.'},
      printedNet: {type: 'number', minimum: 0, description: 'Προαιρετικά: τυπωμένη καθαρή αξία (μαζί με printedVat)'},
      printedVat: {type: 'number', minimum: 0}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId', 'reason', 'supplierId', 'updateLines', 'deleteLineIds', 'addLines', 'refinalize', 'openForReview', 'finalizeOnly', 'acceptNegativeStock', 'printedTotal', 'printedNet', 'printedVat']);
      const storeId = id(args.storeId), orderId = id(args.orderId), reason = text(args.reason, {min: 5, max: 500});
      if (args.printedTotal !== undefined || args.printedNet !== undefined || args.printedVat !== undefined) return preparePrintedTotal(grant, ctx, {storeId, orderId, reason, args});
      const supplierId = args.supplierId === undefined ? undefined : id(args.supplierId);
      const arr = (v, max = 200) => {if (v === undefined) return []; if (!Array.isArray(v) || v.length > max) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
      const updates = arr(args.updateLines).map(u => {only(u, ['lineId', ...LINE_FIELDS]); const {lineId, ...rest} = u;
        const fields = readLineFields(rest); if (!Object.keys(fields).length) fail('MWS_INVALID_ARGUMENTS', 422); return {lineId: id(lineId), fields};});
      const deletes = arr(args.deleteLineIds).map(id);
      const adds = arr(args.addLines).map(l => {only(l, LINE_FIELDS); return readLineFields(l, {requireCore: true});});
      for (const k of ['refinalize', 'openForReview', 'finalizeOnly', 'acceptNegativeStock']) if (args[k] !== undefined && typeof args[k] !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
      const openForReview = args.openForReview === true, finalizeOnly = args.finalizeOnly === true;
      if (openForReview && finalizeOnly) fail('MWS_INVALID_ARGUMENTS', 422);
      const refinalize = !openForReview && args.refinalize !== false;
      const touched = [...updates.map(u => u.lineId), ...deletes];
      if (new Set(touched).size !== touched.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const linesChange = Boolean(updates.length || deletes.length || adds.length);
      if (finalizeOnly && (linesChange || supplierId || args.refinalize === false)) return {ok: false, reason: 'Το finalizeOnly οριστικοποιεί χωρίς αλλαγές· οι αλλαγές γίνονται με κανονική διόρθωση.'};
      if (openForReview && (linesChange || supplierId)) return {ok: false, reason: 'Το openForReview ανοίγει μόνο το τιμολόγιο· οι αλλαγές γίνονται σε επόμενη διόρθωση.'};

      const r = await readDetail(grant, ctx, storeId, orderId);
      if (!r.ok) return native(r);
      const before = summarizeOrder(r.data);
      const supplierChange = Boolean(supplierId && supplierId !== before.supplierId);
      if (finalizeOnly && before.status !== 'NEW') return {ok: false, reason: 'Οριστικοποιείται μόνο πρόχειρο.'};
      if (!linesChange && !supplierChange && !openForReview && !finalizeOnly) return {ok: false, reason: 'Δεν δόθηκε καμία αλλαγή.'};
      if (openForReview && before.status === 'NEW') return {ok: false, reason: 'Το τιμολόγιο είναι ήδη πρόχειρο.'};
      const known = new Set(before.lines.map(l => l.lineId));
      const missing = touched.filter(l => !known.has(l));
      if (missing.length) return {ok: false, reason: 'Κάποιες γραμμές δεν ανήκουν σε αυτό το τιμολόγιο. Διάβασε ξανά τις λεπτομέρειες.', missing};
      const path = correctionPath(before, {lines: linesChange || openForReview, supplier: supplierChange});
      if (path === 'LOCKED') return {ok: false, reason: `Το τιμολόγιο είναι ${before.status} και δεν διορθώνεται από εδώ.`};
      if (path === 'DRAFT' && supplierChange && before.reopenVersion > 0) return {ok: false,
        reason: 'Σε τιμολόγιο που έχει επαναφερθεί, ο προμηθευτής κλειδώνει. Οριστικοποίησε πρώτα και διόρθωσε μετά τον προμηθευτή, ή διόρθωσέ τον στο BackOffice.'};

      if (before.status === 'INVOICED' && path === 'REOPEN' && !refinalize) return {ok: false,
        reason: 'Τιμολογημένο τιμολόγιο διορθώνεται μόνο με νέα οριστικοποίηση (refinalize=true), ώστε να επανέλθει τιμολογημένο.'};
      const plan = {path, orderId, reopenVersion: before.reopenVersion, supplierId: supplierChange ? supplierId : null, updates, deletes, adds,
        refinalize: path === 'SUPPLIER_ONLY' ? false : refinalize, reason, restoreInvoiced: before.status === 'INVOICED' && path === 'REOPEN'};
      const preview = {};
      if (supplierChange && path !== 'DRAFT' && path !== 'RETURN_TO_DRAFT') {
        const p = await call(grant, ctx, storeId, {method: 'GET', path: `${base(orderId)}/supplier-correction-preview`, query: {storeId, supplierId}});
        if (!p.ok) return native(p);
        plan.supplierVersion = p.data?.version; plan.confirmPaymentSupplier = Boolean(p.data?.payment);
        preview.supplier = {from: p.data?.beforeSupplier?.name ?? before.supplierName, to: p.data?.targetSupplier?.name ?? null,
          linkedPayment: p.data?.payment ? n2(p.data.payment.amount) : null};
      }
      if (path === 'REOPEN') {
        const p = await call(grant, ctx, storeId, {method: 'GET', path: `${base(orderId)}/reopen-preview`, query: {storeId}});
        if (!p.ok) return native(p);
        if (p.data?.stocktakeProtectedProducts?.length) return {ok: false, reason: 'Το τιμολόγιο έχει είδη που μετρήθηκαν σε μεταγενέστερη απογραφή· επιτρέπεται μόνο διόρθωση κόστους από το BackOffice.',
          protectedProducts: p.data.stocktakeProtectedProducts.length};
        const stock = (p.data?.stockChanges || []).map(s => ({product: s.name || s.sku || s.productId, delta: n2(s.delta), after: n2(s.after)}));
        const negative = stock.filter(s => s.after < 0);
        if (negative.length && args.acceptNegativeStock !== true) return {ok: false, needsAcceptance: 'acceptNegativeStock',
          reason: 'Η επαναφορά θα αφήσει προσωρινά αρνητικό απόθεμα σε κάποια είδη (ξαναμπαίνει με τη νέα οριστικοποίηση). Χρειάζεται ρητή αποδοχή του χρήστη.', negative};
        plan.reopenPreviewVersion = p.data?.version; plan.confirmNegativeStock = negative.length > 0;
        preview.stockReversal = stock;
      }
      const c = ctx.confirmations.create(grant, {action: 'PURCHASE_CORRECTION', storeId, payload: plan});
      const byId = new Map(before.lines.map(l => [l.lineId, l]));
      return {ok: true, action: 'Διόρθωση τιμολογίου αγοράς', storeId, orderId, invoiceNumber: before.invoiceNumber, status: before.status,
        how: PATH_LABEL[path] + (plan.restoreInvoiced ? ' Στο τέλος επανέρχεται «Τιμολογημένο».' : ''), reason,
        changes: {supplier: supplierChange ? preview.supplier || {from: before.supplierName, toSupplierId: supplierId} : null,
          updateLines: updates.map(u => ({lineId: u.lineId, line: byId.get(u.lineId)?.description, before: Object.fromEntries(Object.keys(u.fields).map(k => [k, byId.get(u.lineId)?.[k] ?? null])), after: u.fields})),
          deleteLines: deletes.map(d => ({lineId: d, line: byId.get(d)?.description, gross: byId.get(d)?.gross})), addLines: adds},
        ...(preview.stockReversal ? {stockReversal: preview.stockReversal} : {}),
        totalsBefore: before.totals, refinalize: plan.refinalize,
        ...(finalizeOnly ? {note: 'Οριστικοποίηση χωρίς καμία αλλαγή γραμμής· τα σύνολα μένουν όπως είναι.'} : {}),
        ...(openForReview ? {note: path === 'REOPEN'
          ? 'Ανοίγει ως πρόχειρο: το απόθεμα του τιμολογίου αφαιρείται μέχρι τη νέα οριστικοποίηση. Μην το αφήσεις ανοιχτό.'
          : 'Ανοίγει ως πρόχειρο (χωρίς απόθεμα) μέχρι τη νέα οριστικοποίηση.'} : {}), ...c};
    }},

  {name: 'mws_prepare_finalize_purchase_drafts', title: 'Προετοιμασία μαζικής οριστικοποίησης προχείρων', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) οριστικοποίηση έως 50 ΠΡΟΧΕΙΡΩΝ τιμολογίων αγοράς χωρίς καμία αλλαγή γραμμής. Εξαιρούνται όσα δεν είναι πρόχειρα, δεν έχουν προμηθευτή ή γραμμές, ή έχουν γραμμή χωρίς είδος. Η οριστικοποίηση καταχωρεί απόθεμα όπως στο BackOffice (ή αφήνει το τιμολόγιο σε αναμονή τιμολόγησης). Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderIds'], properties: {
      storeId: {type: 'string'}, orderIds: {type: 'array', minItems: 1, maxItems: MAX_ORDERS, items: {type: 'string'}, description: 'Κωδικοί πρόχειρων.' + ALL_NOTE}, ...NO_STOCK_PROPS, confirmNotDuplicate: {type: 'array', maxItems: MAX_ORDERS, description: 'Παράκαμψη ελέγχου διπλού για συγκεκριμένα τιμολόγια: μόνο όταν τα δύο έχουν διαφορετικό αριθμό και διαφορετικό MARK. Αιτιολογία και MARK του πρωτοτύπου υποχρεωτικά.',
        items: {type: 'object', additionalProperties: false, required: ['orderId', 'originalMark', 'reason'], properties: {orderId: {type: 'string'}, originalMark: {type: 'string'}, reason: {type: 'string', minLength: 10, maxLength: 500}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderIds', 'confirmNotDuplicate', 'postStock', 'stockReason']);
      const storeId = id(args.storeId);
      const noStock = noStockArgs(args);
      if (noStock?.missing) return {ok: false, reason: 'Για τιμολόγηση χωρίς κίνηση αποθήκης χρειάζεται αιτιολογία (stockReason).'};
      if (noStock && grant.kind === 'STAFF') return {ok: false, reason: 'Η τιμολόγηση χωρίς κίνηση αποθήκης γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (!Array.isArray(args.orderIds) || !args.orderIds.length || args.orderIds.length > MAX_ORDERS) fail('MWS_INVALID_ARGUMENTS', 422);
      const offset = bulkOffset(args.orderIds), picked = offset === null ? null
        : await pickDrafts(req => call(grant, ctx, storeId, req), {storeId, kind: 'INVOICE', offset, limit: MAX_ORDERS});
      if (picked && !picked.ok) return picked;
      if (picked && !picked.ids.length) return {ok: false, reason: 'Δεν υπάρχουν άλλα πρόχειρα τιμολόγια με όλες τις γραμμές σε κάρτα.', total: picked.total};
      const ids = (picked ? picked.ids : args.orderIds).map(id);
      if (new Set(ids).size !== ids.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = await mapLimit(ids, 4, async orderId => {
        const r = await readDetail(grant, ctx, storeId, orderId);
        return r.ok ? summarizeOrder(r.data) : {orderId, error: native(r).reason};
      });
      const ready = [], skipped = [];
      for (const s of rows) {
        const brief = {orderId: s.orderId, invoiceNumber: s.invoiceNumber ?? null, supplier: s.supplierName ?? null, gross: s.totals?.gross ?? null};
        if (s.error) skipped.push({...brief, reason: s.error});
        else if (s.status !== 'NEW') skipped.push({...brief, reason: `Κατάσταση ${s.status}: οριστικοποιούνται μόνο πρόχειρα.`});
        else if (s.warnings.length) skipped.push({...brief, reason: s.warnings.join(' ')});
        else if (noStock) {
          // Χωρίς απόθεμα: τιμολόγιο → οριστικό σε αναμονή + τιμολόγηση με όλες τις γραμμές εκτός αποθήκης·
          // πιστωτικό → εγκεκριμένο πιστωτικό στην καρτέλα του προμηθευτή χωρίς είδη (όπως «μόνο αξίας»).
          const h = await headerOf(grant, ctx, storeId, s.orderId);
          if (h?.documentType === 'CREDIT_NOTE' && h?.documentStatus === 'DRAFT') ready.push({...brief, lines: s.lineCount, reopenVersion: s.reopenVersion, kind: 'CREDIT_NOTE'});
          else if (h?.documentType === 'INVOICE' && h?.documentStatus === 'DRAFT') ready.push({...brief, lines: s.lineCount, reopenVersion: s.reopenVersion, kind: 'INVOICE', excludeStockLineIds: stockLineIds(s)});
          else skipped.push({...brief, reason: 'Δεν έχει πρόχειρο παραστατικό· η οριστικοποίηση θα κινούσε απόθεμα. Δεν γίνεται χωρίς κίνηση αποθήκης.'});
        }
        else ready.push({...brief, lines: s.lineCount, reopenVersion: s.reopenVersion});
      }
      if (!ready.length) return {ok: false, reason: 'Κανένα πρόχειρο δεν είναι έτοιμο για οριστικοποίηση.', skipped};
      if (noStock) {
        const nd = await notDuplicatePlans(grant, ctx, storeId, args.confirmNotDuplicate, ready.map(r => r.orderId));
        if (!nd.ok) return nd;
        const c = ctx.confirmations.create(grant, {action: 'PURCHASE_FINALIZE_NO_STOCK', storeId, payload: {reason: noStock.reason,
          orders: ready.map(r => ({orderId: r.orderId, kind: r.kind, reopenVersion: r.reopenVersion, ...(r.excludeStockLineIds ? {excludeStockLineIds: r.excludeStockLineIds} : {}),
            ...(nd.acks[r.orderId] ? {notDuplicate: nd.acks[r.orderId]} : {})}))}});
        return {ok: true, action: 'Οριστικοποίηση και τιμολόγηση ΧΩΡΙΣ κίνηση αποθήκης', storeId, count: ready.length, ...(picked ? {readyInStore: picked.total, offset} : {}), stockReason: noStock.reason,
          gross: n2(ready.reduce((sum, r) => sum + (r.gross || 0), 0)),
          ready: ready.map(({excludeStockLineIds, ...r}) => ({...r, kind: r.kind === 'CREDIT_NOTE' ? 'Πιστωτικό' : 'Τιμολόγιο'})), skipped,
          ...(nd.preview.length ? {notDuplicate: nd.preview} : {}),
          effect: 'Τιμολόγια: οριστικοποίηση σε αναμονή και αμέσως τιμολόγηση με όλες τις γραμμές εκτός αποθήκης. Πιστωτικά: εγκεκριμένο πιστωτικό χωρίς είδη (το πρόχειρο αρχειοθετείται). Όλα μπαίνουν στην καρτέλα του προμηθευτή και συνδέονται με τις πληρωμές· καμία κίνηση αποθήκης. Καταγράφεται με την αιτιολογία.', ...c};
      }
      const nd = await notDuplicatePlans(grant, ctx, storeId, args.confirmNotDuplicate, ready.map(r => r.orderId));
      if (!nd.ok) return nd;
      const c = ctx.confirmations.create(grant, {action: 'PURCHASE_FINALIZE_BULK', storeId,
        payload: {orders: ready.map(r => ({orderId: r.orderId, reopenVersion: r.reopenVersion, ...(nd.acks[r.orderId] ? {notDuplicate: nd.acks[r.orderId]} : {})}))}});
      return {ok: true, action: 'Οριστικοποίηση προχείρων τιμολογίων αγοράς (χωρίς αλλαγή γραμμών)', storeId, count: ready.length,
        gross: n2(ready.reduce((sum, r) => sum + (r.gross || 0), 0)), ready, skipped, ...(nd.preview.length ? {notDuplicate: nd.preview} : {}),
        note: 'Ο server ελέγχει ξανά κάθε τιμολόγιο (διπλοεγγραφή, σύνολα, αντιστοιχίσεις). Όποιο απορριφθεί αναφέρεται χωριστά· τα υπόλοιπα προχωρούν.', ...c};
    }},

  {name: 'mws_invoice_originals', title: 'Πρωτότυπα τιμολογίου (φωτογραφίες/PDF)', readOnly: true,
    description: 'Επιστρέφει τις φωτογραφίες ή/και το PDF myDATA του πρωτότυπου τιμολογίου αγοράς σε οποιαδήποτε κατάσταση (πρόχειρο, οριστικό, τιμολογημένο), για να διαβάσεις τις τυπωμένες γραμμές. Για οριστικό, άνοιξέ το πρώτα με mws_prepare_purchase_invoice_correction και openForReview=true.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId'], properties: {storeId: {type: 'string'}, orderId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId']);
      const storeId = id(args.storeId), orderId = id(args.orderId);
      let r = await call(grant, ctx, storeId, {method: 'GET', path: `/api/commerce/purchase-orders/${encodeURIComponent(orderId)}/invoice-assistant/source`, maxBytes: 30 << 20});
      // §8/§10: εκτός πρόχειρου POS (οριστικό/τιμολογημένο) ή χωρίς φωτογραφίες → φωτογραφίες AI Reader + PDF myDATA σε κάθε κατάσταση.
      if (!r.ok && [404, 409].includes(r.status) && grant.kind !== 'STAFF') {
        const o = await call(grant, ctx, storeId, {method: 'GET', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/originals`, query: {storeId}, maxBytes: 30 << 20});
        if (o.ok && (o.data?.pages || []).length) r = {ok: true, status: 200, data: {document: {documentNumber: o.data.invoiceNumber, totalGross: o.data.printedTotal}, pages: o.data.pages, status: o.data.status}};
        else if (o.ok) return {ok: false, orderId, status: o.data?.status, reason: 'Δεν βρέθηκαν φωτογραφίες ή PDF myDATA για αυτό το τιμολόγιο.'};
      }
      if (!r.ok) return {...native(r), hint: r.status === 404 ? 'Τα πρωτότυπα είναι διαθέσιμα μόνο σε πρόχειρο από POS. Άνοιξε το τιμολόγιο για διόρθωση (openForReview).' : undefined};
      const pages = (r.data?.pages || []).slice(0, 8);
      const content = [];
      for (const page of pages) {const c = await pageContent(page); if (c) content.push(c);}
      return {ok: true, orderId, documentNumber: r.data?.document?.documentNumber ?? null, printedTotal: n2(r.data?.document?.totalGross),
        ...(r.data?.status ? {orderStatus: r.data.status} : {}),
        pages: pages.map(p => ({index: p.index, filename: p.filename, mimeType: p.mimeType, ...(p.kind ? {kind: p.kind === 'MYDATA_PDF' ? 'PDF myDATA' : 'Φωτογραφία'} : {})})), shown: content.length, ...(content.length ? {_content: content} : {})};
    }},

  {name: 'mws_prepare_invoice_assistant', title: 'Προετοιμασία βοηθού τιμολογίων', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) ανάγνωση του πρωτότυπου από τον βοηθό τιμολογίων του MyWorkStation σε ΠΡΟΧΕΙΡΟ από POS. Χρεώνει το πορτοφόλι AI του καταστήματος όπως η οθόνη. Μετά το mws_confirm επιστρέφει τις τυπωμένες γραμμές και προτάσεις διόρθωσης· τίποτα δεν εφαρμόζεται αυτόματα. Οι διορθώσεις περνούν με mws_prepare_purchase_invoice_correction.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'orderId'], properties: {
      storeId: {type: 'string'}, orderId: {type: 'string'}, message: {type: 'string', maxLength: 1500, description: 'Οδηγία προς τον βοηθό (προαιρετική)'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'orderId', 'message']);
      const storeId = id(args.storeId), orderId = id(args.orderId);
      const message = args.message === undefined ? ASSISTANT_DEFAULT : text(args.message, {min: 1, max: 1500});
      const r = await readDetail(grant, ctx, storeId, orderId);
      if (!r.ok) return native(r);
      const s = summarizeOrder(r.data);
      if (s.status !== 'NEW') return {ok: false, reason: 'Ο βοηθός δουλεύει μόνο σε πρόχειρο. Άνοιξε πρώτα το τιμολόγιο με openForReview=true.'};
      const c = ctx.confirmations.create(grant, {action: 'INVOICE_ASSISTANT_RUN', storeId, payload: {orderId, message}});
      return {ok: true, action: 'Ανάγνωση πρωτότυπου από τον βοηθό τιμολογίων (χρέωση πορτοφολιού AI)', storeId, orderId,
        invoiceNumber: s.invoiceNumber, supplier: s.supplierName, currentLines: s.lineCount, currentGross: s.totals.gross, message, ...c};
    }},
];

// Εκτέλεση από το mws_confirm. Κάθε βήμα ελέγχεται από το native route·
// στην πρώτη αποτυχία σταματά και λέει ακριβώς σε ποια κατάσταση έμεινε.
export const purchaseFixConfirm = {
  async PURCHASE_FINALIZE_BULK(grant, ctx, item) {
    const results = [];
    for (const o of item.payload.orders) {
      if (o.notDuplicate) {
        const a = await applyNotDuplicate(grant, ctx, item.storeId, o.notDuplicate);
        if (!a.ok) {results.push({orderId: o.orderId, ok: false, reason: 'Η επιβεβαίωση «δεν είναι διπλό» απορρίφθηκε.', ...(a.message ? {nativeMessage: a.message} : {})}); continue;}
      }
      const body = {status: 'FINAL', ...(o.reopenVersion > 0 ? {expectedReopenVersion: o.reopenVersion} : {})};
      const r = await call(grant, ctx, item.storeId, {method: 'PATCH', path: base(o.orderId), body});
      results.push(r.ok ? {orderId: o.orderId, ok: true, status: r.data?.status || 'FINAL', ...(r.data?.awaitingInvoice !== undefined ? {awaitingInvoice: Boolean(r.data.awaitingInvoice)} : {})}
        : {orderId: o.orderId, ok: false, reason: native(r).reason, ...(r.message ? {nativeMessage: r.message} : {})});
    }
    return {ok: results.some(r => r.ok), done: 'PURCHASE_FINALIZE_BULK', finalized: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length, results};
  },


  async PURCHASE_FINALIZE_NO_STOCK(grant, ctx, item) {
    const results = [], reason = item.payload.reason, credits = [];
    for (const o of item.payload.orders) {
      if (o.notDuplicate) {
        const a = await applyNotDuplicate(grant, ctx, item.storeId, o.notDuplicate);
        if (!a.ok) {results.push({orderId: o.orderId, ok: false, reason: 'Η επιβεβαίωση «δεν είναι διπλό» απορρίφθηκε.', ...(a.message ? {nativeMessage: a.message} : {})}); continue;}
      }
      if (o.kind === 'CREDIT_NOTE') {credits.push(o.orderId); continue;}
      const fin = await call(grant, ctx, item.storeId, {method: 'PATCH', path: base(o.orderId),
        body: {status: 'FINAL', requireAwaitingInvoice: true, ...(o.reopenVersion > 0 ? {expectedReopenVersion: o.reopenVersion} : {})}});
      if (!fin.ok) {results.push({orderId: o.orderId, ok: false, step: 'Οριστικοποίηση', reason: native(fin).reason, ...(fin.message ? {nativeMessage: fin.message} : {})}); continue;}
      if (fin.data?.awaitingInvoice !== true) {results.push({orderId: o.orderId, ok: false, step: 'Οριστικοποίηση', reason: 'Δεν έμεινε σε αναμονή τιμολόγησης· σταμάτησε πριν από την τιμολόγηση.'}); continue;}
      const inv = await call(grant, ctx, item.storeId, {method: 'PATCH', path: base(o.orderId),
        body: {status: 'INVOICED', ...(o.reopenVersion > 0 ? {expectedReopenVersion: o.reopenVersion} : {}), excludeStockLineIds: o.excludeStockLineIds || [], stockExclusionReason: reason}});
      results.push(inv.ok ? {orderId: o.orderId, ok: true, status: inv.data?.status || 'INVOICED', stock: 'Χωρίς κίνηση αποθήκης'}
        : {orderId: o.orderId, ok: false, step: 'Τιμολόγηση', status: 'FINAL (σε αναμονή τιμολόγησης, χωρίς απόθεμα)', reason: native(inv).reason, ...(inv.message ? {nativeMessage: inv.message} : {})});
    }
    if (credits.length) {
      const r = await call(grant, ctx, item.storeId, {method: 'POST', path: '/api/purchase-orders/value-only-credit',
        body: {storeId: item.storeId, orderIds: credits, reason: `Χωρίς κίνηση αποθήκης: ${reason}`.slice(0, 250), category: 'OTHER'}});
      const byId = new Map((r.ok ? r.data?.results || [] : []).map(x => [x.orderId, x]));
      for (const orderId of credits) {
        const x = byId.get(orderId);
        results.push(x?.ok ? {orderId, ok: true, status: 'Εγκεκριμένο πιστωτικό', stock: 'Χωρίς κίνηση αποθήκης', ...(x.creditDocumentId ? {creditDocumentId: x.creditDocumentId} : {})}
          : {orderId, ok: false, step: 'Πιστωτικό', reason: x?.reason || r.message || 'Απορρίφθηκε.'});
      }
    }
    return {ok: results.some(r => r.ok), done: 'PURCHASE_FINALIZE_NO_STOCK', invoiced: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length, results};
  },

  async INVOICE_ASSISTANT_RUN(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {method: 'POST',
      path: `/api/commerce/purchase-orders/${encodeURIComponent(item.payload.orderId)}/invoice-assistant/preview`, body: {message: item.payload.message, history: []},
      timeout: 170_000, maxBytes: 4 << 20});
    if (!r.ok) return native(r);
    const d = r.data || {};
    return {ok: true, done: 'INVOICE_ASSISTANT_RUN', orderId: item.payload.orderId, assistantMessage: d.assistantMessage || '',
      pagesComplete: Boolean(d.pagesComplete), pageWarning: d.pageWarning || null,
      printedTotal: d.printedTotal ?? null, printedNetTotal: d.printedNetTotal ?? null, printedQuantityTotal: d.printedQuantityTotal ?? null,
      quantityReviewRequired: Boolean(d.quantityReviewRequired),
      corrections: (d.corrections || []).slice(0, 100).map(c => ({lineId: c.lineId, field: c.field, value: c.value, reason: c.reason})),
      printedLines: (d.printedLines || []).slice(0, 150).map(pickLine),
      next: 'Σύγκρινε με το πρόχειρο, δείξε τις αλλαγές στον χρήστη και πέρασέ τες με mws_prepare_purchase_invoice_correction.'};
  },
  async PURCHASE_INVOICE_BULK(grant, ctx, item) {
    const results = [];
    for (const o of item.payload.orders) {
      if (o.notDuplicate) {
        const a = await applyNotDuplicate(grant, ctx, item.storeId, o.notDuplicate);
        if (!a.ok) {results.push({orderId: o.orderId, ok: false, reason: 'Η επιβεβαίωση «δεν είναι διπλό» απορρίφθηκε.', ...(a.message ? {nativeMessage: a.message} : {})}); continue;}
      }
      const body = {status: 'INVOICED', ...(o.reopenVersion > 0 ? {expectedReopenVersion: o.reopenVersion} : {}),
        ...(o.stockExclusionReason ? {excludeStockLineIds: o.excludeStockLineIds, stockExclusionReason: o.stockExclusionReason} : {})};
      const r = await call(grant, ctx, item.storeId, {method: 'PATCH', path: base(o.orderId), body});
      results.push(r.ok ? {orderId: o.orderId, ok: true, status: r.data?.status || 'INVOICED', ...(r.data?.idempotent ? {already: true} : {}), ...(o.stockExclusionReason ? {stock: 'Χωρίς κίνηση αποθήκης'} : {})}
        : {orderId: o.orderId, ok: false, reason: native(r).reason, ...(r.message ? {nativeMessage: r.message} : {})});
    }
    return {ok: results.some(r => r.ok), done: 'PURCHASE_INVOICE_BULK', invoiced: results.filter(r => r.ok).length,
      failed: results.filter(r => !r.ok).length, results};
  },

  async PURCHASE_PRINTED_TOTAL(grant, ctx, item) {
    const r = await call(grant, ctx, item.storeId, {method: 'POST', path: `${base(item.payload.orderId)}/printed-total`, body: item.payload.body});
    return r.ok ? {ok: true, done: 'PURCHASE_PRINTED_TOTAL', orderId: item.payload.orderId, before: r.data?.before, after: r.data?.after} : native(r);
  },
  async PURCHASE_CORRECTION(grant, ctx, item) {
    const p = item.payload, storeId = item.storeId, steps = [];
    let reopenVersion = p.reopenVersion, stage = 'START';
    const step = async (name, request) => {
      const r = await call(grant, ctx, storeId, request);
      steps.push({step: name, ok: r.ok, ...(r.ok ? {} : {reason: native(r).reason, ...(r.message ? {nativeMessage: r.message} : {})})});
      return r;
    };
    const stop = state => ({ok: false, done: 'PURCHASE_CORRECTION', orderId: p.orderId, stoppedAt: steps.at(-1)?.step, state, steps,
      next: 'Άνοιξε το τιμολόγιο στο MyWorkStation και έλεγξέ το πριν από νέα προσπάθεια.'});

    // 1. Προμηθευτής (πριν από επαναφορά: μετά την επαναφορά η ταυτότητα κλειδώνει).
    if (p.supplierId && (p.path === 'REOPEN' || p.path === 'SUPPLIER_ONLY')) {
      const r = await step('Διόρθωση προμηθευτή', {method: 'POST', path: `${base(p.orderId)}/supplier-correction`,
        body: {storeId, supplierId: p.supplierId, version: p.supplierVersion, reason: `${p.reason} · Από Claude`, confirmOriginal: true,
          ...(p.confirmPaymentSupplier ? {confirmPaymentSupplier: true} : {})}});
      if (!r.ok) return stop('Καμία αλλαγή.');
      stage = 'SUPPLIER';
      if (p.path === 'SUPPLIER_ONLY') return {ok: true, done: 'PURCHASE_CORRECTION', orderId: p.orderId, steps, state: 'Οριστικό με σωστό προμηθευτή.'};
    }
    // 2. Άνοιγμα για διόρθωση.
    if (p.path === 'RETURN_TO_DRAFT') {
      const r = await step('Επιστροφή σε πρόχειρο', {method: 'PATCH', path: base(p.orderId),
        body: {status: 'NEW', returnForCorrection: true, ...(reopenVersion > 0 ? {expectedReopenVersion: reopenVersion} : {})}});
      if (!r.ok) return stop('Καμία αλλαγή.');
      stage = 'OPEN';
    }
    if (p.path === 'REOPEN') {
      const r = await step('Ελεγχόμενη επαναφορά', {method: 'POST', path: `${base(p.orderId)}/reopen`,
        body: {storeId, version: p.reopenPreviewVersion, reason: `${p.reason} · Από Claude`, confirm: true, ...(p.confirmNegativeStock ? {confirmNegativeStock: true} : {})}});
      if (!r.ok) return stop(stage === 'SUPPLIER' ? 'Ο προμηθευτής διορθώθηκε· οι γραμμές όχι.' : 'Καμία αλλαγή.');
      reopenVersion = Number(r.data?.reopenVersion) || reopenVersion + 1;
      stage = 'OPEN';
    }
    const openState = p.path === 'DRAFT' ? 'Πρόχειρο, με μερικές αλλαγές.' : 'Το τιμολόγιο είναι ανοιχτό ως πρόχειρο (χωρίς απόθεμα), με μερικές αλλαγές. Ολοκλήρωσέ το στο MyWorkStation.';
    // 3. Προμηθευτής σε πρόχειρο.
    if (p.supplierId && (p.path === 'DRAFT' || p.path === 'RETURN_TO_DRAFT')) {
      const r = await step('Προμηθευτής', {method: 'PATCH', path: base(p.orderId), body: {supplierId: p.supplierId}});
      if (!r.ok) return stop(stage === 'OPEN' ? openState : 'Καμία αλλαγή.');
    }
    // 4. Γραμμές.
    for (const lineId of p.deletes) {
      const r = await step(`Διαγραφή γραμμής ${lineId}`, {method: 'DELETE', path: `${base(p.orderId)}/lines/${encodeURIComponent(lineId)}`});
      if (!r.ok) return stop(openState);
    }
    for (const u of p.updates) {
      const r = await step(`Διόρθωση γραμμής ${u.lineId}`, {method: 'PATCH', path: `${base(p.orderId)}/lines/${encodeURIComponent(u.lineId)}`, body: u.fields});
      if (!r.ok) return stop(openState);
    }
    for (const [i, line] of p.adds.entries()) {
      const r = await step(`Νέα γραμμή ${i + 1}`, {method: 'POST', path: `${base(p.orderId)}/lines`, body: line});
      if (!r.ok) return stop(openState);
    }
    // 5. Νέα οριστικοποίηση.
    if (!p.refinalize) return {ok: true, done: 'PURCHASE_CORRECTION', orderId: p.orderId, steps, reopenVersion,
      state: p.updates.length || p.deletes.length || p.adds.length || p.supplierId ? 'Διορθώθηκε και έμεινε πρόχειρο.' : 'Άνοιξε ως πρόχειρο για έλεγχο (πρωτότυπα και βοηθός διαθέσιμα).'};
    const fin = await step('Οριστικοποίηση', {method: 'PATCH', path: base(p.orderId),
      body: {status: 'FINAL', ...(reopenVersion > 0 ? {expectedReopenVersion: reopenVersion} : {})}});
    if (!fin.ok) return stop('Όλες οι αλλαγές έγιναν, αλλά η οριστικοποίηση απορρίφθηκε· το τιμολόγιο είναι πρόχειρο.');
    if (p.restoreInvoiced) {
      const fv = Number(fin.data?.reopenVersion) || reopenVersion;
      const inv = await step('Επαναφορά σε «Τιμολογημένο»', {method: 'PATCH', path: base(p.orderId),
        body: {status: 'INVOICED', ...(fv > 0 ? {expectedReopenVersion: fv} : {})}});
      if (!inv.ok) return stop('Διορθώθηκε και οριστικοποιήθηκε, αλλά δεν σημειώθηκε ξανά «Τιμολογημένο».');
    }
    const after = await readDetail(grant, ctx, storeId, p.orderId);
    const s = after.ok ? summarizeOrder(after.data) : null;
    return {ok: true, done: 'PURCHASE_CORRECTION', orderId: p.orderId, steps,
      state: s ? `${s.status}${s.awaitingInvoice ? ' (σε αναμονή τιμολόγησης)' : ''}` : 'FINAL',
      ...(s ? {totalsAfter: s.totals, warnings: s.warnings} : {})};
  },
};
