import {fail} from './errors.js';

// Αίτημα ιδιοκτήτη 21/12/2026: διαχείριση Price Checker μέσω Claude, με τις native διαδρομές /api/price-checker
// (ίδιοι κανόνες με το BackOffice: Ιδιοκτήτης/Διαχειριστής/Υπεύθυνος του καταστήματος, ενεργό module PRICE_CHECKER,
// όχι Προσωπικό/POS). Οι τιμές των ειδών αλλάζουν με mws_prepare_product_update· εδώ: συσκευές, έλεγχος τιμής,
// καρτελάκια ραφιού, αναφορά. Κάθε αλλαγή: prepare → προεπισκόπηση → ρητό ναι → mws_confirm.
const ID = /^[A-Za-z0-9_-]{1,180}$/, BARCODE = /^\d{6,18}$/;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const sid = v => {if (typeof v !== 'string' || !ID.test(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const eur = cents => cents == null ? null : Math.round(cents) / 100;
async function call(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const base = storeId => `/api/price-checker/stores/${encodeURIComponent(storeId)}`;
const refusal = r => ({ok: false, status: r.status, reason: r.status === 403
  ? 'Το Price Checker διαχειρίζεται ο Ιδιοκτήτης ή ο Διαχειριστής/Υπεύθυνος του καταστήματος, με ενεργό module Price Checker.'
  : r.status === 404 ? 'Δεν βρέθηκε (ή το module Price Checker δεν είναι ενεργό στο κατάστημα).' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});
const staffOnlyNo = grant => grant.kind === 'STAFF' ? {ok: false, reason: 'Το Price Checker το διαχειρίζεται ο Ιδιοκτήτης (το Προσωπικό δεν έχει πρόσβαση εδώ).'} : null;

export const priceCheckerTools = [
  {name: 'mws_price_checker_overview', title: 'Price Checker: εικόνα καταστήματος', readOnly: true,
    description: 'Συσκευές Price Checker (έως 4, συνδεδεμένη/εκτός/σε ζεύξη), καρτελάκια ραφιού που παρακολουθούνται (σωστά / θέλουν νέα ετικέτα / έλεγχο), αλλαγές τιμών καταλόγου που αφορούν ράφια και η τελευταία ημερήσια αναφορά.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId']); const storeId = sid(args.storeId);
      const no = staffOnlyNo(grant); if (no) return no;
      const [dev, shelf, changes, daily] = await Promise.all(['/devices', '/shelf-checks', '/shelf-checks/catalog-changes', '/daily-report']
        .map(p => call(grant, ctx, storeId, {method: 'GET', path: base(storeId) + p})));
      if (!dev.ok) return refusal(dev);
      const checks = shelf.ok ? shelf.data?.checks || [] : [];
      const by = s => checks.filter(c => c.status === s);
      return {ok: true, storeId,
        devices: {maximum: dev.data?.maximumDevices ?? 4, list: (dev.data?.devices || []).map(d => ({deviceId: d.id, name: d.name, status: d.status, lastSeenAt: d.lastSeenAt ?? null}))},
        shelfLabels: shelf.ok ? {tracked: checks.length, limit: 30, match: by('MATCH').length,
          needNewLabel: by('PRINT_REQUIRED').map(c => ({barcode: c.barcode, name: c.name, shelfPrice: eur(c.observedCents), activePrice: eur(c.activeCents), printPending: Boolean(c.printId)})),
          review: by('REVIEW').map(c => ({barcode: c.barcode, name: c.name, shelfPrice: eur(c.observedCents)}))} : null,
        catalogChanges: changes.ok ? changes.data : null,
        dailyReport: daily.ok ? daily.data?.daily ?? null : null,
        note: 'Οι ετικέτες τυπώνονται από το BackOffice (εκτυπωτής καταστήματος). Οι τιμές αλλάζουν με mws_prepare_product_update.'};
    }},
  {name: 'mws_price_checker_quote', title: 'Price Checker: τι τιμή βλέπει ο πελάτης', readOnly: true,
    description: 'Για έως 20 barcode: η τιμή και το όνομα που δείχνει το Price Checker του καταστήματος τώρα (ή ότι δεν βρίσκεται μοναδικό είδος με ενεργή τιμή).',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'barcodes'], properties: {storeId: {type: 'string'},
      barcodes: {type: 'array', minItems: 1, maxItems: 20, items: {type: 'string', pattern: '^\\d{6,18}$'}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'barcodes']); const storeId = sid(args.storeId);
      const no = staffOnlyNo(grant); if (no) return no;
      if (!Array.isArray(args.barcodes) || !args.barcodes.length || args.barcodes.length > 20 || args.barcodes.some(b => typeof b !== 'string' || !BARCODE.test(b))) fail('MWS_INVALID_ARGUMENTS', 422);
      const out = [];
      for (const barcode of [...new Set(args.barcodes)]) {
        const r = await call(grant, ctx, storeId, {method: 'POST', path: base(storeId) + '/quote', body: {barcode}});
        if (r.status === 403) return refusal(r);
        out.push(r.ok ? {barcode, name: r.data?.name ?? null, price: r.data?.price ?? null, ...(r.data?.unitPrice ? {unitPrice: r.data.unitPrice} : {})}
          : {barcode, found: false, reason: r.message || 'Δεν βρέθηκε μοναδικό είδος με ενεργή τιμή.'});
      }
      return {ok: true, storeId, quotes: out};
    }},
  {name: 'mws_prepare_price_checker', title: 'Προετοιμασία ενέργειας Price Checker', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί): addDevice (νέα συσκευή, έως 4· επιστρέφει σύνδεσμο ζεύξης 15 λεπτών), removeDevice (αποσύνδεση συσκευής), shelfPrices (καταγραφή τιμών που γράφουν τα καρτελάκια στο ράφι, έως 30 παρακολουθούμενα· δείχνει ποια θέλουν νέα ετικέτα), untrackBarcodes (σταματά η παρακολούθηση καρτελακιών). Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'action'], properties: {storeId: {type: 'string'},
      action: {type: 'string', enum: ['addDevice', 'removeDevice', 'shelfPrices', 'untrackBarcodes']},
      name: {type: 'string', maxLength: 64, description: 'addDevice: όνομα συσκευής (π.χ. «Ταμείο 1»)'},
      deviceId: {type: 'string', description: 'removeDevice'},
      shelfPrices: {type: 'array', maxItems: 30, items: {type: 'object', additionalProperties: false, required: ['barcode', 'price'],
        properties: {barcode: {type: 'string', pattern: '^\\d{6,18}$'}, price: {type: 'number', minimum: 0, description: 'Τιμή που γράφει το καρτελάκι (€)'}}}},
      barcodes: {type: 'array', maxItems: 30, items: {type: 'string', pattern: '^\\d{6,18}$'}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'action', 'name', 'deviceId', 'shelfPrices', 'barcodes']); const storeId = sid(args.storeId);
      const no = staffOnlyNo(grant); if (no) return no;
      const dev = await call(grant, ctx, storeId, {method: 'GET', path: base(storeId) + '/devices'});
      if (!dev.ok) return refusal(dev);
      const devices = dev.data?.devices || [];
      if (args.action === 'addDevice') {
        const name = typeof args.name === 'string' ? args.name.trim() : '';
        if (!name || name.length > 64) return {ok: false, reason: 'Δώσε όνομα συσκευής (έως 64 χαρακτήρες).'};
        if (devices.length >= (dev.data?.maximumDevices ?? 4)) return {ok: false, reason: 'Το κατάστημα έχει ήδη τέσσερα Price Checker. Αποσύνδεσε πρώτα ένα.', devices};
        const c = ctx.confirmations.create(grant, {action: 'PRICE_CHECKER', storeId, payload: {kind: 'ADD_DEVICE', name}});
        return {ok: true, action: `Νέα συσκευή Price Checker «${name}»`, storeId, current: devices.length,
          effect: 'Δημιουργείται σύνδεσμος ζεύξης που ισχύει 15 λεπτά· ανοίγεται μία φορά στη συσκευή του καταστήματος. Μη τον μοιραστείς αλλού.', ...c};
      }
      if (args.action === 'removeDevice') {
        const d = devices.find(x => x.id === args.deviceId);
        if (!d) return {ok: false, reason: 'Δεν βρέθηκε η συσκευή σε αυτό το κατάστημα.', devices: devices.map(x => ({deviceId: x.id, name: x.name, status: x.status}))};
        const c = ctx.confirmations.create(grant, {action: 'PRICE_CHECKER', storeId, payload: {kind: 'REMOVE_DEVICE', deviceId: d.id}});
        return {ok: true, action: `Αποσύνδεση συσκευής «${d.name}»`, storeId, device: {name: d.name, status: d.status},
          effect: 'Η συσκευή σταματά αμέσως να δείχνει τιμές· για να ξαναμπεί χρειάζεται νέα ζεύξη.', ...c};
      }
      if (args.action === 'shelfPrices') {
        const list = Array.isArray(args.shelfPrices) ? args.shelfPrices : [];
        if (!list.length || list.length > 30) fail('MWS_INVALID_ARGUMENTS', 422);
        const items = list.map(i => {only(i, ['barcode', 'price']);
          if (!BARCODE.test(i.barcode) || typeof i.price !== 'number' || !Number.isFinite(i.price) || i.price < 0 || i.price > 999999) fail('MWS_INVALID_ARGUMENTS', 422);
          return {barcode: i.barcode, cents: Math.round(i.price * 100)};});
        if (new Set(items.map(i => i.barcode)).size !== items.length) fail('MWS_INVALID_ARGUMENTS', 422);
        const preview = [];
        for (const i of items) {
          const q = await call(grant, ctx, storeId, {method: 'POST', path: base(storeId) + '/quote', body: {barcode: i.barcode}});
          const active = q.ok && typeof q.data?.price === 'number' ? Math.round(q.data.price * 100) : null;
          preview.push({barcode: i.barcode, name: q.ok ? q.data?.name ?? null : null, shelfPrice: eur(i.cents), activePrice: eur(active),
            result: active === null ? 'Δεν βρέθηκε ενεργή τιμή — δεν καταγράφεται' : active === i.cents ? 'Σωστό' : 'Θέλει νέα ετικέτα'});
        }
        const ok = items.filter((_, k) => preview[k].activePrice !== null);
        if (!ok.length) return {ok: false, reason: 'Κανένα barcode δεν έχει ενεργή τιμή στο κατάστημα.', preview};
        const c = ctx.confirmations.create(grant, {action: 'PRICE_CHECKER', storeId, payload: {kind: 'SHELF_PRICES', items: ok}});
        return {ok: true, action: 'Καταγραφή τιμών καρτελακιών ραφιού', storeId, preview,
          effect: 'Παρακολουθούνται (έως 30)· όσα διαφέρουν εμφανίζονται για εκτύπωση νέας ετικέτας στο BackOffice. Τιμές ειδών δεν αλλάζουν.', ...c};
      }
      if (args.action === 'untrackBarcodes') {
        const list = Array.isArray(args.barcodes) ? [...new Set(args.barcodes)] : [];
        if (!list.length || list.length > 30 || list.some(b => typeof b !== 'string' || !BARCODE.test(b))) fail('MWS_INVALID_ARGUMENTS', 422);
        const c = ctx.confirmations.create(grant, {action: 'PRICE_CHECKER', storeId, payload: {kind: 'UNTRACK', barcodes: list}});
        return {ok: true, action: 'Διακοπή παρακολούθησης καρτελακιών', storeId, barcodes: list, effect: 'Φεύγουν από τη λίστα ελέγχου ραφιού· τίποτα άλλο δεν αλλάζει.', ...c};
      }
      fail('MWS_INVALID_ARGUMENTS', 422);
    }},
];

