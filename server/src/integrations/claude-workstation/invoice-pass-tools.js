import {fail} from './errors.js';

// InvoicePass (28/12/2026): παρτίδες τιμολογίων για το πρόγραμμα του καταστήματος που τα περνάει στο Kiosk Manager.
// Μόνο Ιδιοκτήτης ή Super Admin. Δεν αλλάζει αγορές, απόθεμα ή πληρωμές του MyWorkStation.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const id = v => {if (typeof v !== 'string' || !ID.test(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
async function call(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const base = storeId => `/api/invoicepass/stores/${encodeURIComponent(storeId)}`;
const refusal = r => ({ok: false, status: r.status, reason: r.message || 'Το InvoicePass απέρριψε το αίτημα.'});
const staffNo = grant => grant.kind === 'STAFF' ? {ok: false, reason: 'Το InvoicePass το διαχειρίζεται μόνο ο Ιδιοκτήτης.'} : null;
const eur = value => Math.round(value * 100) / 100;

export const invoicePassTools = [
  {name: 'mws_invoicepass_overview', title: 'InvoicePass: εικόνα καταστήματος', readOnly: true,
    description: 'Υπολογιστές InvoicePass του καταστήματος και οι 20 τελευταίες παρτίδες τιμολογίων για το Kiosk Manager (έτοιμη, τρέχει, ολοκληρώθηκε, έμειναν κάποια). Με batchId: τα τιμολόγια της παρτίδας και η πλήρης αναφορά του προγράμματος.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'}, batchId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'batchId']); const storeId = id(args.storeId), no = staffNo(grant); if (no) return no;
      const r = await call(grant, ctx, storeId, {method: 'GET', path: base(storeId) + (args.batchId === undefined ? '/overview' : `/batches/${encodeURIComponent(id(args.batchId))}`)});
      return r.ok ? {ok: true, storeId, ...r.data} : refusal(r);
    }},
  {name: 'mws_invoicepass_read', title: 'InvoicePass: είδη και αγορές του Kiosk Manager', readOnly: true,
    description: 'Στοιχεία που διάβασε το InvoicePass από το Kiosk Manager του καταστήματος. Χωρίς set: κατάσταση, στήλες, αναφορά. set=history: αγορές ανά προμηθευτή και είδος. set=items: κάρτες ειδών. set=mydata: τιμολόγια myDATA που έχει κατεβάσει το ίδιο το Kiosk Manager, με κατάσταση (ΠΕΡΑΣΜΕΝΟ, ΛΕΙΠΕΙ, ΓΙΑ ΕΛΕΓΧΟ) και μία γραμμή ανά είδος. set=prices: λιανικές που άλλαξε ο χρήστης από το παράθυρο (διάβασμα με what=prices). q: λέξεις που πρέπει να υπάρχουν στη γραμμή. cols: μόνο αυτές οι στήλες, χωρισμένες με |. Σελίδες με offset/limit (έως 1000). Το readId είναι στο mws_invoicepass_overview.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'readId'], properties: {storeId: {type: 'string'}, readId: {type: 'string'}, set: {type: 'string', enum: ['history', 'items', 'mydata', 'prices']},
      q: {type: 'string', maxLength: 200}, cols: {type: 'string', maxLength: 1000}, offset: {type: 'integer', minimum: 0}, limit: {type: 'integer', minimum: 1, maximum: 1000}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'readId', 'set', 'q', 'cols', 'offset', 'limit']); const storeId = id(args.storeId), no = staffNo(grant); if (no) return no;
      const query = new URLSearchParams(['set', 'q', 'cols', 'offset', 'limit'].filter(k => args[k] !== undefined).map(k => [k, String(args[k])])).toString();
      const r = await call(grant, ctx, storeId, {method: 'GET', path: `${base(storeId)}/reads/${encodeURIComponent(id(args.readId))}${query ? '?' + query : ''}`});
      return r.ok ? {ok: true, storeId, ...r.data} : refusal(r);
    }},
  {name: 'mws_invoicepass_orders', title: 'InvoicePass: ποια τιμολόγια είναι έτοιμα', readOnly: true,
    description: 'Τιμολόγια αγοράς του MyWorkStation για το Kiosk Manager, από/έως ημερομηνία τιμολογίου: ready (έτοιμα, με orderId για το sendOrders), sent (έχουν ήδη σταλεί), missing (τι λείπει στο καθένα). Το πρόγραμμα ελέγχει ξανά για διπλό πριν περάσει κάτι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'from', 'to'], properties: {storeId: {type: 'string'}, from: {type: 'string'}, to: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'from', 'to']); const storeId = id(args.storeId), no = staffNo(grant); if (no) return no;
      const r = await call(grant, ctx, storeId, {method: 'GET', path: `${base(storeId)}/orders?${new URLSearchParams({from: String(args.from), to: String(args.to)})}`});
      return r.ok ? {ok: true, storeId, ...r.data} : refusal(r);
    }},
  {name: 'mws_prepare_invoicepass', title: 'Προετοιμασία ενέργειας InvoicePass', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί): addDevice (νέος υπολογιστής, κωδικός σύνδεσης 30 λεπτών), removeDevice, sendOrders (παρτίδα από έτοιμα τιμολόγια του MyWorkStation· orderIds από το mws_invoicepass_orders, με from/to), sendBatch (παρτίδα γραμμένη με το χέρι· content = JSON {invoices, fix}), retryBatch (ξανά παρτίδα που έμεινε στη μέση), cancelBatch (μόνο πριν ξεκινήσει), requestRead (διάβασμα αγορών, ειδών ή τιμολογίων myDATA από το Kiosk Manager, χωρίς καμία αλλαγή εκεί· what), cancelRead. Το πρόγραμμα ρωτά το κατάστημα πριν περάσει την παρτίδα και τη βάζει πάντα χωρίς πληρωμή. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'action'], properties: {storeId: {type: 'string'},
      action: {type: 'string', enum: ['addDevice', 'removeDevice', 'sendBatch', 'sendOrders', 'retryBatch', 'cancelBatch', 'requestRead', 'cancelRead']}, name: {type: 'string', maxLength: 64, description: 'addDevice: όνομα υπολογιστή'},
      deviceId: {type: 'string'}, batchId: {type: 'string'}, orderIds: {type: 'array', items: {type: 'string'}, minItems: 1, maxItems: 40}, from: {type: 'string'}, to: {type: 'string'}, readId: {type: 'string'}, what: {type: 'array', items: {type: 'string', enum: ['history', 'items', 'mydata']}, minItems: 1, maxItems: 3}, content: {type: 'string', maxLength: 60000, description: 'sendBatch: JSON {invoices, fix}'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'action', 'name', 'deviceId', 'batchId', 'readId', 'what', 'content', 'orderIds', 'from', 'to']); const storeId = id(args.storeId), no = staffNo(grant); if (no) return no;
      const o = await call(grant, ctx, storeId, {method: 'GET', path: base(storeId) + '/overview'}); if (!o.ok) return refusal(o);
      const ask = payload => ctx.confirmations.create(grant, {action: 'INVOICE_PASS', storeId, payload});
      if (args.action === 'addDevice') {
        const name = typeof args.name === 'string' ? args.name.trim() : '';
        if (!name || name.length > 64) return {ok: false, reason: 'Δώσε όνομα υπολογιστή (έως 64 χαρακτήρες).'};
        return {ok: true, action: `Νέος υπολογιστής InvoicePass «${name}»`, store: o.data.store, effect: 'Βγαίνει κωδικός σύνδεσης για μία χρήση, που ισχύει 30 λεπτά.', ...ask({kind: 'ADD_DEVICE', name})};
      }
      if (args.action === 'removeDevice') {
        const d = o.data.devices.find(x => x.deviceId === args.deviceId); if (!d) return {ok: false, reason: 'Δεν βρέθηκε ο υπολογιστής σε αυτό το κατάστημα.'};
        return {ok: true, action: `Αποσύνδεση υπολογιστή «${d.name}»`, store: o.data.store, effect: 'Δεν παίρνει πια τιμολόγια. Θέλει νέα σύνδεση για να ξαναμπεί.', ...ask({kind: 'REMOVE_DEVICE', deviceId: d.deviceId})};
      }
      if (args.action === 'cancelBatch') {
        const b = o.data.batches.find(x => x.batchId === args.batchId && x.status === 'READY'); if (!b) return {ok: false, reason: 'Ακυρώνεται μόνο παρτίδα που δεν έχει ξεκινήσει.'};
        return {ok: true, action: 'Ακύρωση παρτίδας InvoicePass', store: o.data.store, batch: b, ...ask({kind: 'CANCEL_BATCH', batchId: b.batchId})};
      }
      if (args.action === 'sendOrders') {
        const ids = Array.isArray(args.orderIds) ? [...new Set(args.orderIds.map(id))] : []; if (!ids.length || ids.length > 40) return {ok: false, reason: 'Διάλεξε από 1 έως 40 τιμολόγια.'};
        const r = await call(grant, ctx, storeId, {method: 'GET', path: `${base(storeId)}/orders?${new URLSearchParams({from: String(args.from), to: String(args.to)})}`}); if (!r.ok) return refusal(r);
        const ready = new Map(r.data.ready.map(o => [o.orderId, o])), invoices = ids.map(i => ready.get(i)).filter(Boolean);
        if (invoices.length !== ids.length) return {ok: false, reason: 'Κάποιο τιμολόγιο δεν είναι στα έτοιμα αυτής της περιόδου.', orderIds: ids.filter(i => !ready.has(i))};
        return {ok: true, action: 'Αποστολή παρτίδας στο InvoicePass', store: o.data.store, count: invoices.length, totalGross: eur(invoices.reduce((s, i) => s + i.gross, 0)), invoices,
          effect: 'Το πρόγραμμα του καταστήματος θα τη βρει και θα ρωτήσει πριν την περάσει στο Kiosk Manager, χωρίς πληρωμή.', ...ask({kind: 'SEND_ORDERS', orderIds: ids})};
      }
      if (args.action === 'retryBatch') {
        const b = o.data.batches.find(x => x.batchId === args.batchId && x.status === 'PARTIAL'); if (!b) return {ok: false, reason: 'Ξαναστέλνεται μόνο παρτίδα που έμεινε στη μέση.'};
        return {ok: true, action: 'Ξανά η παρτίδα που έμεινε στη μέση', store: o.data.store, batch: b, effect: 'Όσα πέρασαν δεν ξαναμπαίνουν.', ...ask({kind: 'RETRY_BATCH', batchId: b.batchId})};
      }
      if (args.action === 'requestRead') {
        const what = ['history', 'items', 'mydata'].filter(k => Array.isArray(args.what) && args.what.includes(k)); if (!what.length) return {ok: false, reason: 'Διάλεξε τι να διαβάσει: history, items, mydata.'};
        return {ok: true, action: 'Διάβασμα από το Kiosk Manager', store: o.data.store, what, effect: 'Το πρόγραμμα του καταστήματος θα ρωτήσει και θα διαβάσει. Δεν αλλάζει τίποτα στο Kiosk Manager.', ...ask({kind: 'REQUEST_READ', what})};
      }
      if (args.action === 'cancelRead') {
        const x = o.data.reads?.find(v => v.readId === args.readId && ['READY', 'RUNNING'].includes(v.status)); if (!x) return {ok: false, reason: 'Δεν υπάρχει διάβασμα που περιμένει ή τρέχει.'};
        return {ok: true, action: 'Ακύρωση διαβάσματος', store: o.data.store, read: x, ...ask({kind: 'CANCEL_READ', readId: x.readId})};
      }
      if (args.action === 'sendBatch') {
        let body; try {body = JSON.parse(args.content);} catch {return {ok: false, reason: 'Το περιεχόμενο της παρτίδας δεν είναι έγκυρο.'};}
        if (!body || !Array.isArray(body.invoices) || !body.invoices.length) return {ok: false, reason: 'Η παρτίδα δεν έχει τιμολόγια.'};
        const invoices = body.invoices.map(i => ({supplier: i?.Label, number: i?.Number, date: i?.Date, lines: i?.Lines?.length ?? 0, gross: i?.Gross}));
        return {ok: true, action: 'Αποστολή παρτίδας στο InvoicePass', store: o.data.store, count: invoices.length, totalGross: eur(invoices.reduce((s, i) => s + Number(i.gross || 0), 0)), invoices,
          effect: 'Το πρόγραμμα του καταστήματος θα τη βρει και θα ρωτήσει πριν την περάσει στο Kiosk Manager, χωρίς πληρωμή.', ...ask({kind: 'SEND_BATCH', body})};
      }
      return fail('MWS_INVALID_ARGUMENTS', 422);
    }},
];

