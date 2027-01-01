import {fail} from './errors.js';
import {MODULE_INACTIVE_REASON, claudeEnabledFor} from './module-gate.js';
import {TOOL_PERMISSIONS, permissionReason} from './store-controls.js';
import {purchaseFixConfirm} from './purchase-fix-tools.js';
import {productConfirm} from './product-tools.js';
import {mydataPrefillConfirm} from './mydata-prefill-tools.js';
import {priceCheckerConfirm, shelfLabelConfirm} from './price-checker-tools.js';
import {invoicePassConfirm} from './invoice-pass-tools.js';
import {athensDay} from './cash-tools.js';
import {duplicateConfirm} from './duplicate-tools.js';
import {archiveConfirm} from './archive-tools.js';
import {posButtonConfirm} from './pos-button-tools.js';
import {scheduleConfirm} from './schedule-tools.js';
import {storeChatConfirm} from './store-chat-tools.js';
import {supplierConfirm} from './supplier-tools.js';
import {supplierReconciliationConfirm} from './supplier-reconciliation-tools.js';
import {productUpdateConfirm, productCardConfirm} from './product-update-tools.js';
import {companionConfirm} from './category-companion-tools.js';
import {categoryLayoutConfirm} from './category-layout-tools.js';
import {productsFromDraftsConfirm} from './products-from-drafts-tools.js';
import {mappingConfirm} from './mapping-tools.js';
import {coffeeRecipeConfirm} from './coffee-recipe-tools.js';
import {lineCardConfirm} from './line-card-tools.js';
import {promotionConfirm} from './promotion-tools.js';

const ID = /^[A-Za-z0-9_-]{1,180}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const money = v => Math.round(v * 100) / 100;
const num = (v, {min = 0, max = 1_000_000, positive = false} = {}) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (positive && v <= 0)) fail('MWS_INVALID_ARGUMENTS', 422);
  return v;
};
const str = (v, {max = 180, pattern, required = false} = {}) => {
  if (v === undefined || v === null || v === '') {if (required) fail('MWS_INVALID_ARGUMENTS', 422); return undefined;}
  if (typeof v !== 'string' || v.length > max || (pattern && !pattern.test(v))) fail('MWS_INVALID_ARGUMENTS', 422);
  return v.trim();
};
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const failure = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Δεν έχεις δικαίωμα για αυτή την ενέργεια σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});

async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}

const lineSchema = {type: 'object', additionalProperties: false, required: ['description', 'quantity', 'unitCost'], properties: {
  productId: {type: 'string', description: 'Από το mws_find_products. Υποχρεωτικό για Προσωπικό.'},
  description: {type: 'string', maxLength: 250}, supplierCode: {type: 'string', maxLength: 100},
  quantity: {type: 'number', exclusiveMinimum: 0}, unitCost: {type: 'number', minimum: 0, description: 'Τιμή μονάδας χωρίς ΦΠΑ, πριν από εκπτώσεις'},
  discount1: {type: 'number', minimum: -100, maximum: 100, description: 'Έκπτωση %'}, vatRate: {type: 'number', minimum: 0, maximum: 100},
  invoiceUnit: {type: 'string', enum: ['PIECE', 'PACKAGE']}, stockUnitsPerInvoiceUnit: {type: 'number', minimum: 1},
  printedUnit: {type: 'string', maxLength: 20, description: 'Η μονάδα όπως είναι τυπωμένη (π.χ. ΤΜΧ, ΤΕΜ, ΚΙΒ, ΣΥΣΚ)· μετατρέπεται σε invoiceUnit'},
  printedLineTotal: {type: 'number', minimum: 0, description: 'Αξία γραμμής όπως είναι τυπωμένη· για έλεγχο ποσότητας/τιμής'}}};

// Λίστα ιδιοκτήτη §9: τυπωμένες μονάδες → μονάδα τιμολογίου.
const PIECE_UNITS = new Set(['ΤΜΧ', 'ΤΕΜ', 'ΤΕΜΑΧΙΟ', 'ΤΕΜΑΧΙΑ', 'TMX', 'TEM', 'PCS', 'PC', 'Τ', 'ΤΜ', 'ΜΟΝ', 'ΤΕΜ.']);
const PACKAGE_UNITS = new Set(['ΚΙΒ', 'ΚΙΒΩΤΙΟ', 'ΣΥΣΚ', 'ΣΥΣΚΕΥΑΣΙΑ', 'ΚΙΒΩΤ', 'ΚΒ', 'ΚΟΥΤΙ', 'ΚΤ', 'ΠΑΚ', 'ΠΑΚΕΤΟ', 'ΔΕΜΑ', 'BOX', 'PKG', 'CTN']);
export function unitFromPrinted(label) {
  const u = String(label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[\s.]/g, '');
  if (PIECE_UNITS.has(u)) return 'PIECE';
  if (PACKAGE_UNITS.has(u)) return 'PACKAGE';
  return null;
}

function readLine(line) {
  only(line, ['productId', 'description', 'supplierCode', 'quantity', 'unitCost', 'discount1', 'vatRate', 'invoiceUnit', 'stockUnitsPerInvoiceUnit', 'printedUnit', 'printedLineTotal']);
  const out = {description: str(line.description, {max: 250, required: true}), quantity: num(line.quantity, {positive: true}),
    unitCost: num(line.unitCost)};
  const productId = str(line.productId, {pattern: ID}); if (productId) out.productId = productId;
  const code = str(line.supplierCode, {max: 100}); if (code) out.supplierCode = code;
  if (line.discount1 !== undefined) out.discount1 = num(line.discount1, {min: -100, max: 100});
  if (line.vatRate !== undefined) out.vatRate = num(line.vatRate, {max: 100});
  if (line.invoiceUnit !== undefined) {if (!['PIECE', 'PACKAGE'].includes(line.invoiceUnit)) fail('MWS_INVALID_ARGUMENTS', 422); out.invoiceUnit = line.invoiceUnit;}
  if (line.stockUnitsPerInvoiceUnit !== undefined) out.stockUnitsPerInvoiceUnit = num(line.stockUnitsPerInvoiceUnit, {min: 1, max: 100000});
  const printedUnit = str(line.printedUnit, {max: 20});
  if (printedUnit && !out.invoiceUnit) {const u = unitFromPrinted(printedUnit); if (u) out.invoiceUnit = u;}
  // Βοηθητικά πεδία ελέγχου: δεν στέλνονται στο MyWorkStation.
  Object.defineProperty(out, 'check', {enumerable: false, value: {printedUnit: printedUnit || null,
    printedLineTotal: line.printedLineTotal === undefined ? undefined : num(line.printedLineTotal, {max: 1e9})}});
  return out;
}

