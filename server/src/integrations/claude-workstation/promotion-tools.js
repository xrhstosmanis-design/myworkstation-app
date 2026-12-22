import {fail} from './errors.js';

// 22/12/2026 (αίτημα ιδιοκτήτη): το Claude περνά προσφορές POS προς πελάτες που στέλνουν οι εταιρείες
// (φυλλάδιο σε φωτογραφία/PDF, Excel της εταιρείας ή υπαγόρευση στη συζήτηση).
// Ανάγνωση: native GET /api/price-catalog/promotions/scoped (υπάρχουσες προσφορές του καταστήματος).
// Προεπισκόπηση: τιμή καταλόγου ανά είδος (/api/owner-products/catalog), τελική τιμή, επικαλύψεις.
// Εκτέλεση: native POST /api/price-catalog/promotions/scoped/batch — ΜΙΑ συναλλαγή, όλα ή τίποτα,
// με τον ίδιο έλεγχο επικάλυψης και τα ίδια όρια με τις οθόνες προσφορών.
const ID = /^[A-Za-z0-9_-]{1,180}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['PERCENT', 'AMOUNT', 'FIXED_PRICE', 'BUY_X_GET_Y'];
const KIND_LABEL = {PERCENT: 'Έκπτωση %', AMOUNT: 'Έκπτωση σε €', FIXED_PRICE: 'Τελική τιμή', BUY_X_GET_Y: 'Αγοράζεις X, παίρνεις Y δώρο'};
const money = v => Math.round(Number(v) * 100) / 100;
const only = (obj, keys) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).some(k => !keys.includes(k))) fail('MWS_INVALID_ARGUMENTS', 422);
  return obj;
};
const id = v => {if (typeof v !== 'string' || !ID.test(v)) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
const numIn = (v, min, max) => {if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) fail('MWS_INVALID_ARGUMENTS', 422); return v;};
async function storeCall(grant, ctx, storeId, request) {
  if (grant.kind === 'SUPER_ADMIN') return ctx.native(grant, {...request, authorization: await ctx.platform.scoped(grant, storeId)});
  return ctx.native(grant, {...request, storeId});
}
const refusal = r => ({ok: false, status: r.status, reason: r.status === 403 ? 'Χωρίς δικαίωμα για προσφορές σε αυτό το κατάστημα.' : 'Το MyWorkStation απέρριψε το αίτημα.',
  ...(r.message ? {nativeMessage: r.message} : {})});

// Ημερομηνίες σε ώρα Ελλάδας: από την αρχή της πρώτης ημέρας έως το τέλος της τελευταίας.
export function promotionWindow(from, until) {
  if (typeof from !== 'string' || !DATE.test(from) || (until !== undefined && (typeof until !== 'string' || !DATE.test(until)))) fail('MWS_INVALID_ARGUMENTS', 422);
  if (until !== undefined && until < from) fail('MWS_INVALID_ARGUMENTS', 422);
  return {validFrom: `${from}T00:00`, validUntil: until === undefined ? null : `${until}T23:59`};
}

// Μία γραμμή του εργαλείου → σώμα του createScopedPromotionBatch.
export function promotionBody(line, storeIds, window) {
  const base = {productIds: [line.productId], name: line.name, storeIds, active: true, validFrom: window.validFrom, validUntil: window.validUntil};
  if (line.kind === 'PERCENT') return {...base, promotionType: 'LEAFLET', offerMode: 'DISCOUNT_PERCENT', discountPercent: line.value};
  if (line.kind === 'AMOUNT') return {...base, promotionType: 'LEAFLET', offerMode: 'DISCOUNT_AMOUNT', discountAmount: line.value};
  if (line.kind === 'FIXED_PRICE') return {...base, promotionType: 'LEAFLET', offerMode: 'FIXED_PRICE', offerPrice: line.value};
  // X+Y στο ίδιο είδος: κενή λίστα δώρων = αυτόματο πακέτο στο καλάθι, όπως οι «Κεντρικές προσφορές».
  // Δώρο άλλο είδος: ο χειριστής το επιλέγει από τα giftProductIds.
  return {...base, promotionType: 'GIFT', discountPercent: 100, saleQuantity: line.buyQuantity, bonusQuantity: line.freeQuantity,
    giftProductIds: line.giftProductIds?.length ? line.giftProductIds : []};
}