export const invoicePassConfirm = {
  async INVOICE_PASS(grant, ctx, {storeId, payload: p}) {
    const [path, body] = p.kind === 'ADD_DEVICE' ? ['/devices', {name: p.name}] : p.kind === 'REMOVE_DEVICE' ? [`/devices/${encodeURIComponent(p.deviceId)}/revoke`, {}]
      : p.kind === 'CANCEL_BATCH' ? [`/batches/${encodeURIComponent(p.batchId)}/cancel`, {}] : p.kind === 'SEND_BATCH' ? ['/batches', p.body]
      : p.kind === 'SEND_ORDERS' ? ['/batches/from-orders', {orderIds: p.orderIds}] : p.kind === 'RETRY_BATCH' ? [`/batches/${encodeURIComponent(p.batchId)}/retry`, {}]
      : p.kind === 'REQUEST_READ' ? ['/reads', {what: p.what}] : p.kind === 'CANCEL_READ' ? [`/reads/${encodeURIComponent(p.readId)}/cancel`, {}] : fail('MWS_INVALID_ARGUMENTS', 422);
    const r = await call(grant, ctx, storeId, {method: 'POST', path: base(storeId) + path, body});
    return r.ok ? {...r.data, ok: true, done: `INVOICE_PASS_${p.kind}`} : refusal(r);
  },
};
