import {fail} from './errors.js';

// Λίστα ιδιοκτήτη §5 (21/12/2026): αλλαγή λιανικής τιμής, ΦΠΑ και ενεργό/ανενεργό σε υπάρχοντα είδη, έως 50 μαζί.
// Διαβάζει την τρέχουσα καρτέλα από GET /api/owner-products/catalog?productId=… και γράφει με το native
// PATCH /api/owner-products/:productId/prices (ιστορικό τιμών όπως στην οθόνη). Η PATCH αγγίζει ΜΟΝΟ τα
// καταστήματα που στέλνονται. Πριν από την εγγραφή ξαναδιαβάζει: αν η καρτέλα άλλαξε από την προεπισκόπηση, σταματά.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const money = v => Math.round(Number(v) * 100) / 100;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
async function readCard(grant, ctx, storeId, productId) {
  const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/catalog', query: {productId}});
  const row = r.ok && Array.isArray(r.data) ? r.data.find(p => p.id === productId) : null;
  if (!row) return null;
  const stores = (Array.isArray(row.stores) ? row.stores : []).map(s => ({storeId: s.storeId, storeName: s.storeName, salePrice: s.salePrice == null ? null : money(s.salePrice), active: s.active !== false}));
  return {id: row.id, name: row.name, sku: row.sku ?? null, active: row.active !== false, basePrice: money(row.salePrice || 0), vatRate: Number(row.vatRate ?? 0), vatVerified: Boolean(row.vatVerified), stores,
    costPrice: row.costPrice == null ? null : Number(row.costPrice)};
}
// Περιθώριο: λιανική χωρίς ΦΠΑ έναντι κόστους (χωρίς ΦΠΑ) της καρτέλας.
const margin = (price, vat, cost) => {
  if (!(price > 0) || cost == null || !(cost > 0)) return null;
  const net = price / (1 + vat / 100);
  return {netPrice: money(net), marginPercent: Math.round((net - cost) / net * 1000) / 10};
};
const fingerprint = card => JSON.stringify([card.active, card.basePrice, card.vatRate, card.stores.map(s => [s.storeId, s.salePrice, s.active]).sort()]);