export function resultingPrice(line, price) {
  if (!(price > 0)) return null;
  if (line.kind === 'PERCENT') return money(price * (1 - line.value / 100));
  if (line.kind === 'AMOUNT') return money(Math.max(0, price - line.value));
  if (line.kind === 'FIXED_PRICE') return money(line.value);
  return money(price * line.buyQuantity / (line.buyQuantity + line.freeQuantity));
}

// Ίδιο είδος, ίδιος τύπος (LEAFLET/GIFT), ενεργή, κοινό κατάστημα και διάστημα που τέμνεται.
export function overlapsOf(body, existing) {
  const from = Date.parse(body.validFrom), until = body.validUntil ? Date.parse(body.validUntil) : Infinity;
  return existing.filter(p => p.active && p.productId === body.productIds[0] && p.promotionType === body.promotionType
    && (p.stores || []).some(s => body.storeIds.includes(s.id))
    && Date.parse(p.validFrom) <= until && (p.validUntil ? Date.parse(p.validUntil) : Infinity) >= from);
}

const lineSchema = {type: 'object', additionalProperties: false, required: ['productId', 'kind'], properties: {
  productId: {type: 'string', description: 'Από το mws_find_products (αναζήτηση με barcode ή περιγραφή). Κάθε γεύση/συσκευασία είναι ξεχωριστό είδος.'},
  kind: {type: 'string', enum: KINDS, description: 'PERCENT = έκπτωση %, AMOUNT = έκπτωση σε €, FIXED_PRICE = τελική τιμή, BUY_X_GET_Y = π.χ. 2+1'},
  value: {type: 'number', minimum: 0, description: 'Για PERCENT το ποσοστό (π.χ. 20), για AMOUNT τα € έκπτωσης, για FIXED_PRICE η τελική τιμή με ΦΠΑ'},
  buyQuantity: {type: 'integer', minimum: 1, maximum: 99, description: 'Μόνο BUY_X_GET_Y: τεμάχια που αγοράζει (το 2 στο 2+1)'},
  freeQuantity: {type: 'integer', minimum: 1, maximum: 99, description: 'Μόνο BUY_X_GET_Y: τεμάχια δώρο (το 1 στο 2+1)'},
  giftProductIds: {type: 'array', maxItems: 50, items: {type: 'string'}, description: 'Μόνο BUY_X_GET_Y, αν το δώρο είναι άλλο είδος· αλλιώς δώρο το ίδιο είδος'},
  printed: {type: 'string', maxLength: 200, description: 'Η γραμμή όπως είναι τυπωμένη στο φυλλάδιο/Excel, για έλεγχο'}}};

