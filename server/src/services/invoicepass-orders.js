// InvoicePass (28/12/2026, εντολή ιδιοκτήτη): φτιάχνει την παρτίδα από τα τιμολόγια αγοράς του MyWorkStation,
// για να μη γράφεται με το χέρι. Μόνο ανάγνωση. Κάθε τιμολόγιο είναι έτοιμο ή έχει ακριβώς τι του λείπει.
// Οι κάρτες του ΚΑΤ ήρθαν από το Kiosk Manager και κρατούν το ID του στο SKU: KAT-<ID>.
const CARD = /^KAT-(\d+)$/;
const r2 = n => Math.round((Number(n) || 0) * 100 + 1e-7) / 100;
const num = t => Number(String(t ?? '').replace(/[^0-9,-]/g, '').replace(',', '.')) || 0;
const day = t => {const m = String(t ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/); return m ? Number(m[3]) * 10000 + Number(m[2]) * 100 + Number(m[1]) : 0;};

// Τελευταία τιμή αγοράς ανά κάρτα, από το τελευταίο διάβασμα του Kiosk Manager
export function lastKioskPrices(table) {
  const out = new Map(); if (!table?.cols) return out;
  const at = name => table.cols.indexOf(name), [id, date, qty, total] = ['ID', 'Ημερομηνία', 'Ποσότητα', 'Σύνολο (Χ)'].map(at);
  if ([id, date, qty, total].some(i => i < 0)) return out;
  for (const row of table.rows) {
    const q = num(row[qty]), t = num(row[total]), d = day(row[date]);
    if (q > 0 && t > 0 && (!out.has(row[id]) || out.get(row[id]).day <= d)) out.set(row[id], {day: d, price: t / q});
  }
  return out;
}

export function buildInvoicePassInvoice(o, prices = new Map()) {
  const why = [], cards = new Map(), number = String(o.invoiceNumber ?? '').trim().split(/\s+/).at(-1) ?? '';
  if (o.documentType === 'CREDIT_NOTE') why.push('είναι πιστωτικό');
  if (!/^\d{9}$/.test(o.taxId ?? '')) why.push('δεν έχει προμηθευτή με ΑΦΜ');
  if (!/^\d{1,20}$/.test(number)) why.push('ο αριθμός δεν είναι μόνο ψηφία');
  if (!o.date) why.push('δεν έχει ημερομηνία');
  if (!o.lines.length) why.push('δεν έχει γραμμές');
  let vat = 0;
  for (const l of o.lines) {
    const label = l.product || l.description || 'γραμμή'; vat += Number(l.vat) || 0;
    if (!l.product) {why.push(`χωρίς αντιστοίχιση: ${label}`); continue;}
    const card = l.sku?.match(CARD)?.[1]; if (!card) {why.push(`δεν έχει κάρτα στο Kiosk Manager: ${label}`); continue;}
    if (!l.barcodes?.length) {why.push(`χωρίς barcode: ${label}`); continue;}
    const c = cards.get(card) ?? {Name: l.product.trim().slice(0, 200), Barcodes: [...l.barcodes].sort((a, b) => a.startsWith('9999') - b.startsWith('9999')).slice(0, 20), qty: 0, net: 0, Code: String(l.code ?? '').slice(0, 80), VatRate: Number(l.vatRate) || 0, sale: Number(l.sale) || 0, label, card};
    c.qty += Number(l.quantity) * (Number(l.units) || 1); c.net += Number(l.net) || 0; cards.set(card, c);
  }
  for (const c of cards.values()) {
    const q = Math.round(c.qty * 1000) / 1000, t = r2(c.net);
    if (!Number.isInteger(q) || q <= 0) {why.push(`ποσότητα ${q}: ${c.label}`); continue;}
    if (t <= 0) {why.push(`μηδενική αξία: ${c.label}`); continue;}
    const price = c.net / q, old = prices.get(c.card)?.price;
    if (c.sale > 0.02 && price * (1 + c.VatRate / 100) > c.sale) why.push(`κόστος ${r2(price * (1 + c.VatRate / 100)).toFixed(2)} € πάνω από τη λιανική ${c.sale.toFixed(2)} €: ${c.label}`);
    if (old && (price / old > 1.67 || price / old < 0.6)) why.push(`τιμή ${price.toFixed(3)} € ενώ η τελευταία στο Kiosk Manager ήταν ${old.toFixed(3)} €, ίσως άλλη συσκευασία: ${c.label}`);
  }
  // Οι δεκαδικοί των γραμμών: το σύνολο βγαίνει από τις στρογγυλεμένες, και η διαφορά του λεπτού μπαίνει στη μεγαλύτερη γραμμή
  const rows = [...cards.values()].map(c => ({...c, total: r2(c.net)})), net = r2(o.lines.reduce((s, l) => s + (Number(l.net) || 0), 0));
  const diff = r2(net - rows.reduce((s, c) => s + c.total, 0));
  if (!why.length && diff) {if (Math.abs(diff) > 0.05) why.push('οι γραμμές δεν βγάζουν την καθαρή αξία'); else {const big = rows.reduce((a, b) => (b.total > a.total ? b : a)); big.total = r2(big.total + diff);}}
  const v = r2(vat), gross = r2(net + v), [y, m, d] = String(o.date ?? '').split('-');
  const head = {orderId: o.id, supplier: o.supplier?.replace(/\s+/g, ' ').trim() ?? null, number, date: o.date ? `${d}/${m}/${y}` : null, lines: rows.length, gross};
  return why.length ? {...head, why} : {...head, why, invoice: {Afm: o.taxId, Label: head.supplier.slice(0, 200), Number: number, Date: head.date, Net: net, Vat: v, Gross: gross,
    Lines: rows.map(c => ({Name: c.Name, Barcodes: c.Barcodes, Qty: Math.round(c.qty), Total: c.total, ...(c.Code ? {Code: c.Code} : {}), VatRate: c.VatRate}))}};
}