export const productUpdateTools = [
  {name: 'mws_prepare_product_update', title: 'Προετοιμασία αλλαγής τιμής/ΦΠΑ/κατάστασης ειδών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) αλλαγές σε έως 200 υπάρχοντα είδη: λιανική τιμή (ποσό ή ποσοστό, με κόστος και περιθώριο στην προεπισκόπηση), ΦΠΑ %, ενεργό/ανενεργό. scope=STORE αλλάζει μόνο το κατάστημα storeId· scope=ALL_STORES αλλάζει τη βασική τιμή και την τιμή/κατάσταση σε όλα τα καταστήματα όπου υπάρχει το είδος. Το ΦΠΑ είναι πάντα για όλη την εταιρεία. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'items'], properties: {storeId: {type: 'string'},
      scope: {type: 'string', enum: ['STORE', 'ALL_STORES'], default: 'STORE'},
      items: {type: 'array', minItems: 1, maxItems: 200, items: {type: 'object', additionalProperties: false, required: ['productId'], properties: {
        productId: {type: 'string', description: 'Από το mws_find_products'}, salePrice: {type: 'number', minimum: 0, description: 'Νέα λιανική με ΦΠΑ'},
        changePercent: {type: 'number', minimum: -90, maximum: 500, description: 'Αντί για salePrice: αλλαγή λιανικής κατά ποσοστό (π.χ. 5 = +5%, -10 = -10%), στρογγυλοποίηση σε λεπτά'},
        vatRate: {type: 'number', enum: [0, 4, 6, 9, 13, 17, 24]}, active: {type: 'boolean'}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'scope', 'items']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Αλλαγές τιμών μέσω Claude γίνονται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId, scope = args.scope ?? 'STORE';
      if (!['STORE', 'ALL_STORES'].includes(scope)) fail('MWS_INVALID_ARGUMENTS', 422);
      if (!Array.isArray(args.items) || !args.items.length || args.items.length > 200) fail('MWS_INVALID_ARGUMENTS', 422);
      const items = args.items.map(i => {only(i, ['productId', 'salePrice', 'changePercent', 'vatRate', 'active']);
        if (i.salePrice !== undefined && i.changePercent !== undefined) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.changePercent !== undefined && !(typeof i.changePercent === 'number' && Number.isFinite(i.changePercent) && i.changePercent >= -90 && i.changePercent <= 500)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (typeof i.productId !== 'string' || !ID.test(i.productId)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.salePrice !== undefined && !(typeof i.salePrice === 'number' && Number.isFinite(i.salePrice) && i.salePrice >= 0 && i.salePrice <= 100000)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.vatRate !== undefined && ![0, 4, 6, 9, 13, 17, 24].includes(i.vatRate)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.active !== undefined && typeof i.active !== 'boolean') fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.salePrice === undefined && i.changePercent === undefined && i.vatRate === undefined && i.active === undefined) fail('MWS_INVALID_ARGUMENTS', 422);
        return i;});
      if (new Set(items.map(i => i.productId)).size !== items.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = [], plans = [];
      for (const item of items) {
        const card = await readCard(grant, ctx, storeId, item.productId);
        if (!card) {rows.push({productId: item.productId, ok: false, why: 'Δεν βρέθηκε.'}); continue;}
        const here = card.stores.find(s => s.storeId === storeId);
        if (scope === 'STORE' && !here) {rows.push({productId: item.productId, name: card.name, ok: false, why: 'Το είδος δεν υπάρχει σε αυτό το κατάστημα.'}); continue;}
        const targets = scope === 'STORE' ? [here] : card.stores;
        // Ενεργό θέλει και την κεντρική καρτέλα: αλλιώς το είδος μένει ανενεργό παντού, ενώ το κατάστημα δείχνει ενεργό.
        const openCard = item.active === true && !card.active;
        const others = openCard && scope === 'STORE' ? card.stores.filter(s => s.storeId !== storeId && s.active) : [];
        if (others.length) {rows.push({productId: item.productId, name: card.name, ok: false, why: `Η κεντρική καρτέλα είναι ανενεργή και θα άνοιγε και σε: ${others.map(s => s.storeName || s.storeId).join(', ')}. Κάνε την αλλαγή με scope=ALL_STORES.`}); continue;}
        const pct = item.changePercent;
        const bump = v => money(Number(v) * (1 + pct / 100));
        const price = item.salePrice !== undefined ? money(item.salePrice) : undefined;
        // Ποσοστό: εφαρμόζεται στην τρέχουσα τιμή κάθε καταστήματος (και στη βασική για ALL_STORES).
        const stores = targets.map(s => ({storeId: s.storeId, active: item.active ?? s.active,
          salePrice: pct !== undefined ? bump(s.salePrice ?? card.basePrice) : price ?? s.salePrice}));
        const basePrice = scope === 'ALL_STORES' ? (pct !== undefined ? bump(card.basePrice) : price ?? card.basePrice) : card.basePrice;
        const body = {basePrice, ...(openCard ? {active: true} : {}), ...(item.vatRate !== undefined ? {vatRate: item.vatRate, vatVerified: true} : {}), stores};
        const beforePrice = scope === 'STORE' ? here.salePrice ?? card.basePrice : card.basePrice;
        const afterPrice = scope === 'STORE' ? stores[0].salePrice ?? card.basePrice : basePrice;
        const vatAfter = item.vatRate ?? card.vatRate, mAfter = margin(afterPrice, vatAfter, card.costPrice);
        rows.push({productId: card.id, name: card.name, sku: card.sku, ok: true, ...(card.costPrice != null ? {costPrice: card.costPrice} : {}),
          before: {salePrice: beforePrice, vatRate: card.vatRate, active: scope === 'STORE' ? card.active && here.active : card.active ? undefined : false, margin: margin(beforePrice, card.vatRate, card.costPrice)},
          after: {salePrice: afterPrice, vatRate: vatAfter, ...(item.active !== undefined ? {active: item.active} : {}), margin: mAfter},
          ...(mAfter && mAfter.marginPercent < 0 ? {warning: 'Η νέα λιανική είναι κάτω από το κόστος.'} : {}),
          ...(openCard ? {opensCard: 'Ενεργοποιείται και η κεντρική καρτέλα.'} : {}),
          stores: stores.length, ...(item.vatRate !== undefined && item.vatRate !== card.vatRate ? {note: 'Το ΦΠΑ αλλάζει σε όλα τα καταστήματα.'} : {})});
        plans.push({productId: card.id, fingerprint: fingerprint(card), body});
      }
      if (!plans.length) return {ok: false, reason: 'Κανένα είδος δεν μπορεί να αλλάξει.', rows};
      const c = ctx.confirmations.create(grant, {action: 'PRODUCT_UPDATE', storeId, payload: {storeId, scope, plans}});
      return {ok: true, action: scope === 'STORE' ? 'Αλλαγή ειδών σε αυτό το κατάστημα' : 'Αλλαγή ειδών σε όλα τα καταστήματα', storeId, scope,
        count: plans.length, changes: rows.filter(r => r.ok), notAllowed: rows.filter(r => !r.ok),
        belowCost: rows.filter(r => r.warning).length,
        effect: 'Γράφεται ιστορικό τιμών όπως στην οθόνη. Απόθεμα, barcode και κωδικοί δεν αλλάζουν. Όπου η λιανική αλλάζει, η ετικέτα ραφιού μπαίνει στις εκκρεμείς ετικέτες (αν η παρακολούθηση είναι ενεργή).', ...c};
    }},
];

export const productUpdateConfirm = {
  async PRODUCT_UPDATE(grant, ctx, item) {
    const {storeId, plans} = item.payload, results = [];
    for (const plan of plans) {
      const card = await readCard(grant, ctx, storeId, plan.productId);
      if (!card) {results.push({productId: plan.productId, ok: false, why: 'Δεν βρέθηκε.'}); continue;}
      const now = fingerprint(card);
      if (now !== plan.fingerprint) {
        // Επανάληψη μετά από επιτυχία: η καρτέλα έχει ήδη τις νέες τιμές.
        const applied = plan.body.stores.every(s => {const c = card.stores.find(x => x.storeId === s.storeId); return c && c.active === s.active && c.salePrice === s.salePrice;})
          && card.basePrice === plan.body.basePrice && (plan.body.active === undefined || card.active === plan.body.active) && (plan.body.vatRate === undefined || card.vatRate === plan.body.vatRate);
        results.push(applied ? {productId: plan.productId, ok: true, already: true} : {productId: plan.productId, ok: false, why: 'Η καρτέλα άλλαξε μετά την προεπισκόπηση· ξαναετοίμασε την αλλαγή.'});
        continue;
      }
      const r = await storeCall(grant, ctx, storeId, {method: 'PATCH', path: `/api/owner-products/${encodeURIComponent(plan.productId)}/prices`, body: plan.body});
      results.push(r.ok ? {productId: plan.productId, ok: true} : {productId: plan.productId, ok: false, why: r.status === 403 ? 'Χωρίς δικαίωμα.' : (r.message || 'Απορρίφθηκε.')});
    }
    return {ok: results.every(r => r.ok), done: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results,
      next: 'Οι νέες τιμές θέλουν ετικέτα ραφιού: δες mws_shelf_labels_pending ή το κουμπί «🏷 … ετικέτες για εκτύπωση» στο POS.'};
  },
};

// Λίστα ιδιοκτήτη §5 (21/12/2026): ονομασία / κατηγορία / προσθήκη barcode, με τις στενές native διαδρομές
// PATCH /api/owner-products/:id/basic και POST /api/owner-products/:id/barcodes (όχι πλήρης αντικατάσταση καρτέλας).
export const productCardTools = [
  {name: 'mws_prepare_product_card', title: 'Προετοιμασία αλλαγής ονομασίας/κατηγορίας/barcode ειδών', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ εκτελεί) για έως 50 είδη: νέα ονομασία, κατηγορία/υποκατηγορία (ids από mws_product_card_options) και προσθήκη barcode (απορρίπτεται αν ανήκει σε άλλο είδος). Δεν αγγίζει τιμές, απόθεμα, ΦΠΑ ή άλλα πεδία. Μόνο Ιδιοκτήτης/Super Admin. Εκτέλεση μόνο με mws_confirm μετά από ρητό ναι.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId', 'items'], properties: {storeId: {type: 'string'},
      items: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'object', additionalProperties: false, required: ['productId'], properties: {
        productId: {type: 'string'}, name: {type: 'string', minLength: 2, maxLength: 250}, categoryId: {type: ['string', 'null']}, subcategoryId: {type: ['string', 'null']},
        addBarcodes: {type: 'array', maxItems: 5, items: {type: 'object', additionalProperties: false, required: ['barcode'], properties: {
          barcode: {type: 'string', pattern: '^\\d{6,18}$'}, unitMultiplier: {type: 'number', exclusiveMinimum: 0, description: 'Τεμάχια ανά σάρωση (π.χ. κιβώτιο 24)'}}}}}}}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'items']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Γίνεται από Ιδιοκτήτη ή Super Admin.'};
      if (typeof args.storeId !== 'string' || !ID.test(args.storeId)) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeId = args.storeId;
      if (!Array.isArray(args.items) || !args.items.length || args.items.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const items = args.items.map(i => {only(i, ['productId', 'name', 'categoryId', 'subcategoryId', 'addBarcodes']);
        if (typeof i.productId !== 'string' || !ID.test(i.productId)) fail('MWS_INVALID_ARGUMENTS', 422);
        if (i.name !== undefined && (typeof i.name !== 'string' || i.name.trim().length < 2 || i.name.length > 250)) fail('MWS_INVALID_ARGUMENTS', 422);
        for (const k of ['categoryId', 'subcategoryId']) if (i[k] !== undefined && i[k] !== null && (typeof i[k] !== 'string' || !ID.test(i[k]))) fail('MWS_INVALID_ARGUMENTS', 422);
        const codes = i.addBarcodes === undefined ? [] : i.addBarcodes;
        if (!Array.isArray(codes) || codes.length > 5) fail('MWS_INVALID_ARGUMENTS', 422);
        const addBarcodes = codes.map(c => {only(c, ['barcode', 'unitMultiplier']);
          if (typeof c.barcode !== 'string' || !/^\d{6,18}$/.test(c.barcode)) fail('MWS_INVALID_ARGUMENTS', 422);
          if (c.unitMultiplier !== undefined && !(typeof c.unitMultiplier === 'number' && c.unitMultiplier > 0 && c.unitMultiplier <= 100000)) fail('MWS_INVALID_ARGUMENTS', 422);
          return {barcode: c.barcode, unitMultiplier: c.unitMultiplier ?? 1};});
        if (i.name === undefined && i.categoryId === undefined && i.subcategoryId === undefined && !addBarcodes.length) fail('MWS_INVALID_ARGUMENTS', 422);
        return {productId: i.productId, ...(i.name !== undefined ? {name: i.name.trim().replace(/\s+/g, ' ')} : {}),
          ...(i.categoryId !== undefined ? {categoryId: i.categoryId} : {}), ...(i.subcategoryId !== undefined ? {subcategoryId: i.subcategoryId} : {}), addBarcodes};});
      if (new Set(items.map(i => i.productId)).size !== items.length) fail('MWS_INVALID_ARGUMENTS', 422);
      const rows = [], plans = [];
      for (const item of items) {
        const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/owner-products/catalog', query: {productId: item.productId}});
        const row = r.ok && Array.isArray(r.data) ? r.data.find(p => p.id === item.productId) : null;
        if (!row) {rows.push({productId: item.productId, ok: false, why: 'Δεν βρέθηκε.'}); continue;}
        const existing = new Set((row.barcodes || []).map(b => b.barcode));
        const addBarcodes = item.addBarcodes.filter(c => !existing.has(c.barcode));
        rows.push({productId: row.id, ok: true, current: {name: row.name, category: row.categoryName ?? null, barcodes: [...existing]},
          change: {...(item.name ? {name: item.name} : {}), ...(item.categoryId !== undefined ? {categoryId: item.categoryId} : {}),
            ...(item.subcategoryId !== undefined ? {subcategoryId: item.subcategoryId} : {}), ...(addBarcodes.length ? {addBarcodes} : {})},
          ...(addBarcodes.length < item.addBarcodes.length ? {note: 'Κάποια barcode υπάρχουν ήδη στο είδος.'} : {})});
        plans.push({productId: row.id, expectedName: row.name, name: item.name, categoryId: item.categoryId, subcategoryId: item.subcategoryId, addBarcodes});
      }
      if (!plans.length) return {ok: false, reason: 'Κανένα είδος δεν βρέθηκε.', rows};
      const c = ctx.confirmations.create(grant, {action: 'PRODUCT_CARD', storeId, payload: {plans}});
      return {ok: true, action: 'Αλλαγές καρτέλας ειδών (ονομασία / κατηγορία / barcode)', storeId, changes: rows.filter(r => r.ok), notFound: rows.filter(r => !r.ok),
        effect: 'Αλλάζουν ΜΟΝΟ αυτά τα πεδία· τιμές, απόθεμα, ΦΠΑ και οι υπόλοιπες ρυθμίσεις μένουν ίδιες. Barcode που ανήκει σε άλλο είδος απορρίπτεται.', ...c};
    }},
];
export const productCardConfirm = {
  async PRODUCT_CARD(grant, ctx, item) {
    const results = [];
    for (const p of item.payload.plans) {
      const steps = [];
      if (p.name !== undefined || p.categoryId !== undefined || p.subcategoryId !== undefined) {
        const r = await storeCall(grant, ctx, item.storeId, {method: 'PATCH', path: `/api/owner-products/${encodeURIComponent(p.productId)}/basic`,
          body: {expectedName: p.expectedName, ...(p.name !== undefined ? {name: p.name} : {}), ...(p.categoryId !== undefined ? {categoryId: p.categoryId} : {}),
            ...(p.subcategoryId !== undefined ? {subcategoryId: p.subcategoryId} : {})}});
        steps.push(r.ok ? {step: 'Στοιχεία', ok: true} : {step: 'Στοιχεία', ok: false, why: r.message || 'Απορρίφθηκε.'});
      }
      for (const c of p.addBarcodes || []) {
        const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: `/api/owner-products/${encodeURIComponent(p.productId)}/barcodes`, body: c});
        steps.push(r.ok ? {step: `Barcode ${c.barcode}`, ok: true} : {step: `Barcode ${c.barcode}`, ok: false, why: r.message || 'Απορρίφθηκε.'});
      }
      results.push({productId: p.productId, ok: steps.every(s => s.ok), steps});
    }
    return {ok: results.every(r => r.ok), done: 'PRODUCT_CARD', updated: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, results};
  },
};