export const priceCheckerConfirm = {
  async PRICE_CHECKER(grant, ctx, item) {
    const p = item.payload, storeId = item.storeId;
    if (p.kind === 'ADD_DEVICE') {
      const r = await call(grant, ctx, storeId, {method: 'POST', path: base(storeId) + '/devices', body: {name: p.name}});
      if (!r.ok) return refusal(r);
      const origin = ctx.publicOrigin || '';
      const link = r.data?.pairing ? `${origin}/price-checker.html#${new URLSearchParams({'σύνδεση': r.data.pairing}).toString()}` : null;
      return {ok: true, done: 'PRICE_CHECKER_ADD_DEVICE', deviceId: r.data?.id, name: r.data?.name, pairingLink: link, expiresAt: r.data?.pairingExpiresAt ?? null,
        note: 'Άνοιξε τον σύνδεσμο ΜΙΑ φορά στη συσκευή μέσα σε 15 λεπτά. Μην τον στείλεις σε τρίτους.'};
    }
    if (p.kind === 'REMOVE_DEVICE') {
      const r = await call(grant, ctx, storeId, {method: 'DELETE', path: `${base(storeId)}/devices/${encodeURIComponent(p.deviceId)}`});
      return r.ok || r.status === 204 ? {ok: true, done: 'PRICE_CHECKER_REMOVE_DEVICE', deviceId: p.deviceId} : refusal(r);
    }
    if (p.kind === 'SHELF_PRICES') {
      const results = [];
      for (const i of p.items) {
        const r = await call(grant, ctx, storeId, {method: 'PUT', path: base(storeId) + '/shelf-checks', body: i});
        results.push(r.ok ? {barcode: i.barcode, ok: true, status: r.data?.status ?? null} : {barcode: i.barcode, ok: false, why: r.message || 'Απορρίφθηκε.'});
      }
      return {ok: results.every(r => r.ok), done: 'PRICE_CHECKER_SHELF_PRICES', results, needNewLabel: results.filter(r => r.status === 'PRINT_REQUIRED').map(r => r.barcode)};
    }
    if (p.kind === 'UNTRACK') {
      const results = [];
      for (const b of p.barcodes) {
        const r = await call(grant, ctx, storeId, {method: 'DELETE', path: `${base(storeId)}/shelf-checks/${encodeURIComponent(b)}`});
        results.push({barcode: b, ok: r.ok || r.status === 204 || r.status === 404});
      }
      return {ok: results.every(r => r.ok), done: 'PRICE_CHECKER_UNTRACK', results};
    }
    return {ok: false, reason: 'Άγνωστη ενέργεια.'};
  },
};