export async function readInvoicePassOrders(db, {companyId, storeId, orderIds = null, from = null, to = null}) {
  const rows = await db.$queryRaw`SELECT o."id",o."invoiceNumber",s."taxId",s."name" AS "supplier",d."documentType"::text AS "documentType",COALESCE(d."documentDate",o."createdAt")::date::text AS "date",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('description',l."description",'code',l."supplierCode",'quantity',l."quantity",'units',l."stockUnitsPerInvoiceUnit",'net',l."netAmount",'vat',l."vatAmount",'vatRate',l."vatRate",
        'product',p."name",'sku',p."sku",'sale',COALESCE(sp."salePrice",p."salePrice"),'barcodes',(SELECT jsonb_agg(b."barcode" ORDER BY b."barcode") FROM "ProductBarcode" b WHERE b."productId"=p."id" AND b."unitMultiplier"=1)) ORDER BY l."ocrSequence" NULLS LAST,l."id")
        FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" LEFT JOIN "StoreProduct" sp ON sp."productId"=p."id" AND sp."storeId"=o."storeId" WHERE l."orderId"=o."id"),'[]'::jsonb) AS "lines"
    FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId" LEFT JOIN LATERAL (SELECT x."documentType",x."documentDate" FROM "PurchaseDocument" x WHERE x."purchaseOrderId"=o."id" OR x."id"=o."sourceDocumentId" ORDER BY x."createdAt" DESC LIMIT 1) d ON TRUE
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"::text<>'ARCHIVED'
      AND (${orderIds}::text[] IS NULL OR o."id"=ANY(${orderIds}::text[]))
      AND (${from}::text IS NULL OR COALESCE(d."documentDate",o."createdAt")::date>=${from}::date) AND (${to}::text IS NULL OR COALESCE(d."documentDate",o."createdAt")::date<=${to}::date)
    ORDER BY "date",o."id" LIMIT 1000`;
  const [read] = await db.$queryRaw`SELECT "data"->'history' AS "history" FROM "InvoicePassRead" WHERE "storeId"=${storeId} AND "data"->'history' IS NOT NULL ORDER BY "finishedAt" DESC LIMIT 1`;
  const prices = lastKioskPrices(read?.history);
  return rows.map(o => buildInvoicePassInvoice(o, prices));
}