const REVIEW_DECISIONS = {ACCEPTED: {native: 'REVIEWED_NO_CHANGE', label: 'Ελέγχθηκε — αποδεκτό χωρίς αλλαγή'},
  COUNTING_ERROR: {native: 'EXPLANATION', label: 'Λάθος μέτρησης / εξήγηση διαφοράς'},
  CHARGE_OPERATOR: {native: 'CONFIRMED_SHORTAGE', label: 'Επιβεβαιωμένο έλλειμμα — χρέωση χειριστή'}};

const METHODS = {CASH_SHIFT: 'Μετρητά βάρδιας', CORPORATE_CARD: 'Εταιρική κάρτα', BANK_TRANSFER: 'Τραπεζική μεταφορά (καταγραφή)', EMPLOYEE_REIMBURSEMENT: 'Απόδοση σε εργαζόμενο'};

// Πληρωμή με σημερινή ημερομηνία (ώρα Ελλάδας) → η πραγματική ώρα εκτέλεσης· παλαιότερη/μελλοντική
// ημερομηνία → μεσημέρι εκείνης της μέρας. (21/12/2026: πληρωμή 06:18 φαινόταν 12:00.)
export function paymentTime(paidAt, now = new Date()) {
  const day = String(paidAt).slice(0, 10);
  return day === athensDay(now) ? now.toISOString() : `${day}T12:00:00+02:00`;
}