// Ετικέτες ραφιού που εκκρεμούν (νέα είδη / αλλαγές τιμών) — native /api/shelf-labels (21/12/2026).
const labelRefusal = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Τις ετικέτες τις διαχειρίζεται ο Ιδιοκτήτης ή ο Διαχειριστής/Υπεύθυνος του καταστήματος (module Αποθήκη).' : 'Το MyWorkStation απέρριψε το αίτημα.', ...(r.message ? {nativeMessage: r.message} : {})});
const labels = storeId => `/api/shelf-labels/stores/${encodeURIComponent(storeId)}`;
export const shelfLabelTools = [
  {name: 'mws_shelf_labels_pending', title: 'Ετικέτες ραφιού που δεν έχουν τυπωθεί', readOnly: true,
    description: 'Νέα είδη και αλλαγές τιμών του καταστήματος που δεν έχουν ακόμη τυπωμένη ετικέτα ραφιού με την τρέχουσα τιμή (από οποιαδήποτε πηγή αλλαγής: τιμολόγιο, καρτέλα, μαζική αλλαγή). Επίσης είδη χωρίς barcode ή χωρίς τιμή. Μόνο σε καταστήματα με ενεργό Price Checker. Για αναφορά στο κατάστημα χρησιμοποίησε μετά mws_prepare_report_email.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId']); const storeId = sid(args.storeId);
      const no = staffOnlyNo(grant); if (no) return no;
      const r = await call(grant, ctx, storeId, {method: 'GET', path: labels(storeId) + '/pending', maxBytes: 2 << 20});
      if (!r.ok) return labelRefusal(r);
      const d = r.data || {};
      if (!d.tracking) return {ok: true, tracking: false, note: d.priceCheckerRequired ? 'Οι ετικέτες ραφιού λειτουργούν μόνο σε καταστήματα με ενεργό Price Checker· εδώ δεν είναι ενεργό. Μόλις ενεργοποιηθεί, η παρακολούθηση ξεκινά αυτόματα.' : 'Η παρακολούθηση ετικετών δεν έχει ξεκινήσει για αυτό το κατάστημα.'};
      const brief = x => ({barcode: x.barcode, product: x.productName, price: x.price, previousPrice: x.previousPrice, reason: x.reason === 'NEW_PRODUCT' ? 'Νέο είδος' : 'Αλλαγή τιμής'});
      return {ok: true, tracking: true, since: d.since, pendingTotal: d.total, newProducts: d.pending.filter(x => x.reason === 'NEW_PRODUCT').length,
        priceChanges: d.pending.filter(x => x.reason === 'PRICE_CHANGED').length, pending: d.pending.slice(0, 300).map(brief), truncated: d.truncated || d.pending.length > 300,
        withoutBarcode: (d.withoutBarcode || []).map(brief), invalidBarcode: (d.invalidBarcode || []).map(brief), withoutPrice: (d.withoutPrice || []).map(brief),
        howToPrint: 'Στο POS: κουμπί «🏷 … ετικέτες για εκτύπωση» → «Πρόσθεσε τις εκκρεμείς» → «Εκτύπωση όλων» → «Ναι, σημείωσέ τες ως τυπωμένες».'};
    }},
  {name: 'mws_prepare_shelf_labels', title: 'Προετοιμασία: παρακολούθηση/σήμανση ετικετών ραφιού', readOnly: true,
    description: 'Μόνο για καταστήματα με ενεργό Price Checker (εκεί η παρακολούθηση ξεκινά και αυτόματα). Ετοιμάζει (ΔΕΝ εκτελεί): action=start (έναρξη παρακολούθησης· οι τρέχουσες τιμές γίνονται σημείο αναφοράς) ή action=markPrinted (σήμανση ως τυπωμένων για barcode που τυπώθηκαν εκτός POS, π.χ. από BackOffice· μόνο με την τρέχουσα τιμή). Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'action'], properties: {storeId: {type: 'string'},
      action: {type: 'string', enum: ['start', 'markPrinted']}, barcodes: {type: 'array', maxItems: 500, items: {type: 'string', pattern: '^\\d{6,18}$'}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'action', 'barcodes']); const storeId = sid(args.storeId);
      const no = staffOnlyNo(grant); if (no) return no;
      const r = await call(grant, ctx, storeId, {method: 'GET', path: labels(storeId) + '/pending', maxBytes: 2 << 20});
      if (!r.ok) return labelRefusal(r);
      if (args.action === 'start') {
        if (r.data?.tracking) return {ok: false, reason: 'Η παρακολούθηση έχει ήδη ξεκινήσει.', since: r.data.since};
        if (r.data?.priceCheckerRequired) return {ok: false, reason: 'Οι ετικέτες ραφιού λειτουργούν μόνο με ενεργό Price Checker· δεν είναι ενεργό στο κατάστημα.'};
        const c = ctx.confirmations.create(grant, {action: 'SHELF_LABELS', storeId, payload: {kind: 'START'}});
        return {ok: true, action: 'Έναρξη παρακολούθησης ετικετών ραφιού', storeId,
          effect: 'Οι τιμές όλων των ειδών του καταστήματος τώρα γίνονται σημείο αναφοράς. Από εδώ και πέρα κάθε νέο είδος ή αλλαγή τιμής εμφανίζεται ως εκκρεμής ετικέτα μέχρι να τυπωθεί.', ...c};
      }
      if (args.action === 'markPrinted') {
        if (!r.data?.tracking) return {ok: false, reason: 'Ξεκίνα πρώτα την παρακολούθηση (action=start).'};
        const list = Array.isArray(args.barcodes) ? [...new Set(args.barcodes)] : [];
        if (!list.length || list.some(b => typeof b !== 'string' || !BARCODE.test(b))) fail('MWS_INVALID_ARGUMENTS', 422);
        const byBarcode = new Map((r.data.pending || []).map(x => [x.barcode, x]));
        const items = list.filter(b => byBarcode.has(b)).map(b => ({barcode: b, cents: Math.round(byBarcode.get(b).price * 100)}));
        const notPending = list.filter(b => !byBarcode.has(b));
        if (!items.length) return {ok: false, reason: 'Κανένα από αυτά τα barcode δεν είναι σε εκκρεμότητα.', notPending};
        const c = ctx.confirmations.create(grant, {action: 'SHELF_LABELS', storeId, payload: {kind: 'PRINTED', items}});
        return {ok: true, action: `Σήμανση ${items.length} ετικετών ως τυπωμένων`, storeId,
          labels: items.map(i => ({barcode: i.barcode, product: byBarcode.get(i.barcode).productName, price: i.cents / 100})), notPending, ...c};
      }
      fail('MWS_INVALID_ARGUMENTS', 422);
    }},
];
export const shelfLabelConfirm = {
  async SHELF_LABELS(grant, ctx, item) {
    const storeId = item.storeId, p = item.payload;
    const r = p.kind === 'START'
      ? await call(grant, ctx, storeId, {method: 'POST', path: labels(storeId) + '/start', body: {}})
      : await call(grant, ctx, storeId, {method: 'POST', path: labels(storeId) + '/printed', body: {items: p.items, source: 'CLAUDE'}});
    if (!r.ok) return labelRefusal(r);
    return {ok: true, done: p.kind === 'START' ? 'SHELF_LABELS_START' : 'SHELF_LABELS_PRINTED', ...r.data};
  },
};