// Τιμολόγια του MyWorkStation που έχουν ήδη ελεγχθεί εκεί, με τις γραμμές όπως τις έγραψε ο προμηθευτής. Τα πρόχειρα μένουν έξω μέχρι να ελεγχθούν.
export async function readInvoicePassSource(db, {companyId, storeId, days}) {
  return db.$queryRaw`SELECT o."id",o."invoiceNumber" AS "number",s."taxId",s."name" AS "supplier",x."date"::text AS "date",
      (SELECT jsonb_agg(jsonb_build_object('code',l."supplierCode",'name',COALESCE(NULLIF(TRIM(l."description"),''),p."name"),'quantity',l."quantity",'units',l."stockUnitsPerInvoiceUnit",'net',l."netAmount",'vat',l."vatAmount",'vatRate',l."vatRate") ORDER BY l."ocrSequence" NULLS LAST,l."id")
        FROM "PurchaseOrderLine" l LEFT JOIN "Product" p ON p."id"=l."productId" WHERE l."orderId"=o."id") AS "lines"
    FROM "PurchaseOrder" o JOIN "Supplier" s ON s."id"=o."supplierId"
      CROSS JOIN LATERAL (SELECT COALESCE((SELECT d."documentDate" FROM "PurchaseDocument" d WHERE d."purchaseOrderId"=o."id" OR d."id"=o."sourceDocumentId" ORDER BY d."createdAt" DESC LIMIT 1),o."createdAt")::date AS "date",
        (SELECT d."documentType"::text FROM "PurchaseDocument" d WHERE d."purchaseOrderId"=o."id" OR d."id"=o."sourceDocumentId" ORDER BY d."createdAt" DESC LIMIT 1) AS "type") x
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."status"::text NOT IN ('ARCHIVED','NEW') AND s."taxId" ~ '^[0-9]{9}$' AND x."type" IS DISTINCT FROM 'CREDIT_NOTE'
      AND x."date">=CURRENT_DATE-${days}::integer AND EXISTS (SELECT 1 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") ORDER BY x."date" DESC,o."id" LIMIT 60`;
}
export function orderPhoto(o, taxId) {
  const n = v => (v === null || v === undefined ? null : Number(v)), net = r2(o.lines.reduce((t, l) => t + (n(l.net) ?? 0), 0)), vat = r2(o.lines.reduce((t, l) => t + (n(l.vat) ?? 0), 0));
  return {kind: 'INVOICE', supplierName: o.supplier?.replace(/\s+/g, ' ').trim() ?? null, supplierTaxId: o.taxId, customerTaxId: taxId, customerName: null, number: String(o.number ?? '').trim().split(/\s+/).at(-1) || null, date: o.date, net, vat, gross: r2(net + vat), notes: null,
    lines: o.lines.slice(0, 200).map(l => ({code: l.code || null, name: String(l.name ?? '').slice(0, 400), quantity: n(l.quantity), unit: null, piecesPerUnit: Number.isInteger(n(l.units)) && n(l.units) > 1 ? n(l.units) : null, net: n(l.net) === null ? null : r2(n(l.net)), vatRate: n(l.vatRate), uncertain: false}))};
}
// Ό,τι κατέβηκε από το myDATA στο MyWorkStation, σε όποια κατάσταση κι αν είναι. Μόνο για τη σύγκριση με τις φωτογραφίες.
export async function readMyDataOrders(db, {companyId, storeId, from}) {
  const rows = await db.$queryRaw`SELECT o."invoiceNumber" AS "number",s."taxId",s."name" AS "supplier",x."date"::text AS "date",(SELECT SUM(l."netAmount"+COALESCE(l."vatAmount",0))::float8 FROM "PurchaseOrderLine" l WHERE l."orderId"=o."id") AS "gross"
    FROM "PurchaseOrder" o LEFT JOIN "Supplier" s ON s."id"=o."supplierId"
      CROSS JOIN LATERAL (SELECT COALESCE((SELECT d."documentDate" FROM "PurchaseDocument" d WHERE d."purchaseOrderId"=o."id" OR d."id"=o."sourceDocumentId" ORDER BY d."createdAt" DESC LIMIT 1),o."createdAt")::date AS "date",
        (SELECT d."documentType"::text FROM "PurchaseDocument" d WHERE d."purchaseOrderId"=o."id" OR d."id"=o."sourceDocumentId" ORDER BY d."createdAt" DESC LIMIT 1) AS "type") x
    WHERE o."companyId"=${companyId} AND o."storeId"=${storeId} AND o."description" LIKE 'myDATA%' AND x."type" IS DISTINCT FROM 'CREDIT_NOTE' AND x."date">=${from}::date ORDER BY x."date" DESC,o."id" LIMIT 2000`;
  return rows.map(o => ({kind: 'INVOICE', supplierName: o.supplier, supplierTaxId: o.taxId, number: String(o.number ?? '').trim().split(/\s+/).at(-1) || null, date: o.date, gross: o.gross === null ? null : r2(o.gross)}));
}