export const writeTools = [
  {name: 'mws_find_supplier', title: 'Εύρεση προμηθευτή με ΑΦΜ', readOnly: true,
    description: 'Βρίσκει υπάρχοντα προμηθευτή της εταιρείας με το 9ψήφιο ΑΦΜ (μόνο τοπικά στο MyWorkStation).',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'taxId'],
      properties: {storeId: {type: 'string'}, taxId: {type: 'string', pattern: '^\\d{9}$'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'taxId']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), taxId = str(args.taxId, {pattern: /^\d{9}$/, required: true});
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/vat-lookup', query: {storeId, taxId, localOnly: '1'}});
      if (!r.ok) return failure(r);
      const s = r.data?.existingSupplier;
      return {ok: true, found: Boolean(s), supplier: s ? {supplierId: s.id, name: s.name, taxId: s.taxId || taxId} : null};
    }},
  {name: 'mws_find_products', title: 'Αναζήτηση ειδών', readOnly: true,
    description: 'Αναζητά ενεργά είδη του καταστήματος με όνομα, κωδικό ή barcode, με σελίδες (page). Με supplierId + supplierCode βρίσκει το είδος από τη μόνιμη αντιστοίχιση κωδικού προμηθευτή (ή barcode).',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'],
      properties: {storeId: {type: 'string'}, q: {type: 'string', minLength: 2, maxLength: 120}, page: {type: 'integer', minimum: 1, maximum: 200},
        pageSize: {type: 'integer', minimum: 1, maximum: 100}, supplierId: {type: 'string'}, supplierCode: {type: 'string', maxLength: 120}, barcode: {type: 'string', maxLength: 120}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'q', 'page', 'pageSize', 'supplierId', 'supplierCode', 'barcode']);
      const storeId = str(args.storeId, {pattern: ID, required: true});
      if (args.supplierCode !== undefined || (args.supplierId !== undefined && args.barcode !== undefined)) {
        const supplierId = str(args.supplierId, {pattern: ID, required: true});
        const r = await storeCall(grant, ctx, storeId, {method: 'POST', path: '/api/commerce/supplier-item-mappings/resolve',
          body: {supplierId, items: [{supplierItemCode: str(args.supplierCode, {max: 120}) || null, barcode: str(args.barcode, {max: 120}) || null}]}});
        if (!r.ok) return failure(r);
        const m = r.data?.results?.[0]?.match;
        return {ok: true, matched: Boolean(m), via: m?.matchType ?? null, item: m ? {productId: m.productId, name: m.productName, sku: m.sku ?? null,
          unitsPerPackage: m.unitsPerPackage == null ? null : Number(m.unitsPerPackage), lastUnitCost: m.lastUnitCost == null ? null : Number(m.lastUnitCost)} : null};
      }
      // 21/12 LAB: σκέτο barcode (χωρίς προμηθευτή) = αναζήτηση με αυτό, όχι σφάλμα.
      const q = str(args.q ?? args.barcode, {max: 120, required: true});
      if (q.length < 2) fail('MWS_INVALID_ARGUMENTS', 422);
      const page = args.page === undefined ? 1 : args.page, pageSize = args.pageSize === undefined ? 25 : args.pageSize;
      if (!Number.isInteger(page) || page < 1 || page > 200 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/inventory-archive', query: {storeId, q, status: 'ACTIVE', page: String(page), pageSize: String(pageSize)}});
      if (!r.ok) return failure(r);
      const items = (r.data?.items || []).slice(0, pageSize).map(p => ({productId: p.productId || p.id, name: p.name, sku: p.sku ?? null,
        barcode: p.barcode ?? null, vatRate: p.vatRate ?? null, lastPurchasePrice: p.lastPurchasePrice ?? null, salePrice: p.salePrice ?? null}));
      const total = Number(r.data?.total ?? items.length);
      return {ok: true, total, page, pageSize, hasMore: page * pageSize < total, items};
    }},
  {name: 'mws_supplier_mappings', title: 'Αντιστοιχίσεις κωδικών προμηθευτή', readOnly: true,
    description: 'Οι μόνιμες αντιστοιχίσεις κωδικός προμηθευτή → είδος (με τεμάχια ανά μονάδα τιμολογίου) ενός προμηθευτή, ώστε τα επόμενα τιμολόγια να έρχονται έτοιμα.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'supplierId'], properties: {storeId: {type: 'string'}, supplierId: {type: 'string'},
      q: {type: 'string', maxLength: 120, description: 'Φίλτρο κωδικού/περιγραφής/είδους'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'supplierId', 'q']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), supplierId = str(args.supplierId, {pattern: ID, required: true});
      const q = (str(args.q, {max: 120}) || '').toLowerCase();
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/commerce/supplier-item-mappings', query: {supplierId}, maxBytes: 4 << 20});
      if (!r.ok) return failure(r);
      const rows = (Array.isArray(r.data) ? r.data : []).filter(m => !q || [m.supplierItemCode, m.lastDescription, m.productName].some(v => String(v || '').toLowerCase().includes(q)));
      return {ok: true, supplierId, total: rows.length, truncated: rows.length > 300, items: rows.slice(0, 300).map(m => ({supplierCode: m.supplierItemCode, barcode: m.supplierBarcode ?? null,
        productId: m.productId, product: m.productName, sku: m.sku ?? null, unitsPerPackage: m.unitsPerPackage == null ? null : Number(m.unitsPerPackage),
        lastDescription: m.lastDescription ?? null, lastUnitCost: m.lastUnitCost == null ? null : Number(m.lastUnitCost), usageCount: Number(m.usageCount || 0), confirmed: Boolean(m.confirmedAt)}))};
    }},
  {name: 'mws_supplier_open_invoices', title: 'Ανοιχτά τιμολόγια προμηθευτή', readOnly: true,
    description: 'Τα απλήρωτα ή μερικώς πληρωμένα τιμολόγια ενός προμηθευτή στο κατάστημα, για πληρωμή.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'supplierId'],
      properties: {storeId: {type: 'string'}, supplierId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'supplierId']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), supplierId = str(args.supplierId, {pattern: ID, required: true});
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/transactions/stores/${encodeURIComponent(storeId)}/supplier-open-invoices`, query: {supplierId}});
      return r.ok ? {ok: true, ...r.data} : failure(r);
    }},
  {name: 'mws_prepare_purchase_invoice_draft', title: 'Προετοιμασία πρόχειρου τιμολογίου αγοράς', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) πρόχειρο τιμολόγιο αγοράς, π.χ. από φωτογραφία που διάβασες. Επιστρέφει προεπισκόπηση και confirmationId. Δείξε την προεπισκόπηση στον χρήστη και κάλεσε mws_confirm μόνο αφού πει ρητά ναι. Το πρόχειρο δεν αγγίζει απόθεμα· οριστικοποιείται μόνο στο MyWorkStation. Για γραμμή που δεν υπάρχει ως είδος στο κατάστημα (mws_find_products χωρίς αποτέλεσμα), πρότεινε νέα καρτέλα με mws_prepare_new_product και μετά βάλε το productId.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'lines'], properties: {
      storeId: {type: 'string'}, supplierId: {type: 'string', description: 'Από το mws_find_supplier'},
      invoiceNumber: {type: 'string', maxLength: 100}, invoiceDate: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'},
      printedTotal: {type: 'number', minimum: 0, description: 'Πληρωτέο όπως είναι τυπωμένο'},
      lines: {type: 'array', minItems: 1, maxItems: 200, items: lineSchema}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'supplierId', 'invoiceNumber', 'invoiceDate', 'printedTotal', 'lines']);
      const storeId = str(args.storeId, {pattern: ID, required: true});
      if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 200) fail('MWS_INVALID_ARGUMENTS', 422);
      const lines = args.lines.map(readLine);
      if (grant.kind === 'STAFF' && lines.some(l => !l.productId)) return {ok: false, reason: 'Για Προσωπικό κάθε γραμμή χρειάζεται υπάρχον είδος (mws_find_products).'};
      const supplierId = str(args.supplierId, {pattern: ID}), invoiceNumber = str(args.invoiceNumber, {max: 100});
      const invoiceDate = str(args.invoiceDate, {pattern: DATE});
      const printedTotal = args.printedTotal === undefined ? undefined : num(args.printedTotal, {max: 1e9});
      let net = 0, vat = 0;
      const preview = lines.map((l, i) => {
        const value = money(l.quantity * l.unitCost * (1 - (l.discount1 || 0) / 100));
        net += value; vat += value * (l.vatRate || 0) / 100;
        const printed = l.check?.printedLineTotal, gap = printed === undefined ? 0 : money(printed - value);
        return {line: i + 1, description: l.description, productId: l.productId || null, quantity: l.quantity, unitCost: l.unitCost,
          discount1: l.discount1 || 0, vatRate: l.vatRate ?? null, netValue: value,
          ...(l.invoiceUnit ? {invoiceUnit: l.invoiceUnit} : {}), ...(l.check?.printedUnit ? {printedUnit: l.check.printedUnit} : {}),
          ...(l.check?.printedUnit && !unitFromPrinted(l.check.printedUnit) && !l.invoiceUnit ? {unitWarning: `Άγνωστη μονάδα «${l.check.printedUnit}»· όρισε τεμάχιο ή συσκευασία.`} : {}),
          ...(printed !== undefined ? {printedLineTotal: printed} : {}),
          ...(Math.abs(gap) > 0.05 ? {quantityWarning: `Η τυπωμένη αξία (${printed}) διαφέρει από ποσότητα × τιμή (${value}) κατά ${gap}. Έλεγξε την ποσότητα ή τη μονάδα.`} : {})};
      });
      const totals = {net: money(net), vat: money(vat), gross: money(net + vat)};
      const description = ['Από Claude', invoiceDate ? `ημ/νία ${invoiceDate}` : null].filter(Boolean).join(' · ');
      const payload = {header: {storeId, ...(supplierId ? {supplierId} : {}), ...(invoiceNumber ? {invoiceNumber} : {}), description}, lines};
      const c = ctx.confirmations.create(grant, {action: 'PURCHASE_DRAFT', storeId, payload});
      return {ok: true, action: 'Δημιουργία ΠΡΟΧΕΙΡΟΥ τιμολογίου αγοράς (χωρίς απόθεμα, χωρίς οριστικοποίηση)',
        storeId, supplierId: supplierId || null, invoiceNumber: invoiceNumber || null, lines: preview, totals,
        ...(printedTotal !== undefined ? {printedTotal, difference: money(printedTotal - totals.gross),
          warning: Math.abs(printedTotal - totals.gross) > 0.05 ? 'Τα σύνολα δεν συμφωνούν με το τυπωμένο. Έλεγξε τις γραμμές πριν την επιβεβαίωση.' : undefined} : {}),
        unmatchedLines: preview.filter(l => !l.productId).length,
        ...(preview.some(l => l.quantityWarning || l.unitWarning) ? {lineWarnings: preview.filter(l => l.quantityWarning || l.unitWarning).map(l => l.line)} : {}), ...c};
    }},
  {name: 'mws_prepare_supplier_payment', title: 'Προετοιμασία πληρωμής προμηθευτή', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) καταχώρηση πληρωμής προμηθευτή μέσα στο MyWorkStation, με κατανομή σε ανοιχτά τιμολόγια. Δεν κινεί χρήματα σε τράπεζα. Χωρίς αποδεικτικό απαιτείται ρητή αποδοχή της δήλωσης ευθύνης από τον χρήστη (noDocumentAcknowledged). Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'supplierId', 'paymentMethod', 'paidAt', 'allocations', 'noDocumentAcknowledged'], properties: {
      storeId: {type: 'string'}, supplierId: {type: 'string'}, paymentMethod: {type: 'string', enum: Object.keys(METHODS)},
      paidAt: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$'}, note: {type: 'string', maxLength: 300},
      noDocumentAcknowledged: {type: 'boolean', description: 'true μόνο αν ο χρήστης αποδέχτηκε ρητά τη δήλωση ευθύνης χωρίς αποδεικτικό'},
      terminalPos: {type: 'string', maxLength: 120, description: 'Μόνο για CASH_SHIFT όταν υπάρχουν πολλές ανοιχτές βάρδιες: το POS της βάρδιας'},
      allocations: {type: 'array', minItems: 1, maxItems: 80, items: {type: 'object', additionalProperties: false, required: ['purchaseDocumentId', 'amount'],
        properties: {purchaseDocumentId: {type: 'string'}, amount: {type: 'number', exclusiveMinimum: 0}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'supplierId', 'paymentMethod', 'paidAt', 'note', 'noDocumentAcknowledged', 'allocations', 'terminalPos']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), supplierId = str(args.supplierId, {pattern: ID, required: true});
      if (!METHODS[args.paymentMethod]) fail('MWS_INVALID_ARGUMENTS', 422);
      const paidAt = str(args.paidAt, {pattern: DATE, required: true}), note = str(args.note, {max: 300});
      if (args.noDocumentAcknowledged !== true) return {ok: false, reason: 'Χωρίς αποδεικτικό η πληρωμή χρειάζεται ρητή αποδοχή της δήλωσης ευθύνης από τον χρήστη. Για αποδεικτικό χρησιμοποίησε την οθόνη πληρωμών.'};
      if (!Array.isArray(args.allocations) || !args.allocations.length || args.allocations.length > 80) fail('MWS_INVALID_ARGUMENTS', 422);
      const allocations = args.allocations.map(a => {only(a, ['purchaseDocumentId', 'amount']);
        const amount = num(a.amount, {positive: true, max: 999999999});
        if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) fail('MWS_INVALID_ARGUMENTS', 422);
        return {purchaseDocumentId: str(a.purchaseDocumentId, {pattern: ID, required: true}), amount};});
      if (new Set(allocations.map(a => a.purchaseDocumentId)).size !== allocations.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const total = money(allocations.reduce((s, a) => s + a.amount, 0));
      const body = {supplierId, paymentMethod: args.paymentMethod, paidAt: `${paidAt}T12:00:00+02:00`, evidenceMode: 'NO_DOCUMENT',
        noDocumentAcknowledged: true, allocations, ...(note ? {note: `${note} · Από Claude`} : {note: 'Από Claude'})};
      // CASH_SHIFT: the native route takes the payment from the OPEN shift of the request's POS
      // (x-mws-terminal-pos, default MAIN). Resolve that shift here and show it in the preview.
      let shift = null;
      if (args.paymentMethod === 'CASH_SHIFT') {
        const wanted = args.terminalPos === undefined ? null : str(args.terminalPos, {max: 120, pattern: /^[A-Za-z0-9 _.-]{1,120}$/, required: true}).toUpperCase();
        // Οι ανοιχτές βάρδιες όλων των POS: native «reporting-overview» (openSessions από τις 20 πιο πρόσφατες).
        // LAB 21/12: το daily-summary επιστρέφει μόνο ΚΛΕΙΣΤΕΣ βάρδιες, οπότε η ανοιχτή δεν βρισκόταν ποτέ.
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/cash/stores/${encodeURIComponent(storeId)}/reporting-overview`, maxBytes: 4 << 20});
        if (!r.ok) return {ok: false, reason: 'Δεν ήταν δυνατή η ανάγνωση των ανοιχτών βαρδιών.'};
        const open = (r.data?.openSessions || []).filter(x => x.status === 'OPEN' && x.terminalPos)
          .map(x => ({terminalPos: String(x.terminalPos).toUpperCase(), operator: x.openedByName ?? null, openedAt: x.openedAt ?? null, sessionId: x.id}));
        const pick = wanted ? open.filter(x => x.terminalPos === wanted) : open;
        if (!open.length) return {ok: false, reason: 'Δεν υπάρχει ανοιχτή βάρδια στο κατάστημα· η πληρωμή από ταμείο βάρδιας δεν είναι δυνατή.'};
        if (pick.length !== 1) return {ok: false, reason: wanted ? 'Δεν υπάρχει ανοιχτή βάρδια σε αυτό το POS.' : 'Υπάρχουν πολλές ανοιχτές βάρδιες· όρισε terminalPos.',
          openShifts: open.map(({sessionId, ...x}) => x)};
        shift = pick[0];
        const hours = shift.openedAt ? (Date.now() - Date.parse(shift.openedAt)) / 3_600_000 : 0;
        if (hours > 24) shift.warning = `Η βάρδια είναι ανοιχτή ${Math.floor(hours / 24)} ημέρες· έλεγξε ότι είναι η σωστή πριν πεις ναι.`;
      }
      const c = ctx.confirmations.create(grant, {action: 'SUPPLIER_PAYMENT', storeId, payload: body, ...(shift ? {terminalPos: shift.terminalPos} : {})});
      return {ok: true, action: 'Καταχώρηση πληρωμής προμηθευτή στο MyWorkStation (όχι τραπεζική κίνηση)', storeId, supplierId,
        method: METHODS[args.paymentMethod], ...(shift ? {shift: {terminalPos: shift.terminalPos, operator: shift.operator, openedAt: shift.openedAt,
          effect: 'Αφαιρείται από τα μετρητά αυτής της ανοιχτής βάρδιας.', ...(shift.warning ? {warning: shift.warning} : {})}} : {}), paidAt, total, allocations, evidence: 'Χωρίς αποδεικτικό, με δήλωση ευθύνης του χρήστη',
        note: grant.kind === 'STAFF' ? 'Η πληρωμή από Προσωπικό μένει προς έλεγχο ιδιοκτήτη, όπως στην οθόνη.' : undefined, ...c};
    }},
  {name: 'mws_prepare_payment_method_correction', title: 'Προετοιμασία διόρθωσης τρόπου πληρωμής', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) διόρθωση μιας ΥΠΑΡΧΟΥΣΑΣ πληρωμής που καταχωρίστηκε κατά λάθος ως τραπεζική μεταφορά ή εταιρική κάρτα ενώ δόθηκαν μετρητά: η ΙΔΙΑ κίνηση γίνεται «μετρητά από ενεργή βάρδια» (αφαιρείται από τα μετρητά της βάρδιας). Ποσό, τιμολόγιο και τελάρα μένουν ίδια· δεν δημιουργείται δεύτερη πληρωμή. Η βάρδια πρέπει να ήταν ανοιχτή τη στιγμή της πληρωμής· αν έχει κλείσει (μόνο ιδιοκτήτης), ξαναϋπολογίζονται τα αναμενόμενα μετρητά και η διαφορά της. Μόνο ιδιοκτήτης/διαχειριστής/υπεύθυνος. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'transactionId', 'reason'], properties: {
      storeId: {type: 'string'}, transactionId: {type: 'string'},
      sessionId: {type: 'string', description: 'Η βάρδια από την οποία βγήκαν τα μετρητά, όταν υπάρχουν περισσότερες από μία'},
      reason: {type: 'string', minLength: 5, maxLength: 500}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'transactionId', 'sessionId', 'reason']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), transactionId = str(args.transactionId, {pattern: ID, required: true});
      const reason = str(args.reason, {max: 500, required: true}); if (reason.length < 5) fail('MWS_INVALID_ARGUMENTS', 422);
      const wanted = args.sessionId === undefined ? null : str(args.sessionId, {pattern: ID, required: true});
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τη διόρθωση τρόπου πληρωμής κάνει μόνο ιδιοκτήτης, διαχειριστής ή υπεύθυνος.'};
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/transactions/stores/${encodeURIComponent(storeId)}/payments/${encodeURIComponent(transactionId)}/method-correction-context`});
      if (!r.ok) return failure(r);
      const c0 = r.data || {};
      if (!c0.correctable) return {ok: false, reason: c0.reason || 'Η πληρωμή δεν μπορεί να διορθωθεί.'};
      const shifts = c0.shifts || c0.openShifts || [], pick = wanted ? shifts.filter(x => x.sessionId === wanted) : shifts;
      if (pick.length !== 1) return {ok: false, reason: wanted ? 'Η βάρδια δεν ήταν ανοιχτή τη στιγμή της πληρωμής.' : 'Υπάρχουν περισσότερες βάρδιες· όρισε sessionId.', shifts};
      const shift = pick[0];
      const c = ctx.confirmations.create(grant, {action: 'PAYMENT_METHOD_CORRECTION', storeId, payload: {transactionId,
        body: {paymentMethod: 'CASH_SHIFT', sessionId: shift.sessionId, expectedPaymentMethod: c0.paymentMethod, reason: `${reason} · Από Claude`}}});
      return {ok: true, action: 'Διόρθωση τρόπου πληρωμής (ίδια κίνηση, όχι νέα πληρωμή)', storeId, transactionId,
        payment: {supplier: c0.supplierName, invoice: c0.invoiceDocumentNumber, amount: money(c0.amount), packagingOffset: c0.returnablePackagingOffset ? money(c0.returnablePackagingOffset) : undefined, recordedBy: c0.actorName, at: c0.occurredAt},
        from: METHODS[c0.paymentMethod] || c0.paymentMethod, to: METHODS.CASH_SHIFT,
        shift: {terminalPos: shift.terminalPos, operator: shift.openedByName, status: shift.status, openedAt: shift.openedAt, closedAt: shift.closedAt,
          effect: shift.status === 'CLOSED' ? `Κλειστή βάρδια: τα αναμενόμενα μετρητά μειώνονται κατά ${money(c0.amount)} € και η διαφορά κλεισίματος ξαναϋπολογίζεται· τα μετρημένα μετρητά δεν αλλάζουν.` : `Αφαιρούνται ${money(c0.amount)} € από τα μετρητά αυτής της ανοιχτής βάρδιας.`}, reason, ...c};
    }},
  {name: 'mws_prepare_closed_shift_credit', title: 'Προετοιμασία πιστωτικού σε κλειστή βάρδια', readOnly: true,
    description: 'Χωρίς creditDocumentId: λίστα ανοιχτών πιστωτικών προμηθευτή που μπορούν να συμψηφιστούν με πληρωμή μετρητών ΚΛΕΙΣΤΗΣ βάρδιας. Με creditDocumentId: ετοιμάζει (ΔΕΝ εκτελεί) τον συμψηφισμό πάνω στην αρχική πληρωμή, όταν ο πωλητής πήρε λιγότερα μετρητά αλλά το πιστωτικό δεν πέρασε πριν κλείσει η βάρδια. Τα μετρημένα μετρητά δεν αλλάζουν· ξαναϋπολογίζονται έξοδα, αναμενόμενα και διαφορά. Μόνο ιδιοκτήτης/διαχειριστής εταιρείας. Επιβεβαίωσε με τον χρήστη πόσα μετρητά δόθηκαν, δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {
      storeId: {type: 'string'}, creditDocumentId: {type: 'string'},
      invoicePaymentId: {type: 'string', description: 'Η αρχική πληρωμή, όταν ταιριάζουν περισσότερες από μία'},
      days: {type: 'integer', minimum: 1, maximum: 62}, reason: {type: 'string', minLength: 5, maxLength: 500, description: 'Υποχρεωτικό με creditDocumentId'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'creditDocumentId', 'invoicePaymentId', 'days', 'reason']);
      const storeId = str(args.storeId, {pattern: ID, required: true});
      const creditId = args.creditDocumentId === undefined ? null : str(args.creditDocumentId, {pattern: ID, required: true});
      const paymentId = args.invoicePaymentId === undefined ? null : str(args.invoicePaymentId, {pattern: ID, required: true});
      const reason = creditId ? str(args.reason, {max: 500, required: true}) : null; if (creditId && reason.length < 5) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.days !== undefined && !(Number.isInteger(args.days) && args.days >= 1 && args.days <= 62)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Πιστωτικό σε κλειστή βάρδια περνάει μόνο ο ιδιοκτήτης.'};
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: `/api/transactions/stores/${encodeURIComponent(storeId)}/closed-shift-credits`,
        query: {days: String(args.days || 31), ...(creditId ? {creditDocumentId: creditId} : {})}});
      if (!r.ok) return failure(r);
      const view = x => ({creditDocumentId: x.creditDocumentId, invoicePaymentId: x.invoicePaymentId, supplier: x.supplierName, credit: {number: x.creditNumber, amount: money(x.creditAmount)},
        payment: {invoice: x.invoiceNumber, amount: money(x.paymentAmount), empties: money(x.empties), at: x.occurredAt, recordedBy: x.actorName},
        cashToSupplier: {before: money(x.paymentAmount - x.appliedAmount), after: money(x.netCash)},
        shift: {terminalPos: x.shift.terminalPos, operator: x.shift.openedByName, closedAt: x.shift.closedAt, varianceBefore: money(x.shift.varianceBefore), varianceAfter: money(x.shift.varianceAfter)},
        ...(x.warning ? {warning: x.warning} : {})});
      const all = r.data?.items || [];
      if (!creditId) return {ok: true, storeId, items: all.map(view)};
      const pick = paymentId ? all.filter(x => x.invoicePaymentId === paymentId) : all;
      if (pick.length !== 1) return {ok: false, reason: pick.length ? 'Ταιριάζουν περισσότερες πληρωμές· όρισε invoicePaymentId.' : 'Δεν βρέθηκε πληρωμή μετρητών κλειστής βάρδιας που να ταιριάζει με αυτό το πιστωτικό.', items: pick.map(view)};
      const x = pick[0];
      const c = ctx.confirmations.create(grant, {action: 'CLOSED_SHIFT_CREDIT', storeId, payload: {supplierId: x.supplierId, creditDocumentId: x.creditDocumentId, invoicePaymentId: x.invoicePaymentId, sessionId: x.shift.sessionId,
        expectedCreditAmount: x.creditAmount, expectedCreditUpdatedAt: x.creditUpdatedAt, expectedCreditVersion: x.creditVersion, expectedPaymentAmount: x.paymentAmount, expectedAppliedAmount: x.appliedAmount,
        expectedVariance: x.shift.varianceBefore, reason: `${reason} · Από Claude`}});
      return {ok: true, action: 'Συμψηφισμός πιστωτικού σε κλειστή βάρδια', storeId, ...view(x), effect: 'Τα μετρημένα μετρητά δεν αλλάζουν. Το πιστωτικό σημειώνεται ως χρησιμοποιημένο.', reason, ...c};
    }},
  {name: 'mws_prepare_cash_review', title: 'Προετοιμασία απόφασης ελέγχου βάρδιας', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) την απόφαση ελέγχου ταμείου για μία κλειστή βάρδια: ACCEPTED (ελέγχθηκε, χωρίς αλλαγή), COUNTING_ERROR (λάθος μέτρησης/εξήγηση με ποσό), CHARGE_OPERATOR (επιβεβαιωμένο έλλειμμα, χρέωση χειριστή, μόνο σε βάρδια με έλλειμμα). sessionId από mws_cash_shifts/mws_cash_reconciliation. Σημείωση τουλάχιστον 5 χαρακτήρων. Δείξε την προεπισκόπηση και κάλεσε mws_confirm μόνο μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'sessionId', 'decision', 'note'], properties: {
      storeId: {type: 'string'}, sessionId: {type: 'string'}, decision: {type: 'string', enum: Object.keys(REVIEW_DECISIONS)},
      amount: {type: 'number', minimum: 0, description: 'Υποχρεωτικό >0 για COUNTING_ERROR· για CHARGE_OPERATOR το ποσό χρέωσης'},
      note: {type: 'string', minLength: 5, maxLength: 1000}, operator: {type: 'string', maxLength: 120, description: 'Χειριστής βάρδιας, μόνο για την προεπισκόπηση'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'sessionId', 'decision', 'amount', 'note', 'operator']);
      const storeId = str(args.storeId, {pattern: ID, required: true}), sessionId = str(args.sessionId, {pattern: ID, required: true});
      const d = REVIEW_DECISIONS[args.decision]; if (!d) fail('MWS_INVALID_ARGUMENTS', 422);
      const note = str(args.note, {max: 1000, required: true}); if (note.length < 5) fail('MWS_INVALID_ARGUMENTS', 422);
      const amount = args.amount === undefined ? 0 : num(args.amount, {max: 999999999});
      if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.decision === 'COUNTING_ERROR' && amount <= 0) return {ok: false, reason: 'Για λάθος μέτρησης χρειάζεται θετικό ποσό εξήγησης.'};
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Η απόφαση ελέγχου βάρδιας καταχωρείται μόνο από Ιδιοκτήτη ή Διαχειριστή.'};
      const c = ctx.confirmations.create(grant, {action: 'CASH_REVIEW', storeId, payload: {sessionId, body: {decision: d.native, amount, note: `${note} · Από Claude`}}});
      return {ok: true, action: 'Καταχώρηση απόφασης ελέγχου βάρδιας', storeId, sessionId, operator: str(args.operator, {max: 120}) || null,
        decision: d.label, amount: money(amount), note, ...c};
    }},
  {name: 'mws_prepare_report_email', title: 'Προετοιμασία αποστολής αναφοράς με email', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ στέλνει) αναφορά PDF με email προς τους παραλήπτες αναφορών που έχει καταχωρήσει ο Ιδιοκτήτης για ΑΥΤΟ το κατάστημα (εκτός όσων έχουν ανακαλέσει· κάθε παραλήπτης λαμβάνει μόνο τα καταστήματά του). Για πολλά καταστήματα, ξεχωριστή αναφορά ανά κατάστημα. Γράψε εσύ τίτλο και ενότητες από τα αποτελέσματα των εργαλείων. Επιστρέφει λίστα παραληπτών και confirmationId· δείξε τη λίστα και κάλεσε mws_confirm όταν ο χρήστης πει «στείλε». Κάθε παραλήπτης λαμβάνει ξεχωριστό email.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'subject', 'title', 'sections'], properties: {
      storeId: {type: 'string'}, subject: {type: 'string', maxLength: 200}, title: {type: 'string', maxLength: 200},
      message: {type: 'string', maxLength: 2000, description: 'Σύντομο κείμενο του email'},
      sections: {type: 'array', minItems: 1, maxItems: 40, items: {type: 'object', additionalProperties: false, required: ['text'],
        properties: {heading: {type: 'string', maxLength: 200}, text: {type: 'string', maxLength: 8000}}}},
      only: {type: 'array', maxItems: 100, items: {type: 'string'}, description: 'Προαιρετικά: μόνο αυτοί από τους καταχωρημένους'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'subject', 'title', 'message', 'sections', 'only']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Αναφορές με email στέλνει μόνο ο Ιδιοκτήτης ή ο Super Admin.'};
      if (!ctx.reportMail) fail('MWS_SMTP_NOT_CONFIGURED', 503);
      const storeId = str(args.storeId, {pattern: ID, required: true}), subject = str(args.subject, {max: 200, required: true}), title = str(args.title, {max: 200, required: true});
      const message = str(args.message, {max: 2000});
      if (!Array.isArray(args.sections) || !args.sections.length || args.sections.length > 40) fail('MWS_INVALID_ARGUMENTS', 422);
      const sections = args.sections.map(x => {only(x, ['heading', 'text']); return {heading: str(x.heading, {max: 200}) || null, text: str(x.text, {max: 8000, required: true})};});
      if (sections.reduce((n, x) => n + x.text.length, 0) > 60000) fail('MWS_INVALID_ARGUMENTS', 422);
      const scope = await ctx.reportMail.scope(grant, storeId);
      let recipients = await ctx.reportMail.recipients(scope);
      if (args.only !== undefined) {
        if (!Array.isArray(args.only)) fail('MWS_INVALID_ARGUMENTS', 422);
        const wanted = new Set(args.only.map(e => String(e).trim().toLowerCase()));
        const unknown = [...wanted].filter(e => !recipients.some(r => r.email === e));
        if (unknown.length) return {ok: false, reason: 'Μόνο καταχωρημένοι παραλήπτες αναφορών επιτρέπονται.', notRegistered: unknown};
        recipients = recipients.filter(r => wanted.has(r.email));
      }
      if (!recipients.length) return {ok: false, reason: 'Δεν υπάρχουν καταχωρημένοι παραλήπτες αναφορών για αυτό το κατάστημα.'};
      const c = ctx.confirmations.create(grant, {action: 'REPORT_EMAIL', storeId, payload: {scope, subject, title, message, sections, recipients: recipients.map(r => r.email)}});
      return {ok: true, action: 'Αποστολή αναφοράς PDF με email', subject, title, sections: sections.length, store: scope.storeName,
        recipients: recipients.map(r => ({email: r.email, verified: r.verified})), ...c};
    }},
  {name: 'mws_confirm', title: 'Επιβεβαίωση καταχώρησης', readOnly: false, destructive: true,
    description: 'Εκτελεί ΜΙΑ ενέργεια που ετοιμάστηκε με mws_prepare_*, μόνο αφού ο χρήστης είδε την προεπισκόπηση και είπε ρητά ναι. Επανάληψη με το ίδιο confirmationId δεν δημιουργεί δεύτερη εγγραφή.',
    inputSchema: {type: 'object', additionalProperties: false, properties: {confirmationId: {type: 'string'},
      confirmationIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}, description: 'Πολλές προετοιμασίες με μία έγκριση· εκτελούνται με τη σειρά, μία φορά η καθεμία'}}},
    async run(grant, args, ctx) {
      only(args, ['confirmationId', 'confirmationIds']);
      if ((args.confirmationId === undefined) === (args.confirmationIds === undefined)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.confirmationIds !== undefined) {
        if (!Array.isArray(args.confirmationIds) || !args.confirmationIds.length || args.confirmationIds.length > 50 || new Set(args.confirmationIds).size !== args.confirmationIds.length) fail('MWS_INVALID_ARGUMENTS', 422);
        const results = [];
        for (const id of args.confirmationIds) {
          try {results.push({confirmationId: id, ...(await this.run(grant, {confirmationId: id}, ctx))});}
          catch (e) {results.push({confirmationId: id, ok: false, error: e?.code || 'MWS_FAILED'});}
        }
        return {ok: results.every(r => r.ok !== false), done: results.filter(r => r.ok !== false).length, failed: results.filter(r => r.ok === false).length, results};
      }
      return ctx.confirmations.run(grant, args.confirmationId, async item => {
        const note = (outcome, code) => ctx.usage && grant.kind !== 'SUPER_ADMIN' ? ctx.usage.record({grant, event: 'ACTION', tool: item.tool, permission: TOOL_PERMISSIONS[item.tool] ?? null,
          storeIds: item.stores || (item.storeId ? [item.storeId] : []), outcome, code: code ?? null, details: {action: item.action}}) : undefined;
        // Το module ή ο διακόπτης μπορεί να έκλεισε μετά την προετοιμασία.
        const stores = item.stores?.length ? item.stores : item.storeId ? [item.storeId] : [];
        if (stores.length) {const on = await claudeEnabledFor(grant, ctx, stores);
          if (on && stores.some(id => !on.has(id))) {await note('DENIED', 'MWS_MODULE_NOT_ACTIVE'); return {ok: false, code: 'MWS_MODULE_NOT_ACTIVE', reason: MODULE_INACTIVE_REASON};}
          if (ctx.controls && grant.kind !== 'SUPER_ADMIN') {
            const permission = TOOL_PERMISSIONS[item.tool], allowed = await ctx.controls.permissions(stores);
            if (!permission || stores.some(id => !allowed.get(id)?.has(permission))) {await note('DENIED', 'MWS_NOT_PERMITTED'); return {ok: false, code: 'MWS_NOT_PERMITTED', permission, reason: permissionReason(permission)};}
          }}
        const perform = async () => {
        if (item.action === 'PURCHASE_DRAFT') {
          const head = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/purchase-orders', body: item.payload.header});
          if (!head.ok || typeof head.data?.id !== 'string') return failure(head);
          const orderId = head.data.id, failed = [];
          for (const [i, line] of item.payload.lines.entries()) {
            const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/purchase-orders/${encodeURIComponent(orderId)}/lines`, body: line});
            if (!r.ok) failed.push({line: i + 1, description: line.description, reason: r.message || failure(r).reason});
          }
          return {ok: true, created: 'PURCHASE_DRAFT', orderId, status: 'NEW', linesAdded: item.payload.lines.length - failed.length, failedLines: failed,
            next: 'Άνοιξε το πρόχειρο στο MyWorkStation (Τιμολόγια αγορών), έλεγξε γραμμές και σύνολα και οριστικοποίησε από εκεί.'};
        }
        if (item.action === 'SUPPLIER_PAYMENT') {
          const r = await storeCall(grant, ctx, item.storeId, {method: 'POST',
            path: `/api/transactions/stores/${encodeURIComponent(item.storeId)}/supplier-settlements`, body: {...item.payload, paidAt: paymentTime(item.payload.paidAt), idempotencyKey: item.idempotencyKey},
            ...(item.terminalPos ? {terminalPos: item.terminalPos} : {})});
          return r.ok ? {ok: true, created: 'SUPPLIER_PAYMENT', result: r.data} : failure(r);
        }
        if (item.action === 'PAYMENT_METHOD_CORRECTION') {
          const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/transactions/stores/${encodeURIComponent(item.storeId)}/payments/${encodeURIComponent(item.payload.transactionId)}/correct-method`,
            body: {...item.payload.body, idempotencyKey: item.idempotencyKey}});
          return r.ok ? {ok: true, done: 'PAYMENT_METHOD_CORRECTION', result: r.data} : failure(r);
        }
        if (item.action === 'CLOSED_SHIFT_CREDIT') {
          const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/transactions/stores/${encodeURIComponent(item.storeId)}/closed-shift-credits`,
            body: {...item.payload, idempotencyKey: item.idempotencyKey}});
          return r.ok ? {ok: true, done: 'CLOSED_SHIFT_CREDIT', result: r.data} : failure(r);
        }
        if (item.action === 'CASH_REVIEW') {
          const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/cash/sessions/${encodeURIComponent(item.payload.sessionId)}/reviews`, body: item.payload.body});
          return r.ok ? {ok: true, created: 'CASH_REVIEW', reviewId: r.data?.id ?? null, decision: r.data?.decision ?? item.payload.body.decision, amount: r.data?.amount ?? null} : failure(r);
        }
        if (item.action === 'REPORT_EMAIL') {
          const {scope, subject, title, message, sections, recipients} = item.payload;
          const generatedAt = new Intl.DateTimeFormat('el-GR', {timeZone: 'Europe/Athens', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23'}).format(new Date());
          const pdf = await ctx.reportMail.pdf({title, storeName: scope.storeName, generatedAt, sections});
          const text = `${message ? message + '\n\n' : ''}${title}\nΗ αναφορά επισυνάπτεται σε PDF.\n\n— MyWorkStation`;
          const results = [];
          for (const to of recipients) {
            try {const r = await ctx.reportMail.send({companyId: scope.companyId, storeId: scope.storeId, to, subject, text, pdf, filename: 'MyWorkStation-anafora.pdf'});
              results.push({to, sent: r.accepted.includes(to), rejected: r.rejected.includes(to)});}
            catch {results.push({to, sent: false, error: 'Η αποστολή απέτυχε.'});}
          }
          console.info(JSON.stringify({event: 'CLAUDE_REPORT_EMAIL', userId: grant.identity.userId, kind: grant.kind, companyId: scope.companyId, storeId: scope.storeId,
            recipients: recipients.length, sent: results.filter(r => r.sent).length, at: new Date().toISOString()}));
          return {ok: results.some(r => r.sent), created: 'REPORT_EMAIL', sent: results.filter(r => r.sent).length, failed: results.filter(r => !r.sent).length, results};
        }
        if (Object.hasOwn(purchaseFixConfirm, item.action)) return purchaseFixConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(productConfirm, item.action)) return productConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(mydataPrefillConfirm, item.action)) return mydataPrefillConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(priceCheckerConfirm, item.action)) return priceCheckerConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(invoicePassConfirm, item.action)) return invoicePassConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(shelfLabelConfirm, item.action)) return shelfLabelConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(duplicateConfirm, item.action)) return duplicateConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(archiveConfirm, item.action)) return archiveConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(posButtonConfirm, item.action)) return posButtonConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(scheduleConfirm, item.action)) return scheduleConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(storeChatConfirm, item.action)) return storeChatConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(supplierConfirm, item.action)) return supplierConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(productUpdateConfirm, item.action)) return productUpdateConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(productCardConfirm, item.action)) return productCardConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(companionConfirm, item.action)) return companionConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(productsFromDraftsConfirm, item.action)) return productsFromDraftsConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(categoryLayoutConfirm, item.action)) return categoryLayoutConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(lineCardConfirm, item.action)) return lineCardConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(coffeeRecipeConfirm, item.action)) return coffeeRecipeConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(mappingConfirm, item.action)) return mappingConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(promotionConfirm, item.action)) return promotionConfirm[item.action](grant, ctx, item);
        if (Object.hasOwn(supplierReconciliationConfirm, item.action)) return supplierReconciliationConfirm[item.action](grant, ctx, item);
        fail('MWS_UNKNOWN_TOOL', 404);
        };
        try {
          const result = await perform();
          await note(result?.ok === false ? 'FAILED' : 'OK', result?.ok === false ? result.code : null);
          return result;
        } catch (error) {await note('FAILED', typeof error?.code === 'string' ? error.code.slice(0, 60) : null); throw error;}
      });
    }},
];