export const promotionTools = [
  {name: 'mws_promotions', title: 'Προσφορές καταστήματος', readOnly: true,
    description: 'Οι προσφορές POS (εκπτώσεις, τελικές τιμές, X+Y) ενός καταστήματος: ενεργές, μελλοντικές ή όλες, με είδος, είδος προσφοράς, ημερομηνίες και καταστήματα. Χρήσιμο πριν από νέες προσφορές για έλεγχο επικαλύψεων.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeId'], properties: {storeId: {type: 'string'},
      status: {type: 'string', enum: ['CURRENT', 'UPCOMING', 'ALL'], description: 'Προεπιλογή CURRENT (ενεργές σήμερα)'},
      productId: {type: 'string'}}},
    async run(grant, args, ctx) {
      only(args, ['storeId', 'status', 'productId']);
      const storeId = id(args.storeId), status = args.status ?? 'CURRENT', productId = args.productId === undefined ? null : id(args.productId);
      if (!['CURRENT', 'UPCOMING', 'ALL'].includes(status)) fail('MWS_INVALID_ARGUMENTS', 422);
      const r = await storeCall(grant, ctx, storeId, {method: 'GET', path: '/api/price-catalog/promotions/scoped', query: grant.kind === 'STAFF' ? {storeId} : {}, maxBytes: 8 << 20});
      if (!r.ok) return refusal(r);
      const now = Date.now();
      const items = (r.data?.items || []).filter(p => (p.stores || []).some(s => s.id === storeId) && (!productId || p.productId === productId))
        .filter(p => status === 'ALL' || (status === 'CURRENT' ? p.active && Date.parse(p.validFrom) <= now && (!p.validUntil || Date.parse(p.validUntil) >= now)
          : p.active && Date.parse(p.validFrom) > now))
        .slice(0, 300).map(p => ({id: p.id, name: p.name ?? null, product: p.productName, sku: p.sku ?? null, productId: p.productId,
          type: p.promotionType === 'GIFT' ? `${Number(p.saleQuantity)}+${Number(p.bonusQuantity)} δώρο` : p.offerMode === 'DISCOUNT_PERCENT' ? `-${Number(p.discountPercent)}%`
            : p.offerMode === 'DISCOUNT_AMOUNT' ? `-${money(p.discountAmount)} €` : `τελική ${money(p.offerPrice)} €`,
          validFrom: p.validFrom, validUntil: p.validUntil ?? null, active: p.active, stores: (p.stores || []).map(s => s.name)}));
      return {ok: true, storeId, status, count: items.length, items};
    }},
  {name: 'mws_prepare_promotions', title: 'Προετοιμασία προσφορών εταιρείας', readOnly: true,
    description: 'Ετοιμάζει (ΔΕΝ καταχωρεί) έως 200 προσφορές POS προς πελάτες από φυλλάδιο/Excel/υπαγόρευση μιας εταιρείας (π.χ. PepsiCo, Coca-Cola): έκπτωση %, έκπτωση €, τελική τιμή ή X+Y δώρο, με ημερομηνίες και καταστήματα. Βρες πρώτα κάθε είδος με mws_find_products (κάθε γεύση/συσκευασία χωριστά) και σημείωσε ό,τι δεν βρέθηκε ή είναι αβέβαιο. Η προεπισκόπηση δείχνει τιμή καταλόγου, τελική τιμή και επικαλύψεις· mws_confirm μόνο μετά από ρητό ναι. Η καταχώριση γίνεται όλη μαζί ή καθόλου. Καταστήματα διαφορετικών εταιρειών έχουν διαφορετικά είδη: κάνε μία προετοιμασία ανά εταιρεία (mws_find_products με το storeId της) και επιβεβαίωσέ τες μαζί με confirmationIds.',
    inputSchema: {type: 'object', additionalProperties: false, required: ['storeIds', 'company', 'validFrom', 'lines'], properties: {
      storeIds: {type: 'array', minItems: 1, maxItems: 50, items: {type: 'string'}, description: 'Τα καταστήματα όπου ισχύει η προσφορά'},
      company: {type: 'string', minLength: 2, maxLength: 80, description: 'Η εταιρεία της προσφοράς (μπαίνει στο όνομα κάθε προσφοράς)'},
      title: {type: 'string', maxLength: 80, description: 'Π.χ. «Φυλλάδιο Ιανουαρίου»'},
      validFrom: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Πρώτη ημέρα (ώρα Ελλάδας)'},
      validUntil: {type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Τελευταία ημέρα (συμπεριλαμβάνεται)· κενό = χωρίς λήξη'},
      lines: {type: 'array', minItems: 1, maxItems: 200, items: lineSchema}}},
    async run(grant, args, ctx) {
      only(args, ['storeIds', 'company', 'title', 'validFrom', 'validUntil', 'lines']);
      if (grant.kind === 'STAFF') return {ok: false, reason: 'Τις προσφορές περνά ιδιοκτήτης, διαχειριστής ή υπεύθυνος.'};
      if (!Array.isArray(args.storeIds) || !args.storeIds.length || args.storeIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422);
      const storeIds = [...new Set(args.storeIds.map(id))];
      if (typeof args.company !== 'string' || args.company.trim().length < 2 || args.company.length > 80) fail('MWS_INVALID_ARGUMENTS', 422);
      if (args.title !== undefined && (typeof args.title !== 'string' || args.title.length > 80)) fail('MWS_INVALID_ARGUMENTS', 422);
      const company = args.company.trim(), title = args.title?.trim() || '';
      const window = promotionWindow(args.validFrom, args.validUntil);
      if (!Array.isArray(args.lines) || !args.lines.length || args.lines.length > 200) fail('MWS_INVALID_ARGUMENTS', 422);
      const lines = args.lines.map(l => {
        only(l, ['productId', 'kind', 'value', 'buyQuantity', 'freeQuantity', 'giftProductIds', 'printed']);
        if (!KINDS.includes(l.kind)) fail('MWS_INVALID_ARGUMENTS', 422);
        const line = {productId: id(l.productId), kind: l.kind, printed: typeof l.printed === 'string' ? l.printed.slice(0, 200) : undefined};
        if (l.kind === 'BUY_X_GET_Y') {
          if (l.value !== undefined) fail('MWS_INVALID_ARGUMENTS', 422);
          line.buyQuantity = numIn(l.buyQuantity, 1, 99); line.freeQuantity = numIn(l.freeQuantity, 1, 99);
          if (!Number.isInteger(line.buyQuantity) || !Number.isInteger(line.freeQuantity)) fail('MWS_INVALID_ARGUMENTS', 422);
          if (l.giftProductIds !== undefined) {if (!Array.isArray(l.giftProductIds) || l.giftProductIds.length > 50) fail('MWS_INVALID_ARGUMENTS', 422); line.giftProductIds = [...new Set(l.giftProductIds.map(id))];}
        } else {
          if (l.buyQuantity !== undefined || l.freeQuantity !== undefined || l.giftProductIds !== undefined) fail('MWS_INVALID_ARGUMENTS', 422);
          line.value = l.kind === 'PERCENT' ? numIn(l.value, 0.01, 99.99) : numIn(l.value, 0.01, 100000);
          if (Math.abs(line.value * 100 - Math.round(line.value * 100)) > 1e-6) fail('MWS_INVALID_ARGUMENTS', 422);
        }
        return line;
      });
      const kindKey = l => `${l.productId}|${l.kind === 'BUY_X_GET_Y' ? 'GIFT' : 'LEAFLET'}`;
      const ctxStore = storeIds[0];
      // Τιμή καταλόγου ανά κατάστημα και ενεργό είδος.
      const products = new Map();
      for (const productId of new Set(lines.flatMap(l => [l.productId, ...(l.giftProductIds || [])]))) {
        const r = await storeCall(grant, ctx, ctxStore, {method: 'GET', path: '/api/owner-products/catalog', query: {productId}, maxBytes: 4 << 20});
        if (!r.ok) return refusal(r);
        const p = Array.isArray(r.data) ? r.data.find(x => x.id === productId) : null;
        if (p) products.set(productId, p);
      }
      const existing = await storeCall(grant, ctx, ctxStore, {method: 'GET', path: '/api/price-catalog/promotions/scoped', maxBytes: 8 << 20});
      if (!existing.ok) return refusal(existing);
      const current = existing.data?.items || [];
      const seen = new Map(), rows = [];
      for (const [i, line] of lines.entries()) {
        const p = products.get(line.productId), why = [];
        if (!p) why.push('Δεν βρέθηκε το είδος.');
        else if (p.active === false) why.push('Το είδος είναι ανενεργό.');
        for (const g of line.giftProductIds || []) if (!products.get(g) || products.get(g).active === false) why.push('Μη έγκυρο είδος δώρου.');
        if (seen.has(kindKey(line))) why.push(`Ίδιο είδος και τύπος με τη γραμμή ${seen.get(kindKey(line))}.`); else seen.set(kindKey(line), i + 1);
        const name = `${company}${title ? ` · ${title}` : ''}${p ? ` · ${p.name}` : ''}`.slice(0, 180);
        const body = promotionBody({...line, name}, storeIds, window);
        const overlaps = p ? overlapsOf(body, current) : [];
        if (overlaps.length) why.push(`Επικαλύπτεται με υπάρχουσα προσφορά (${overlaps.map(o => o.name || o.productName).slice(0, 2).join(', ')}): απενεργοποίησέ την ή άλλαξε τις ημερομηνίες.`);
        // Τα είδη ανήκουν σε μία εταιρεία: κατάστημα χωρίς το είδος (π.χ. άλλης εταιρείας) δεν παίρνει την προσφορά.
        const missing = p ? storeIds.filter(s => !(p.stores || []).some(x => x.storeId === s)) : [];
        if (missing.length) why.push(`Το είδος δεν υπάρχει σε ${missing.length} από τα καταστήματα· για καταστήματα άλλης εταιρείας κάνε χωριστή προετοιμασία με τα δικά τους είδη.`);
        const prices = p ? storeIds.map(s => {const sp = (p.stores || []).find(x => x.storeId === s);
          const price = Number(sp?.salePrice ?? p.salePrice);
          return {store: sp?.storeName ?? s, price: price > 0 ? money(price) : null, offer: resultingPrice(line, price), ...(sp && sp.active === false ? {note: 'Ανενεργό στο κατάστημα'} : {})};}) : [];
        if (line.kind === 'FIXED_PRICE' && prices.some(x => x.price !== null && line.value >= x.price)) why.push('Η τελική τιμή δεν είναι χαμηλότερη από την τιμή καταλόγου.');
        if (line.kind === 'AMOUNT' && prices.some(x => x.price !== null && line.value >= x.price)) why.push('Η έκπτωση είναι ίση ή μεγαλύτερη από την τιμή.');
        rows.push({line: i + 1, printed: line.printed, product: p?.name ?? null, sku: p?.sku ?? null, productId: line.productId,
          offer: line.kind === 'BUY_X_GET_Y' ? `${line.buyQuantity}+${line.freeQuantity} δώρο${line.giftProductIds?.length ? ` (${line.giftProductIds.map(g => products.get(g)?.name).join(', ')})` : ''}`
            : line.kind === 'PERCENT' ? `-${line.value}%` : line.kind === 'AMOUNT' ? `-${money(line.value)} €` : `τελική ${money(line.value)} €`,
          kind: KIND_LABEL[line.kind], prices, body, eligible: !why.length, ...(why.length ? {why} : {})});
      }
      const ok = rows.filter(r => r.eligible);
      if (!ok.length) return {ok: false, reason: 'Καμία γραμμή δεν μπορεί να καταχωριστεί.', rows: rows.map(({body, eligible, ...r}) => r)};
      const c = ctx.confirmations.create(grant, {action: 'PROMOTIONS', storeId: ctxStore, payload: {items: ok.map(r => r.body)}});
      return {ok: true, action: `Προσφορές POS «${company}${title ? ` · ${title}` : ''}»`, storeIds, validFrom: args.validFrom, validUntil: args.validUntil ?? 'χωρίς λήξη',
        count: ok.length, offers: ok.map(({body, eligible, ...r}) => r), skipped: rows.filter(r => !r.eligible).map(({body, eligible, ...r}) => r),
        effect: 'Από την πρώτη ημέρα το POS εφαρμόζει αυτόματα την προσφορά στα επιλεγμένα καταστήματα. Η τιμή καταλόγου δεν αλλάζει· η προσφορά απενεργοποιείται από την οθόνη προσφορών. Καταχωρίζονται όλες μαζί ή καμία.',
        ...(rows.some(r => !r.eligible) ? {note: 'Οι γραμμές του «skipped» δεν θα καταχωριστούν· δείξε τες στον χρήστη.'} : {}), ...c};
    }},
];

export const promotionConfirm = {
  async PROMOTIONS(grant, ctx, item) {
    const r = await storeCall(grant, ctx, item.storeId, {method: 'POST', path: '/api/price-catalog/promotions/scoped/batch', body: item.payload});
    if (!r.ok) return refusal(r);
    return {ok: true, created: 'PROMOTIONS', count: r.data?.created ?? 0, stores: (r.data?.storeIds || []).length, posActive: r.data?.posActive === true};
  },
};
