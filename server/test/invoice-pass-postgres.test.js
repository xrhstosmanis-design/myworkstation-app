import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import JSZip from 'jszip';
import express from 'express';
import sharp from 'sharp';
import {checkPhoto, createPhotoReader, buildCards, matchLine, matchPhoto, kioskMatch, withBefore, numberOf, photoInvoice, usedCards, autoPieces, codeKey, packSizes, validTaxId, AMOUNT_ONLY, joinPages, learnCards, myDataInvoices, toPieces} from '../src/services/invoicepass-photos.js';
import {createHash} from 'node:crypto';
import {compareSources} from '../src/services/invoicepass-compare.js';
import {buildInvoicePassInvoice, lastKioskPrices} from '../src/services/invoicepass-orders.js';
import {createInvoicePassRouter, batchInput, invoicePassRelease, invoicePassStores} from '../src/routes/invoice-pass.js';

const isolated = () => {try {const u = new URL(process.env.DATABASE_URL); return process.env.NODE_ENV === 'test' && ['localhost', '127.0.0.1', 'postgres'].includes(u.hostname) && /test/i.test(u.pathname);} catch {return false;}};
const invoice = (Number = '101', extra = {}) => ({Afm: '123456789', Label: 'ΠΡΟΜΗΘΕΥΤΗΣ ΔΟΚΙΜΗΣ', Number, Date: '01/12/2026', Net: 10.3, Vat: 1.34, Gross: 11.64,
  Lines: [{Name: 'ΕΙΔΟΣ Α', Barcodes: ['5200000000001'], Qty: 2, Total: 10.1, Code: 'A1', VatRate: 13}, {Name: 'ΕΙΔΟΣ Β', Barcodes: ['5200000000002'], Qty: 1, Total: 0.2, NoSale: true}], ...extra});

test('batch rules: totals, dates, duplicates and unknown fields are refused; only ΚΑΤ by default', () => {
  assert.equal(batchInput.safeParse({invoices: [invoice()]}).success, true);
  for (const bad of [invoice('1', {Net: 10}), invoice('1', {Gross: 12}), invoice('1', {Date: '31/02/2026'}), invoice('1', {Pay: true}), invoice('1', {Lines: []}), invoice('Α1')])
    assert.equal(batchInput.safeParse({invoices: [bad]}).success, false);
  assert.equal(batchInput.safeParse({invoices: [invoice(), invoice()]}).success, false);
  assert.deepEqual([...invoicePassStores(undefined)], ['kat-store']); assert.equal(invoicePassStores('').size, 0);
});

test('release: the three program files of this server revision, Windows encoding, matching hashes', () => {
  const {version, files} = invoicePassRelease();
  assert.match(version, /^\d+\.\d+$/); assert.deepEqual(files.map(f => f.name), ['InvoicePass.ps1', 'perasma.ps1', 'syndesi.ps1']);
  for (const f of files) {
    const bytes = Buffer.from(f.content, 'base64'), text = bytes.toString('utf8');
    assert.equal(createHash('sha256').update(bytes).digest('hex'), f.sha256);
    assert.equal(text.lastIndexOf('\ufeff'), 0); assert.doesNotMatch(text, /[^\r]\n/);
  }
  assert.match(Buffer.from(files[2].content, 'base64').toString('utf8'), new RegExp(`IpVersion = '${version}'`));
});

test('orders: ready invoices add up to the cent, everything doubtful stays out with its reason', () => {
  const line = (extra = {}) => ({description: 'ΚΕΦΙΡ', code: 'A1', quantity: 2, units: 6, net: 10.004, vat: 1.3, vatRate: 13, product: 'ΚΕΦΙΡ 330ML', sku: 'KAT-7', sale: 2, barcodes: ['9999000000001', '5200000000001'], ...extra});
  const order = (lines, extra = {}) => ({id: 'o1', invoiceNumber: 'ΤΔΑ 101', taxId: '123456789', supplier: 'ΠΡΟΜΗΘΕΥΤΗΣ  Α', documentType: 'INVOICE', date: '2026-12-01', lines, ...extra});
  const ok = buildInvoicePassInvoice(order([line(), line({net: 5.004, vat: 0.65}), line({sku: 'KAT-8', product: 'ΑΛΛΟ', net: 3.004, vat: 0.39})]));
  assert.deepEqual(ok.why, []); assert.equal(batchInput.safeParse({invoices: [ok.invoice]}).success, true);
  assert.deepEqual([ok.invoice.Number, ok.invoice.Date, ok.invoice.Net, ok.invoice.Gross, ok.invoice.Lines[0].Qty, ok.invoice.Lines[0].Barcodes[0]], ['101', '01/12/2026', 18.01, 20.35, 24, '5200000000001']);
  const prices = lastKioskPrices({cols: ['ID', 'Ημερομηνία', 'Ποσότητα', 'Σύνολο (Χ)'], rows: [['7', '2/3/2026 8:00', '10,000', '8,3000'], ['7', '1/2/2026 8:00', '1,000', '99,0']]});
  assert.equal(prices.get('7').price.toFixed(2), '0.83');
  const why = (lines, extra, p) => buildInvoicePassInvoice(order(lines, extra), p).why.join(' | ');
  assert.equal(why([line()], {}, prices), ''); assert.match(why([line({units: 1})], {}, prices), /άλλη συσκευασία/);
  assert.match(why([line({units: 1})]), /πάνω από τη λιανική/); assert.match(why([line({product: null, sku: null})]), /χωρίς αντιστοίχιση/);
  assert.match(why([line({sku: 'MWS-1'})]), /δεν έχει κάρτα/); assert.match(why([line({barcodes: null})]), /χωρίς barcode/); assert.match(why([line({quantity: 0.5, units: 1})]), /ποσότητα 0.5/);
  assert.match(why([line()], {documentType: 'CREDIT_NOTE'}), /πιστωτικό/); assert.match(why([line()], {taxId: null}), /ΑΦΜ/); assert.match(why([]), /δεν έχει γραμμές/); assert.match(why([line({net: 0})]), /μηδενική/);
});

test('photos: totals and tax ids are checked, cards are proposed only when one stands out', async () => {
  const line = (extra = {}) => ({code: null, name: 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330 ml', quantity: 10, unit: null, piecesPerUnit: null, net: 10, vatRate: 13, uncertain: false, ...extra});
  const p = {kind: 'INVOICE', supplierName: 'Α', supplierTaxId: '094043325', customerTaxId: '801770043', customerName: null, number: '5', date: '2026-12-28', net: 10, vat: 1.3, gross: 11.3, lines: [line()], notes: null}, today = new Date('2026-12-29');
  const why = (x, taxId = '801770043') => checkPhoto({...p, ...x}, {taxId, today}).join(' | ');
  assert.equal(validTaxId('801770043'), true); assert.equal(validTaxId('801770044'), false); assert.equal(why({}), '');
  assert.match(why({kind: 'CREDIT_NOTE'}), /πιστωτικό/); assert.match(why({supplierTaxId: '123'}), /προμηθευτή/); assert.match(why({}, '094043325'), /άλλο ΑΦΜ/); assert.match(why({net: 12, gross: 13.3}), /10\.00 € και το τιμολόγιο γράφει 12\.00/);
  assert.match(why({gross: 12}), /δεν βγάζουν το σύνολο/); assert.match(why({date: '2026-02-31'}), /ημερομηνία/); assert.match(why({date: '2027-03-01'}), /μέλλον/); assert.match(why({lines: [line({net: null})]}), /δεν διαβάζεται/); assert.match(why({lines: []}), /είδη/);
  const filler = Array.from({length: 40}, (_, i) => [`ΑΛΛΟ ΠΡΟΙΟΝ ${i}`, String(i), '', '1,0', '0,5']);
  const cards = buildCards({items: {cols: ['Περιγραφή', 'Εσωτ. κωδικός', 'Κατηγορία', 'Πώληση (με ΦΠΑ)', 'Τελ. αγορά (με εκπτ)'], rows: [['KEΦIP ΦPAOYΛA 330ML', '7', 'Γ', '2,0', '1,0'], ['ΚΕΦΙΡ ΦΡΑΟΥΛΑ 500ML', '8', 'Γ', '3,0', '1,5'], ['ΚΕΦΙΡ ΡΟΔΙ 330ML', '9', 'Γ', '2,0', '1,0'], ...filler]}});
  const hit = matchLine(line(), cards); assert.deepEqual([hit.state, hit.card.code], ['FOUND', '7']);
  assert.notEqual(matchLine(line({net: 60}), cards).state, 'FOUND'); assert.notEqual(matchLine(line({uncertain: true}), cards).state, 'FOUND'); assert.equal(matchLine(line({name: 'ΚΕΦΙΡ 330ML'}), cards).state, 'PENDING'); assert.equal(matchLine(line({name: 'ΟΔΟΝΤΟΚΡΕΜΑ'}), cards).state, 'NEW');
  const near = (name, ...rows) => matchLine(line({name, net: null}), buildCards({items: {cols: ['Περιγραφή'], rows: [...rows, ...filler.map(f => [f[0]])].map(x => [x].flat())}})).state;
  assert.equal(near('MILKO FREE 450ML', ['MILKO 450ML'], ['COLA FREE 1L']), 'PENDING'); assert.equal(near('ALOE ΑΝΑΝΑΣ 500ML', ['ALOE ΡΟΔΙ 500ML']), 'PENDING'); assert.notEqual(near('BARISTA GOLD 0% 1L', ['BARISTA GOLD 3,6% 1L']), 'FOUND'); assert.equal(near('BARISTA GOLD 0% 1L', ['BARISTA GOLD 0% 1L']), 'FOUND');
  assert.deepEqual(['ΤΔΑ 31390', 'Σ10_ΤΔΑ 84604', '55', '55/2026', '55-2026', 'Α', null].map(numberOf), ['31390', '84604', '55', '', '', '', '']);
  const old = {cols: ['Προμηθευτής', 'ID', 'Περιγραφή είδους', 'Ποσότητα', 'Σύνολο (Χ)'], rows: [['Α', '7', 'ΚΕΦΙΡ ΡΟΔΙ 330ML', '10', '10']]}, soap = {supplierName: 'Α', lines: [line({name: 'ΟΔΟΝΤΟΚΡΕΜΑ'})]};
  assert.equal(matchPhoto(soap, {history: old})[0].state, 'UNREAD'); assert.equal(matchPhoto(soap, {history: old, items: {cols: ['Περιγραφή'], rows: [['ΚΕΦΙΡ ΡΟΔΙ 330ML']]}})[0].state, 'NEW');
  const sent = [], reader = createPhotoReader({env: {OPENAI_API_KEY: 'k'}, alert: async () => null, transport: async (_u, o) => {sent.push(JSON.parse(o.body)); return new Response(JSON.stringify({status: 'completed', output: [{content: [{type: 'output_text', text: sent.length === 1 ? JSON.stringify(p) : '{}'}]}], usage: {input_tokens: 5, output_tokens: 6}}));}});
  const out = await reader([Buffer.from('x'), Buffer.from('y')]); assert.equal(out.photo.number, '5'); assert.equal(sent[0].store, false); assert.equal(sent[0].input[0].content.filter(c => c.type === 'input_image').length, 2);
  await assert.rejects(reader([Buffer.from('x')]), /ξανά/); await assert.rejects(createPhotoReader({env: {}})([]), /δεν είναι ενεργό/);
});

const MY = ['Κατάσταση', 'Λόγος', 'ΜΑΡΚ', 'ΑΦΜ', 'Προμηθευτής', 'Σειρά', 'Αριθμός', 'Ημερομηνία', 'Τύπος', 'Καθαρή', 'ΦΠΑ', 'Σύνολο', 'Κωδικός είδους', 'Είδος', 'Σχόλιο', 'Ποσότητα', 'ΜΜ', 'Αξία', 'ΦΠΑ %'];
const myRow = (mark, head, lines, state = 'ΛΕΙΠΕΙ') => lines.map(l => [state, '', mark, '094043325', 'ΚΑΦΕΣ ΑΕ', 'ΤΔΑ', ...head, ...l]);
const coffee = myRow('400', ['18602', '28/12/2026', '1.1', '1.245,98 €', '33,27 €', '1.279,25 €'], [['FR1610', 'ΧΑΡΤΙΝΑ 8OZ (100ΤΕΜ)', '', '2', 'Τεμάχια', '11,70 €', '24'], ['ES01000', 'ESPRESSO 3KGR. CLASSIC TIN', '', '9,000', 'Κιλά', '1.234,28 €', '13']]);
const soap = myRow('401', ['13999', '28/12/2026', '1.1', '58,76 €', '7,64 €', '66,40 €'], [['', '', '', '1', 'Τεμάχια', '58,76 €', '13']]);

test('photos: Claude reads first when its key is set, the other service is the backup', async () => {
  const p = {kind: 'INVOICE', supplierName: 'Α', supplierTaxId: '094043325', customerTaxId: '801770043', customerName: null, number: '5', date: '2026-12-28', net: 10, vat: 1.3, gross: 11.3, lines: [], notes: null}, logs = [];
  const run = async (reply, env = {INVOICEPASS_CLAUDE_KEY: 'c', OPENAI_API_KEY: 'k'}) => {const sent = []; const read = createPhotoReader({env, alert: async () => null, log: (...x) => logs.push(x.join(' ')), transport: async (url, o) => {sent.push({host: new URL(url).host, body: JSON.parse(o.body), headers: o.headers});
    return url.includes('anthropic') ? reply() : new Response(JSON.stringify({status: 'completed', output: [{content: [{type: 'output_text', text: JSON.stringify({...p, number: '6'})}]}]}));}}); const got = await read([Buffer.from('x'), Buffer.from('y')]).catch(e => e); return {got, sent};};
  const ok = (stop = 'end_turn') => () => new Response(JSON.stringify({stop_reason: stop, content: [{type: 'text', text: JSON.stringify(p)}], usage: {input_tokens: 5, output_tokens: 6}}));
  const one = await run(ok()); assert.deepEqual([one.got.photo.number, one.got.usage.model, one.sent.length, one.sent[0].host], ['5', 'claude-sonnet-5-6', 1, 'api.anthropic.com']); assert.equal(one.sent[0].body.messages[0].content.filter(c => c.type === 'image').length, 2); assert.equal(one.sent[0].headers['x-api-key'], 'c');
  for (const bad of [ok('max_tokens'), () => new Response(JSON.stringify({error: {type: 'billing_error', message: 'secret-text'}}), {status: 402}), () => {throw new TypeError('fetch failed');}]) {const b = await run(bad); assert.deepEqual([b.got.photo.number, b.sent.map(x => x.host)], ['6', ['api.anthropic.com', 'api.openai.com']]);}
  assert.equal(logs.length, 3); assert.match(logs[1], /402.*billing_error/); assert.doesNotMatch(logs.join(), /secret-text/);
  const only = await run(() => {throw new TypeError('fetch failed');}, {INVOICEPASS_CLAUDE_KEY: 'c'}); assert.match(only.got.message, /δεν απάντησε/); assert.equal(only.got.retry, true);
});

test('myDATA: lines become an invoice, kilos become pieces only when they divide exactly, amount-only asks for a photo', () => {
  const [c, s] = myDataInvoices({cols: MY, rows: [...coffee, ...soap]}, '801770043');
  assert.deepEqual(c.why, []); assert.deepEqual([c.photo.net, c.photo.gross, c.photo.date, c.photo.lines.map(l => [l.quantity, l.net, l.vatRate, l.uncertain])], [1245.98, 1279.25, '2026-12-28', [[2, 11.7, 24, false], [3, 1234.28, 13, false]]]);
  assert.equal(c.photo.lines[1].name, 'ESPRESSO 3KGR. CLASSIC TIN'); assert.deepEqual([s.why, s.photo.lines, s.blank], [[AMOUNT_ONLY], [], true]);
  assert.equal(myDataInvoices({cols: MY, rows: [...coffee, ...myRow('400', ['18602', '28/12/2026', '1.1', '1.245,98 €', '33,27 €', '1.279,25 €'], [['', '', '', '', '', '1.245,98 €', '']])]}, null)[0].photo.lines.length, 2);
  const [odd] = myDataInvoices({cols: MY, rows: myRow('402', ['1', '28/12/2026', '1.1', '10,00 €', '1,30 €', '11,30 €'], [['', 'ΚΟΥΛΟΥΡΙΝΙΑ', '', '2,350', 'Κιλά', '10,00 €', '13']])}, '801770043');
  assert.deepEqual([odd.photo.lines[0].quantity, odd.photo.lines[0].uncertain], [2.35, true]);
  assert.match(myDataInvoices({cols: MY, rows: myRow('403', ['1', '28/12/2026', '1.1', '12,00 €', '1,56 €', '13,56 €'], [['', 'Α', '', '1', 'Τεμάχια', '10,00 €', '13']])}, '801770043')[0].why.join(), /10\.00 €/);
  assert.deepEqual(myDataInvoices({cols: ['Κατάσταση', 'Αριθμός'], rows: [['ΛΕΙΠΕΙ', '7']]}, null), []);
});

test('supplier codes are learned from invoices already entered, same price finds the card, number and ounces separate sizes', () => {
  const cols = ['Προμηθευτής', 'ID', 'Ημερομηνία', 'Περιγραφή είδους', 'Ποσότητα', 'ΜΜ', 'Σύνολο (Χ)', 'ΔΩΡΟ'], buy = (s, day, n, q, t) => [s, '1', `${day}/12/2026 7:50:30 μμ`, n, q, 'TEM', t, 'False'], l = (code, name, quantity, net) => ({code, name, quantity, net, unit: null, piecesPerUnit: null, vatRate: 13, uncertain: false});
  const past = [{supplierName: 'FAMIGLIA DI PASTA ABEE', date: '2026-12-02', lines: [l('000.658', 'ΦΛΟΓΕΡΑ ΜΠΕΙΚΟΝ 210 γρ', 30, 25.15), l('000.392', 'ΦΛΟΓΕΡΑ 210 ΓΡ', 30, 22.8), l('9', 'ΝΕΡΟ Τ.24', 2, 4.2), l('7', 'ΙΔΙΟ Α', 5, 3), l('8', 'ΙΔΙΟ Β', 5, 3)]}];
  const history = {cols, rows: [buy('FAMIGLIA DI PASTA Α.Β.Ε.Ε', 2, 'ΦΛΟΓΕΡΑ ΣΠΕΣΙΑΛ', '30,000', '25,152'), buy('FAMIGLIA DI PASTA Α.Β.Ε.Ε', 2, 'ΦΛΟΓΕΡΑ ΜΕ PHILADELPHIA', '30,000', '22,800'), buy('FAMIGLIA DI PASTA Α.Β.Ε.Ε', 2, 'ΝΕΡΟ 500ML', '48,000', '4,200'), buy('FAMIGLIA DI PASTA Α.Β.Ε.Ε', 2, 'ΚΑΡΤΑ Α', '5,000', '3,000'), buy('FAMIGLIA DI PASTA Α.Β.Ε.Ε', 2, 'ΚΑΡΤΑ Β', '5,000', '3,000'), buy('ΑΛΛΟΣ', 2, 'ΞΕΝΟ', '30,000', '25,150')]};
  const got = learnCards(past, history); assert.deepEqual(got.map(x => [x.code, x.card, x.pieces]), [['000658', 'ΦΛΟΓΕΡΑ ΣΠΕΣΙΑΛ', 1], ['000392', 'ΦΛΟΓΕΡΑ ΜΕ PHILADELPHIA', 1], ['9', 'ΝΕΡΟ 500ML', 24]]);
  assert.deepEqual(learnCards([{...past[0], date: '2026-10-02'}], history), []); assert.deepEqual(learnCards([{...past[0], supplierName: 'ΑΣΧΕΤΟΣ', lines: past[0].lines.slice(0, 2)}], history), []); assert.deepEqual(learnCards(past, null), []);
  const one = matchPhoto({supplierName: 'FAMIGLIA', lines: [l('000.658', 'ΦΛΟΓΕΡΑ ΜΠΕΙΚΟΝ 210 γρ', 3, 2.6)]}, {history}, got)[0]; assert.deepEqual([one.state, one.card.name, one.by], ['FOUND', 'ΦΛΟΓΕΡΑ ΣΠΕΣΙΑΛ', 'PAST']);
  const items = rows => buildCards({items: {cols: ['Περιγραφή', 'Τελ. αγορά (με εκπτ)'], rows: [...rows, ...Array.from({length: 40}, (_, i) => [`ΑΛΛΟ ΠΡΟΙΟΝ ${i}`, '0,5'])]}});
  const pana = matchLine(l(null, 'ΠΑΝΑ SOFT LINE No3 10Τ (15Π/ΔΕΜΑ)', 6, 22.08), items([['ΠΑΝΑ SOFT LINE NO2 10TMX', '3,51'], ['ΠΑΝΑ SOFT LINE NO3 10TMX', '3,68'], ['ΠΑΝΑ SOFT LINE NΟ4 10ΤΜΧ', '3,98']])); assert.equal((pana.card ?? pana.likely).name, 'ΠΑΝΑ SOFT LINE NO3 10TMX');
  const cup = matchLine(l(null, 'ΧΑΡΤΙΝΑ ΜΟΝΟΤΟΙΧΑ 8OZ (100ΤΕΜ)', 2, 11.7), items([['ΧΑΡΤΙΝΑ ΜΟΝΟΤΟΙΧΑ 4OZ 100ΤΜΧ', '3,69'], ['ΧΑΡΤΙΝΑ ΜΟΝΟΤΟΙΧΑ 8OZ 100ΤΜΧ', '5,85']])); assert.deepEqual([cup.state, cup.card.name], ['FOUND', 'ΧΑΡΤΙΝΑ ΜΟΝΟΤΟΙΧΑ 8OZ 100ΤΜΧ']);
  // Άλλη γεύση με την ίδια τιμή: το πολύ πρόταση, ποτέ μόνο του
  assert.notEqual(matchLine(l(null, 'LIFE TSAI ΙΒΙΣΚΟΣ 500ML', 2, 2.06), items([['LIFE TSAI ΦΡΑΟΥΛΑ 500ML', '1,03']])).state, 'FOUND');
});

test('pass: the Kiosk Manager builds the draft, except when two lines share a card', () => {
  const l = (name, quantity, net, extra = {}) => ({code: 'Κ1', name, quantity, net, unit: null, piecesPerUnit: null, vatRate: 13, uncertain: false, ...extra}), card = (name, pieces = 1) => ({state: 'FOUND', card: {name, code: '7', cost: 0.5}, pieces});
  const p = lines => ({supplierName: 'Α', supplierTaxId: '094043325', number: '5', date: '2026-12-28', net: 10, vat: 1.3, gross: 11.3, lines}), make = (lines, match) => photoInvoice(p(lines), match, {mark: '400001234567890'}).invoice;
  const one = make([l('Α', 10, 5), l('Β', 10, 5)], [card('Α'), card('Β')]); assert.deepEqual([one.Mark, one.Lines[0].OldCost], ['400001234567890', 0.5]); assert.equal(batchInput.safeParse({invoices: [one]}).success, true);
  const water = make([l('ΝΕΡΟ Τ.24', 1, 10)], [card('ΝΕΡΟ', 24)]); assert.deepEqual([water.Mark, water.Lines[0].Qty], ['400001234567890', 24]); assert.equal(make([l('Α', 10, 5), l('Α', 10, 5)], [card('Α'), card('Α')]).Mark, undefined);
});

test('pass: when the Kiosk Manager knows every code nobody picks cards', () => {
  const l = (code, name, quantity, net, known = true) => ({code, name, quantity, net, unit: null, piecesPerUnit: null, vatRate: 13, uncertain: false, known}), mark = '400001234567890';
  const p = lines => ({supplierName: 'Α', supplierTaxId: '094043325', number: '5', date: '2026-12-28', net: 10, vat: 1.3, gross: 11.3, lines}), near = {name: 'ΝΕΡΟ', code: '7', cost: 0.09};
  const all = [{state: 'PENDING', card: null, near: [near], likely: near, pieces: 1}, {state: 'FOUND', card: {name: 'ΓΑΛΑ', code: '8', cost: 1}, near: [], pieces: 2, by: 'PAST'}], two = p([l('Κ1', 'ΖΑΓΟΡΙ Τ.24', 3, 6), l('Κ2', 'ΓΑΛΑ', 2, 4)]);
  assert.deepEqual(kioskMatch(two, all, mark).map(m => m.state), ['KIOSK', 'FOUND']); assert.equal(kioskMatch(two, all, null), all);
  const got = photoInvoice(two, kioskMatch(two, all, mark), {mark}).invoice; assert.deepEqual([got.Mark, got.Lines[0].Kiosk, got.Lines[0].Code, got.Lines[0].OldCosts, got.Lines[1].Kiosk], [mark, true, 'Κ1', [{Name: 'ΝΕΡΟ', Cost: 0.09}], true]); assert.equal(batchInput.safeParse({invoices: [got]}).success, true);
  // Ένας άγνωστος κωδικός: το Kiosk Manager δεν φτιάχνει πρόχειρο, άρα χρειάζεται κάρτα
  const one = p([l('Κ1', 'ΖΑΓΟΡΙ Τ.24', 3, 6, false), l('Κ2', 'ΓΑΛΑ', 2, 4)]); assert.equal(kioskMatch(one, all, mark), all); assert.match(photoInvoice(one, all, {mark}).why[0], /δεν έχει κάρτα/);
  // Ίδια κάρτα σε δύο γραμμές: δεν ενώνονται, γιατί το Kiosk Manager τις κρατά χωριστά
  const same = photoInvoice(two, [all[1], all[1]], {mark}).invoice; assert.deepEqual([same.Mark, same.Lines.length, same.Lines.every(x => x.Kiosk)], [mark, 2, true]);
});

test('pass: remembers how many pieces the same code gave last time', () => {
  const history = {cols: ['Προμηθευτής', 'ID', 'Ημερομηνία', 'Περιγραφή είδους', 'Ποσότητα', 'Σύνολο (Χ)', 'ΔΩΡΟ'], rows: [['ALFA TASTY', '1', '7/12/2026 5:43:01 μμ', 'MINI ΚΡΟΥΑΣΑΝ ΜΗΛΟ', '117,000', '24,557013000', 'False'], ['ALFA TASTY', '2', '7/12/2026 5:43:01 μμ', 'ΜΠΟΥΓΑΤΣΑ ΤΥΡΙ', '19,000', '39,520000000', 'False']]};
  const l = (code, name, quantity, net) => ({code, name, quantity, net, unit: null, piecesPerUnit: null, vatRate: 13, uncertain: false, known: true}), a = l('070103', 'ΜΙΝΙ ΚΡΟΥΑΣΑΝ ΜΗΛΟ 5k', 5, 24.55), past = [{supplierName: 'ALFA TASTY ΕΠΕ', date: '2026-12-04', lines: [a, l('220103', 'ΜΠΟΥΓΑΤΣΑ ΤΥΡΙ 19Τ', 19, 39.52)]}];
  assert.deepEqual(learnCards(past, history).map(x => x.card), ['ΜΠΟΥΓΑΤΣΑ ΤΥΡΙ']); const before = learnCards(past, history, true), m = [{state: 'NEW', card: null, near: [], pieces: 1, by: null}];
  const p = x => ({supplierName: 'ALFA', supplierTaxId: '094043325', number: '6', date: '2026-12-29', net: x.net, vat: 3.19, gross: Math.round((x.net + 3.19) * 100) / 100, lines: [x]}), mark = '400001234567890';
  assert.deepEqual(withBefore(p(a), m, before)[0].before, {card: 'MINI ΚΡΟΥΑΣΑΝ ΜΗΛΟ', pieces: 117}); assert.equal(withBefore(p({...a, quantity: 10}), m, before)[0].before, undefined);
  const got = photoInvoice(p(a), kioskMatch(p(a), withBefore(p(a), m, before), mark), {mark}).invoice; assert.deepEqual([got.Lines[0].Qty, got.Lines[0].Before], [5, {Name: 'MINI ΚΡΟΥΑΣΑΝ ΜΗΛΟ', Qty: 117}]); assert.equal(batchInput.safeParse({invoices: [got]}).success, true);
  // Πακέτο ποτήρια = 100 τμχ, όπως το όρισε ο χρήστης: το πρόγραμμα διορθώνει το πρόχειρο σε 200
  const cups = p({...a, quantity: 2, net: 11.7}), set = pieces => photoInvoice(cups, [{state: 'FOUND', card: {name: 'ΠΟΤΗΡΙ 8OZ', code: '1', cost: 5.85}, near: [], pieces, by: 'CHOICE'}], {mark}).invoice; assert.equal(set(100).Lines[0].Want, 200); assert.equal(set(1).Lines[0].Want, undefined); assert.equal(batchInput.safeParse({invoices: [set(100)]}).success, true);
});

test('photos: pages of one invoice join, kilos become pieces', () => {
  const l = (name, net, extra = {}) => ({code: null, name, quantity: 1, unit: 'τεμ', piecesPerUnit: null, net, vatRate: 13, uncertain: false, ...extra}), page = x => ({kind: 'INVOICE', supplierName: 'Α', supplierTaxId: '094043325', customerTaxId: '801770043', customerName: null, number: '5', date: '2026-12-28', net: null, vat: null, gross: null, notes: null, ...x});
  const all = joinPages([page({lines: [l('Α', 4), l('Α', 4)]}), page({net: 10, vat: 1.3, gross: 11.3, lines: [l('Α', 4), l('Β', 2)]})]);
  assert.deepEqual([all.gross, all.lines.map(x => x.name)], [11.3, ['Α', 'Α', 'Β']]); assert.deepEqual(checkPhoto(all, {taxId: '801770043'}), []);
  const [tin, loose] = toPieces(page({lines: [l('ESPRESSO 3KGR', 428.43, {quantity: 18, unit: 'Κιλά'}), l('ΝΗΣΙΩΤΙΚΟ', 26.8, {quantity: 4, unit: 'ΚΙΛ'})]})).lines; assert.deepEqual([tin.quantity, tin.uncertain, loose.quantity, loose.uncertain], [6, false, 4, true]);
});

test('compare: photos against myDATA, wrong tax id still matches, passed ones are counted', () => {
  const f = (number, gross, extra = {}) => ({kind: 'INVOICE', supplierName: 'Α', supplierTaxId: '094043325', number, date: '2026-12-28', gross, ...extra});
  const out = compareSources({store: 'ΚΑΤ', from: '2026-12-01', digital: [{f: f('18624', 592.81)}, {f: f('7', 5)}, {f: f('8', 5, {date: '2026-11-01'})}],
    photos: [{f: f('0018624', 592.81, {supplierTaxId: '094142360'}), gone: true}, {f: f('31', 1250.5), pass: 'DONE'}, {f: f('32', 9)}, {f: f('32', 9), gone: true}, {f: f('33', 9, {kind: 'CREDIT_NOTE'})}]});
  assert.deepEqual(out.counts, {myData: 2, both: 1, photoOnly: 2, photoOnlyPassed: 1, myDataOnly: 1}); assert.deepEqual(out.photoOnly.map(x => [x.number, x.state]), [['31', 'DONE'], ['32', null]]);
  assert.match(out.text, /ΔΕΝ ΚΑΤΕΒΗΚΑΝ ΣΤΟ myDATA \(2\), πέρασαν από φωτογραφία 1/); assert.match(out.text, /Α 31, 28\/12\/2026, 1\.250,50 €: πέρασε από φωτογραφία/);
  assert.match(compareSources({from: '2026-12-01', digital: null, photos: [{f: f('1', 2)}]}).text, /δεν έχει myDATA/);
});

test('InvoicePass over HTTP/PG: pairing once, own store only, one runner, repeatable result', {skip: !isolated()}, async () => {
  const {PrismaClient} = await import('@prisma/client'), admin = new PrismaClient(), schema = 'invoicepass_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('schema', schema);
  const db = new PrismaClient({datasources: {db: {url: url.href}}}); let server;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    await db.$executeRawUnsafe(`CREATE TABLE "Company"("id" text PRIMARY KEY,"taxId" text,"active" boolean)`);
    await db.$executeRawUnsafe(`CREATE TABLE "Store"("id" text PRIMARY KEY,"name" text,"companyId" text,"active" boolean)`);
    await db.$executeRaw`INSERT INTO "Company" VALUES ('a',NULL,true),('b',NULL,true)`;
    await db.$executeRaw`INSERT INTO "Store" VALUES ('kat','ΚΑΤ','a',true),('other','ΑΛΛΟ','a',true),('foreign','ΞΕΝΟ','b',true)`;
    const users = {owner: {id: 'u1', role: 'OWNER', companyId: 'a'}, foreign: {id: 'u2', role: 'OWNER', companyId: 'b'}, manager: {id: 'u3', role: 'MANAGER', companyId: 'a', storeId: 'kat'},
      staff: {id: 'u4', role: 'OWNER', companyId: 'a', staffAccess: true}, pos: {id: 'u5', role: 'OWNER', companyId: 'a', tokenType: 'STORE_OPERATOR'}, root: {id: 'u6', role: 'SUPER_ADMIN'}};
    const authenticate = (req, res, next) => {req.user = users[req.get('x-user')]; return req.user ? next() : res.sendStatus(401);};
    const names = {kat: 'ΚΑΤ', other: 'ΑΛΛΟ', foreign: 'ΞΕΝΟ'}, company = {kat: 'a', other: 'a', foreign: 'b'};
    const wrapped = new Proxy(db, {get: (t, k) => k === 'store' ? {findFirst: async ({where}) => names[where.id] ? {id: where.id, companyId: company[where.id], name: names[where.id]} : null,
      findUnique: async ({where}) => ({name: names[where.id]})} : typeof t[k] === 'function' ? t[k].bind(t) : t[k]});
    const reads = [], photo = {kind: 'INVOICE', supplierName: 'ΠΡΟΜΗΘΕΥΤΗΣ Α.Ε.', supplierTaxId: 'EL 094043325', customerTaxId: '801770043', customerName: 'ΒΟΥΛΑ', number: '55', date: '2026-12-28', net: 10, vat: 1.3, gross: 11.3, notes: null,
      lines: [{code: 'A', name: 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330ml', quantity: 10, unit: 'ΤΕΜ', piecesPerUnit: null, net: 10, vatRate: 13, uncertain: false}]};
    const app = express(); app.use(express.json({limit: '12mb'})); app.use('/ip', createInvoicePassRouter({db: wrapped, authenticate, stores: () => new Set(['kat', 'foreign']), publicOrigin: 'https://test.local', readPhoto: async images => {reads.push(images.length); if (reads.length === 2) throw Object.assign(new Error('Δεν διαβάστηκε.'), {retry: false}); return {photo, usage: {model: 'x', input: 1, output: 1}};}}));
    app.use((error, _req, res, _next) => res.status(500).json({error: error.message}));
    server = app.listen(0, '127.0.0.1'); await new Promise(resolve => server.once('listening', resolve));
    const call = async (method, path, {user, token, body} = {}) => {
      const r = await fetch(`http://127.0.0.1:${server.address().port}/ip${path}`, {method, headers: {'content-type': 'application/json', ...(user ? {'x-user': user} : {}), ...(token ? {authorization: `Bearer ${token}`} : {})}, body: body ? JSON.stringify(body) : undefined});
      return {status: r.status, data: await r.json().catch(() => null)};
    };
    for (const user of ['manager', 'staff', 'pos']) assert.equal((await call('GET', '/stores/kat/overview', {user})).status, 403);
    assert.equal((await call('GET', '/stores/kat/overview')).status, 401);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'foreign'})).status, 404);
    assert.equal((await call('GET', '/stores/other/overview', {user: 'owner'})).status, 404);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'root'})).status, 200);

    // Κατάστημα έξω από τη λίστα: το ανοίγει μόνο ο Super Admin, και μετά το βλέπει ο Ιδιοκτήτης του
    assert.equal((await call('POST', '/stores/other/devices', {user: 'owner', body: {name: 'X'}})).status, 404);
    const opened = await call('POST', '/stores/other/devices', {user: 'root', body: {name: 'Laptop'}}); assert.equal(opened.status, 201);
    assert.equal((await call('GET', '/stores/other/overview', {user: 'owner'})).status, 404);
    const second2 = await call('POST', '/device/pair', {body: {code: opened.data.pairingCode}}); assert.equal(second2.data.store, 'ΑΛΛΟ');
    assert.equal((await call('POST', '/device/next', {token: second2.data.deviceToken})).data.store, 'ΑΛΛΟ');
    assert.equal((await call('GET', '/stores/other/overview', {user: 'owner'})).status, 200); assert.equal((await call('GET', '/stores/other/overview', {user: 'foreign'})).status, 404);
    const mine2 = await call('POST', '/stores/other/reads', {user: 'owner', body: {what: ['mydata']}}); assert.equal(mine2.status, 201);
    await call('POST', `/device/reads/${mine2.data.readId}/start`, {token: second2.data.deviceToken});
    assert.deepEqual((await call('POST', `/device/reads/${mine2.data.readId}/result`, {token: second2.data.deviceToken, body: {ok: true, log: '', data: {mydata: {cols: ['Κατάσταση', 'Αριθμός'], rows: [['ΛΕΙΠΕΙ', '7']]}}}})).data.counts, {mydata: 1});
    assert.deepEqual((await call('GET', `/stores/other/reads/${mine2.data.readId}?set=mydata&q=ΛΕΙΠΕΙ`, {user: 'owner'})).data.rows, [['ΛΕΙΠΕΙ', '7']]);

    {
      // Το κατάστημα ζητά μόνο του myDATA: ό,τι λείπει μπαίνει στη λίστα, ό,τι περάστηκε φεύγει, τα είδη δεν χάνονται όσα διαβάσματα κι αν γίνουν
      assert.equal((await call('POST', '/device/reads', {token: second2.data.deviceToken})).status, 409); assert.equal((await call('POST', '/device/reads', {token: second2.data.deviceToken, body: {peek: true}})).data.fresh, true);
      const mc = (await call('POST', '/clients', {user: 'root', body: {name: 'MYDATA', taxId: '801770043'}})).data.storeId, md = await call('POST', `/stores/${mc}/devices`, {user: 'root', body: {name: 'Χ'}});
      const tk = (await call('POST', '/device/pair', {body: {code: md.data.pairingCode}})).data.deviceToken, read = async (data, want) => {
        const a = await call('POST', '/device/reads', {token: tk}); assert.equal(a.data.read.what, want); assert.equal((await call('POST', '/device/reads', {token: tk})).data.read.readId, a.data.read.readId);
        await call('POST', `/device/reads/${a.data.read.readId}/start`, {token: tk}); assert.equal((await call('POST', `/device/reads/${a.data.read.readId}/result`, {token: tk, body: {ok: true, log: '', data}})).status, 200);
        return (await call('POST', '/device/photos', {token: tk})).data.photos;
      };
      const tableOf = {cols: ['Περιγραφή', 'Εσωτ. κωδικός', 'Κατηγορία', 'Υποκατηγορία', '% ΦΠΑ', 'Τελ. αγορά (με εκπτ)', 'Πώληση (με ΦΠΑ)'], rows: [['ESPRESSO 3KG', '11', 'Κ', 'Κ', '13', '400', '600'], ['ΠΟΤΗΡΙ 8OZ', '12', 'Κ', 'Κ', '24', '5,85', '9']]};
      let found = await read({items: tableOf, mydata: {cols: MY, rows: [...coffee, ...soap]}}, 'history,items,mydata');
      assert.deepEqual(found.map(p => [p.number, p.source, p.lines]).sort(), [['13999', 'MYDATA', 0], ['18602', 'MYDATA', 2]]);
      for (let i = 0; i < 3; i++) found = await read({mydata: {cols: MY, rows: [...coffee, ...myRow('401', ['13999', '28/12/2026', '1.1', '58,76 €', '7,64 €', '66,40 €'], [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ')]}}, 'mydata');
      assert.deepEqual(found.map(p => p.number), ['18602']); const mp = `/device/photos/${found[0].photoId}`;
      for (const [line, card] of [[0, 'ΠΟΤΗΡΙ 8OZ'], [1, 'ESPRESSO 3KG']]) assert.equal((await call('POST', mp + '/choose', {token: tk, body: {line, card, pieces: 1}})).status, 200);
      const went = await call('POST', mp + '/pass', {token: tk, body: {sure: true}}); assert.equal(went.status, 201);
      const wb = (await call('POST', '/device/next', {token: tk})).data.batch; assert.deepEqual(wb.Invoices[0].Lines.map(l => [l.Name, l.Qty, l.Total, l.Code]), [['ΠΟΤΗΡΙ 8OZ', 2, 11.7, 'FR1610'], ['ESPRESSO 3KG', 3, 1234.28, 'ES01000']]);
      // Θυμάται πού έχει μείνει: αρχή του καταστήματος, και όσα έχουν ήδη διαβαστεί δεν ξανανοίγουν
      const begun = async () => {const a = await call('POST', '/device/reads', {token: tk}), b = await call('POST', `/device/reads/${a.data.read.readId}/start`, {token: tk}); await call('POST', `/device/reads/${a.data.read.readId}/result`, {token: tk, body: {ok: false, log: '', data: {}}}); return b.data;};
      assert.deepEqual([(await begun()).from, (await begun()).have], [null, ['400']]); assert.equal((await call('POST', `/clients/${mc}/start-date`, {user: 'owner', body: {startDate: '2026-11-28'}})).status, 403); assert.equal((await call('POST', `/clients/${mc}/start-date`, {user: 'root', body: {startDate: '2026-02-31'}})).status, 400);
      assert.equal((await call('POST', `/clients/${mc}/start-date`, {user: 'root', body: {startDate: '2026-12-28'}})).status, 200); assert.equal((await begun()).from, '2026-12-28');
      found = await read({mydata: {cols: MY, rows: [...coffee.map(r => r.map((v, i) => (i > 11 ? '' : v))), ...myRow('403', ['9', '27/12/2026', '1.1', '4,00 €', '0,52 €', '4,52 €'], [['', 'Α', '', '1', 'Τεμάχια', '4,00 €', '13']])]}}, 'mydata'); assert.deepEqual(found.map(p => [p.number, p.lines]), [['18602', 2]]);
      assert.equal((await call('GET', '/clients', {user: 'root'})).data.clients.find(c => c.storeId === mc).startDate, '2026-12-28');
      await call('POST', mp + '/dismiss', {token: tk}); assert.deepEqual(await read({mydata: {cols: MY, rows: coffee}}, 'mydata'), []);
      // Περασμένο με τα είδη του: δεν φαίνεται, δεν ξαναδιαβάζεται, και ο κωδικός του προμηθευτή βρίσκει την κάρτα στο επόμενο. Αν σβηστεί από το Kiosk Manager, ξαναλείπει.
      const head = (n, day) => [n, `${day}/12/2026`, '1.1', '10,00 €', '1,30 €', '11,30 €'], sold = [['Κ-77', 'ΑΚΑΤΑΝΟΗΤΟ ΟΝΟΜΑ', '', '20', 'Τεμάχια', '10,00 €', '13']], old = state => myRow('404', head('71', 28), sold, state), next = myRow('405', head('72', 29), sold);
      const bought = {cols: ['Προμηθευτής', 'ID', 'Ημερομηνία', 'Περιγραφή είδους', 'Ποσότητα', 'Σύνολο (Χ)', 'ΔΩΡΟ'], rows: [['ΚΑΦΕΣ Α.Ε.', '12', '28/12/2026 9:00:00 μμ', 'ΠΟΤΗΡΙ 8OZ', '20,000', '10,0000', 'False']]};
      const cheap = {...tableOf, rows: [...tableOf.rows.slice(0, 1), ['ΠΟΤΗΡΙ 8OZ', '12', 'Κ', 'Κ', '13', '0,5', '1']]};
      found = await read({items: cheap, history: bought, mydata: {cols: MY, rows: [...old('ΠΕΡΑΣΜΕΝΟ'), ...next]}}, 'mydata'); assert.deepEqual(found.map(p => p.number), ['72']);
      const learned = (await call('POST', `/device/photos/${found[0].photoId}`, {token: tk})).data.photo.lines[0]; assert.deepEqual([learned.state, learned.card.name, learned.by], ['FOUND', 'ΠΟΤΗΡΙ 8OZ', 'PAST']); assert.ok((await begun()).have.includes('404'));
      found = await read({mydata: {cols: MY, rows: [...myRow('404', head('71', 28), [['', '', '', '', '', '', '']]), ...next]}}, 'mydata'); assert.deepEqual(found.map(p => [p.number, p.lines]).sort(), [['71', 1], ['72', 1]]);
      found = await read({mydata: {cols: MY, rows: [...myRow('404', head('71', 28), [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ'), ...next]}}, 'mydata'); assert.deepEqual(found.map(p => p.number), ['72']); assert.ok((await begun()).have.includes('404'));
      // Όλοι οι κωδικοί γνωστοί στο Kiosk Manager: έτοιμο χωρίς καμία κάρτα, και περνούν όλα τα έτοιμα μαζί
      const big = '40000000000081', knownDoc = myRow(big, head('81', 29), [['ΞΞ-9', 'ΑΓΝΩΣΤΟ ΣΕ ΕΜΑΣ &amp; ΣΙΑ', '', '3', 'Τεμάχια', '10,00 €', '13']]), notKnown = myRow('40000000000082', head('82', 29), [['ΞΞ-8', 'ΑΛΛΟ ΑΓΝΩΣΤΟ', 'δεν βρέθηκε ο κωδικός τιμολογίου', '3', 'Τεμάχια', '10,00 €', '13']]);
      found = await read({mydata: {cols: MY, rows: [...knownDoc, ...notKnown]}}, 'mydata'); const id81 = found.find(p => p.number === '81').photoId, seen81 = (await call('POST', `/device/photos/${id81}`, {token: tk})).data.photo.lines[0]; assert.deepEqual([seen81.state, seen81.name], ['KIOSK', 'ΑΓΝΩΣΤΟ ΣΕ ΕΜΑΣ & ΣΙΑ']);
      const can = (await call('POST', '/device/ready', {token: tk, body: {go: false}})).data.ready; assert.ok(can.some(x => x.number === '81') && !can.some(x => x.number === '82'));
      const auto = async () => (await call('POST', '/device/ready', {token: tk, body: {go: false, sure: true}})).data.ready.map(x => x.number); assert.deepEqual(await auto(), ['81']);
      await db.$executeRawUnsafe(`UPDATE "InvoicePassBatch" SET "createdBy"='someone' WHERE "status"='READY'`);
      const sentAll = await call('POST', '/device/ready', {token: tk, body: {go: true, ids: [id81]}}); assert.equal(sentAll.status, 201); assert.equal((await call('POST', '/device/ready', {token: tk, body: {go: false}})).data.ready.some(x => x.number === '81'), false);
      // Δεύτερο τιμολόγιο πριν από το «Ναι»: μπαίνει στην ίδια παρτίδα. Αφού ξεκινήσει, ανοίγει νέα.
      const doc83 = n => myRow('4000000000008' + n, head('8' + n, 29), [['ΞΞ-9', 'ΑΓΝΩΣΤΟ ΣΕ ΕΜΑΣ', '', '3', 'Τεμάχια', '10,00 €', '13']]); found = await read({mydata: {cols: MY, rows: [...doc83(3), ...doc83(4)]}}, 'mydata'); const idOf = n => found.find(p => p.number === n).photoId;
      const joined = await call('POST', `/device/photos/${idOf('83')}/pass`, {token: tk, body: {}}); assert.equal(joined.status, 201); assert.deepEqual([joined.data.batchId, joined.data.invoiceCount], [sentAll.data.batchId, 2]);
      assert.equal((await call('POST', `/device/photos/${idOf('83')}/pass`, {token: tk, body: {}})).status, 409);
      await db.$executeRawUnsafe(`UPDATE "InvoicePassBatch" SET "status"='RUNNING' WHERE "id"='${sentAll.data.batchId}'`); const apart = await call('POST', `/device/photos/${idOf('84')}/pass`, {token: tk, body: {}}); assert.equal(apart.status, 201); assert.notEqual(apart.data.batchId, sentAll.data.batchId);
      await db.$executeRawUnsafe(`DELETE FROM "InvoicePassBatch" WHERE "id"='${apart.data.batchId}'`); await read({mydata: {cols: MY, rows: ['3', '4'].flatMap(n => myRow('4000000000008' + n, head('8' + n, 29), [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ'))}}, 'mydata');
      // Δοκιμάστηκε και δεν πέρασε: δεν ξαναπερνά ποτέ μόνο του, μόνο με το χέρι
      await db.$executeRawUnsafe(`UPDATE "InvoicePassBatch" SET "status"='PARTIAL' WHERE "payload"->'Invoices'->0->>'Number'='81'`); assert.deepEqual(await auto(), []); assert.ok((await call('POST', '/device/ready', {token: tk, body: {go: false}})).data.ready.some(x => x.number === '81'));
      // Στη μέση της παρτίδας, αλλά ο τελικός έλεγχος το είδε στα τιμολόγια: έχει περάσει
      const [due] = await db.$queryRawUnsafe(`SELECT i->>'Date' AS d FROM "InvoicePassBatch" b, jsonb_array_elements(b."payload"->'Invoices') i WHERE i->>'Number'='81'`), dayOf = d => d.replace(/^0/, '').replace('/0', '/'), offered = async () => (await call('POST', '/device/ready', {token: tk, body: {go: false}})).data.ready.some(x => x.number === '81');
      await db.$executeRaw`UPDATE "InvoicePassBatch" SET "log"=${'ΤΕΛΙΚΟΣ ΕΛΕΓΧΟΣ ΣΤΑ ΤΙΜΟΛΟΓΙΑ:\r\n   ΑΛΛΟΣ 181 ' + dayOf(due.d) + ' 7:05:00 πμ | 9,30 + 1,21'} WHERE "payload"->'Invoices'->0->>'Number'='81'`; assert.equal(await offered(), true);
      await db.$executeRaw`UPDATE "InvoicePassBatch" SET "log"=${'ΤΕΛΙΚΟΣ ΕΛΕΓΧΟΣ ΣΤΑ ΤΙΜΟΛΟΓΙΑ:\r\n   ΑΓΝΩΣΤΟΣ 81 ' + dayOf(due.d) + ' 7:05:00 πμ | 9,30 + 1,21'} WHERE "payload"->'Invoices'->0->>'Number'='81'`; assert.equal(await offered(), false);
      await db.$executeRawUnsafe(`DELETE FROM "InvoicePassBatch" WHERE "payload"->'Invoices'->0->>'Number'='81'`); await read({mydata: {cols: MY, rows: [...myRow(big, head('81', 29), [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ'), ...myRow('40000000000082', head('82', 29), [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ')]}}, 'mydata');
    }

    // Πελάτης μόνο του InvoicePass: χωρίς κατάστημα στο MyWorkStation, μόνο από Super Admin, σταματά όταν κλείσει η συνδρομή
    for (const user of ['owner', 'staff', 'pos', 'manager']) assert.equal((await call('GET', '/clients', {user})).status, 403);
    // Η σελίδα του Super Admin: λίστα και εγκατάσταση, με τα ίδια αρχεία που παίρνει η ενημέρωση
    assert.equal((await call('GET', '/clients/setup', {user: 'owner'})).status, 403); assert.deepEqual((await call('GET', '/clients', {user: 'root'})).data.stores.sort(), ['foreign', 'kat', 'other']);
    const kit = (await call('GET', '/clients/setup', {user: 'root'})).data, unzipped = await JSZip.loadAsync(Buffer.from(kit.content, 'base64')), rel = invoicePassRelease(); assert.equal(kit.version, rel.version);
    assert.deepEqual(Object.keys(unzipped.files).filter(n => !n.endsWith('/')).sort(), ['EGKATASTASI.cmd', 'InvoicePass.ps1', 'egkatastasi.ps1', 'ekkinisi.ps1', 'perasma.ps1', 'syndesi.ps1'].map(n => 'InvoicePass-Setup/' + n).sort());
    for (const f of rel.files) assert.equal((await unzipped.file('InvoicePass-Setup/' + f.name).async('nodebuffer')).toString('base64'), f.content);
    assert.deepEqual([...(await unzipped.file('InvoicePass-Setup/egkatastasi.ps1').async('nodebuffer')).subarray(0, 3)], [0xef, 0xbb, 0xbf]); assert.match(await unzipped.file('InvoicePass-Setup/EGKATASTASI.cmd').async('string'), /^@echo off\r\n/);
    assert.equal((await call('POST', '/clients', {user: 'root', body: {name: 'ΒΟΥΛΑ', taxId: '12'}})).status, 400);
    const client = await call('POST', '/clients', {user: 'root', body: {name: 'Κυλικείο Βούλας', taxId: '801770043'}}); assert.equal(client.status, 201);
    assert.equal((await call('POST', '/clients', {user: 'root', body: {name: 'ΚΥΛΙΚΕΙΟ ΒΟΥΛΑΣ', taxId: '801770043'}})).status, 409);
    const cid = client.data.storeId; assert.equal((await call('GET', `/stores/${cid}/overview`, {user: 'owner'})).status, 404); assert.equal((await call('GET', `/stores/ipc_${'0'.repeat(32)}/overview`, {user: 'root'})).status, 404);
    const cdev = await call('POST', `/stores/${cid}/devices`, {user: 'root', body: {name: 'PC'}}), cp = await call('POST', '/device/pair', {body: {code: cdev.data.pairingCode}}); assert.equal(cp.data.store, 'Κυλικείο Βούλας');
    const ctoken = cp.data.deviceToken; assert.equal((await call('POST', '/device/next', {token: ctoken})).data.store, 'Κυλικείο Βούλας');
    const cb = await call('POST', `/stores/${cid}/batches`, {user: 'root', body: {invoices: [invoice('7')]}}); assert.equal(cb.status, 201);
    assert.equal((await call('POST', `/device/batches/${cb.data.batchId}/start`, {token: ctoken})).status, 200);
    assert.equal((await call('POST', `/clients/${cid}/close`, {user: 'owner'})).status, 403); assert.equal((await call('POST', `/clients/${cid}/close`, {user: 'root'})).status, 200); assert.equal((await call('POST', `/clients/${cid}/close`, {user: 'root'})).status, 409);
    assert.equal((await call('POST', '/device/next', {token: ctoken})).status, 403); assert.equal((await call('POST', `/device/batches/${cb.data.batchId}/start`, {token: ctoken})).status, 403);
    assert.equal((await call('POST', `/device/batches/${cb.data.batchId}/result`, {token: ctoken, body: {done: 1, log: 'x'}})).status, 200);
    const listed = (await call('GET', '/clients', {user: 'root'})).data.clients.find(c => c.storeId === cid); assert.deepEqual([listed.active, listed.devices, listed.invoicesDone, listed.taxId], [false, 1, 1, '801770043']);
    assert.equal((await call('POST', `/clients/${cid}/open`, {user: 'root'})).status, 200); assert.equal((await call('POST', '/device/next', {token: ctoken})).status, 200);

    // Φωτογραφίες: από κινητό με QR και από υπολογιστή, κάθε μία διαβάζεται μία φορά, το κλειδί του κινητού κάνει μόνο αυτό
    const jpg = async tint => (await sharp({create: {width: 80, height: 120, channels: 3, background: tint}}).jpeg().toBuffer()).toString('base64'), settled = async (id, user = 'root') => {for (let n = 0; n < 50; n++) {const p = (await call('GET', `/stores/${cid}/photos/${id}`, {user})).data; if (!['NEW', 'READING'].includes(p.status)) return p; await new Promise(r => setTimeout(r, 40));} assert.fail('δεν διαβάστηκε');};
    const pageHtml = await fetch(`http://127.0.0.1:${server.address().port}/ip/foto`); assert.match(pageHtml.headers.get('content-security-policy'), /default-src 'none'/); assert.match(await pageHtml.text(), /capture="environment"/); assert.equal((await fetch(`http://127.0.0.1:${server.address().port}/ip/foto.js`)).status, 200);
    const qr = await call('POST', '/device/photos/qr', {token: ctoken}); assert.match(qr.data.url, /^https:\/\/test\.local\/api\/invoicepass\/foto#k=[\w-]{43}$/); assert.equal(Buffer.from(qr.data.png, 'base64').subarray(1, 4).toString(), 'PNG');
    assert.equal((await call('POST', '/device/photos/qr', {token: ctoken})).data.url, qr.data.url); const ptoken = qr.data.url.split('#k=')[1];
    assert.equal((await call('POST', '/device/next', {token: ptoken})).status, 401); assert.equal((await call('POST', '/device/photos', {token: ptoken})).status, 401); assert.equal((await call('POST', '/foto/send', {token: ctoken, body: {images: [await jpg('red')]}})).status, 401);
    assert.equal((await call('POST', '/foto/send', {token: ptoken, body: {images: ['A'.repeat(200)]}})).status, 400);
    const shot = await call('POST', '/foto/send', {token: ptoken, body: {images: [await jpg('red'), await jpg('blue')]}}); assert.equal(shot.status, 202); const seen = await settled(shot.data.photoId);
    assert.deepEqual([seen.status, seen.why, seen.gross, seen.photo.lines[0].state], ['READ', [], 11.3, 'UNREAD']); assert.equal((await call('POST', '/foto/send', {token: ptoken, body: {images: [await jpg('red'), await jpg('blue')]}})).data.again, true); assert.deepEqual(reads, [2]);
    const failed = await call('POST', '/device/photos/add', {token: ctoken, body: {images: [await jpg('green')]}}); assert.equal((await settled(failed.data.photoId)).error, 'Δεν διαβάστηκε.'); assert.equal((await call('POST', '/device/photos/add', {token: ctoken, body: {images: [await jpg('green')]}})).data.again, false); assert.equal((await settled(failed.data.photoId)).status, 'READ');
    assert.equal((await call('POST', '/device/photos', {token: ctoken})).data.photos.length, 2); const mineOnly = (await call('POST', '/foto/list', {token: ptoken})).data; assert.deepEqual([mineOnly.store, mineOnly.photos.length], ['Κυλικείο Βούλας', 1]);
    // Επιλογή κάρτας: μία φορά, θυμάται προμηθευτή, είδος και τεμάχια, μόνο κάρτα που υπάρχει
    const cread = await call('POST', `/stores/${cid}/reads`, {user: 'root', body: {what: ['items']}}); await call('POST', `/device/reads/${cread.data.readId}/start`, {token: ctoken});
    await call('POST', `/device/reads/${cread.data.readId}/result`, {token: ctoken, body: {ok: true, log: '', data: {items: {cols: ['Περιγραφή', 'Εσωτ. κωδικός', 'Κατηγορία', 'Πώληση (με ΦΠΑ)', 'Τελ. αγορά (με εκπτ)'], rows: [['ΑΛΛΗ  ΟΝΟΜΑΣΙΑ ', '77', 'Γ', '2,0', '1,0'], ['ΝΕΡΟ', '78', 'Γ', '2,0', '1,0']]}}}});
    assert.deepEqual((await call('POST', '/device/cards', {token: ctoken, body: {q: 'ονομασια αλλη'}})).data.cards.map(c => c.code), ['77']); assert.deepEqual((await call('POST', '/device/cards', {token: ctoken, body: {q: '78'}})).data.cards.map(c => c.name), ['ΝΕΡΟ']);
    const line1 = async () => (await call('POST', `/device/photos/${shot.data.photoId}`, {token: ctoken})).data.photo.lines[0], choose = body => call('POST', `/device/photos/${shot.data.photoId}/choose`, {token: ctoken, body: {line: 0, card: 'ΑΛΛΗ  ΟΝΟΜΑΣΙΑ ', cardCode: '77', pieces: 24, ...body}});
    assert.equal((await choose({card: 'ΔΕΝ ΥΠΑΡΧΕΙ'})).status, 409); assert.equal((await choose({line: 9})).status, 404); assert.equal((await choose({pieces: 0})).status, 400); assert.equal((await line1()).by, null);
    assert.equal((await choose({})).status, 200); let l1 = await line1(); assert.deepEqual([l1.state, l1.card, l1.pieces, l1.by], ['FOUND', {name: 'ΑΛΛΗ  ΟΝΟΜΑΣΙΑ ', code: '77', cost: 1}, 24, 'CHOICE']);
    // Από φωτογραφία σε παρτίδα: ρωτά όταν η τιμή δεν ταιριάζει με την κάρτα, και φτάνει στο πρόγραμμα με ακριβές όνομα
    const pass = body => call('POST', `/device/photos/${shot.data.photoId}/pass`, {token: ctoken, body}); assert.match((await pass({})).data.ask[0], /τεμάχια/);
    assert.equal((await choose({pieces: 1})).status, 200); const passed = await pass({}); assert.equal(passed.status, 201); assert.equal((await pass({})).status, 409);
    const [pinv] = (await call('POST', '/device/next', {token: ctoken})).data.batch.Invoices; assert.deepEqual([pinv.Afm, pinv.Number, pinv.Date, pinv.Vat, pinv.Lines[0].Name, pinv.Lines[0].Exact, pinv.Lines[0].Barcodes, pinv.Lines[0].Total], ['094043325', '55', '28/12/2026', 1.3, 'ΑΛΛΗ  ΟΝΟΜΑΣΙΑ', true, ['77', 'ΑΛΛΗ  ΟΝΟΜΑΣΙΑ'], 10]);
    assert.equal((await call('POST', '/device/photos', {token: ctoken})).data.photos.find(x => x.photoId === shot.data.photoId).pass, 'READY'); assert.equal((await call('POST', `/stores/${cid}/batches/${passed.data.batchId}/cancel`, {user: 'root'})).status, 200);
    assert.equal((await choose({card: null, cardCode: null, pieces: 1})).status, 200); assert.match((await pass({})).data.error, /νέο είδος/);
    // Νέο είδος: πρόταση, και μόλις ανοίξει η γραμμή έχει κάρτα και το είδος περιμένει barcode
    const wish = (await call('POST', `/device/photos/${shot.data.photoId}/new-items`, {token: ctoken})).data; assert.deepEqual([wish.items.length, wish.items[0].line, wish.items[0].cost, wish.items[0].vat, wish.items[0].name, wish.categories[0]], [1, 0, 1, 13, 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330ML', {category: 'Γ', subs: []}]);
    const madeOne = {photoId: shot.data.photoId, line: 0, name: 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330ML', barcode: '2000000012345', needsBarcode: true, category: 'Γ', sub: 'Δ', vat: 13, cost: 1, sale: 1.7, staff: 1.6};
    assert.equal((await call('POST', '/device/created', {token: ctoken, body: {items: [{...madeOne, sale: 0}], asked: 1, log: ''}})).status, 400); for (let i = 0; i < 2; i++) assert.equal((await call('POST', '/device/created', {token: ctoken, body: {items: [madeOne], asked: 1, log: 'ΑΝΟΙΞΕ'}})).status, 200);
    l1 = await line1(); assert.deepEqual([l1.state, l1.card.name, l1.card.cost], ['FOUND', 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330ML', 1]); assert.deepEqual((await call('POST', '/device/missing-barcodes', {token: ctoken})).data.items.map(x => x.barcode), ['2000000012345']);
    const again = await pass({}); assert.equal(again.status, 201); assert.deepEqual((await call('POST', '/device/next', {token: ctoken})).data.batch.Invoices[0].Lines[0].Barcodes, ['2000000012345', 'ΚΕΦΙΡ ΦΡΑΟΥΛΑ 330ML']); await call('POST', `/stores/${cid}/batches/${again.data.batchId}/cancel`, {user: 'root'});
    assert.equal((await choose({card: null, cardCode: null, pieces: 1})).status, 200); l1 = await line1(); assert.deepEqual([l1.state, l1.card], ['CREATE', null]);
    assert.equal((await call('GET', `/stores/kat/photos/${shot.data.photoId}`, {user: 'owner'})).status, 404); assert.equal((await call('GET', `/stores/${cid}/photos`, {user: 'owner'})).status, 404);
    assert.equal((await call('POST', `/device/photos/${shot.data.photoId}/dismiss`, {token: ctoken})).status, 200); assert.equal((await call('POST', '/device/photos', {token: ctoken})).data.photos.length, 1);
    // Αυτόματα από το Viber: μένει μόνο ό,τι δεν δίνει το myDATA. Όσες έστειλε ο χρήστης μένουν.
    const peek = async () => (await call('POST', '/device/reads', {token: ctoken, body: {peek: true}})).data.fresh, viber = async tint => assert.ok((await call('POST', '/device/photos/add', {token: ctoken, body: {images: [await jpg(tint)], source: 'VIBER'}})).data.photoId);
    const shown = async want => {let got; for (let n = 0; n < 60; n++) {got = (await call('POST', '/device/photos', {token: ctoken})).data.photos; if (got.every(x => x.status === 'READ') && String(got.map(x => x.source)) === String(want)) return got; await new Promise(r => setTimeout(r, 40));} assert.deepEqual(got.map(x => x.source), want);};
    assert.equal((await call('POST', '/device/next', {token: ctoken})).data.taxId?.length, 9); assert.equal(await peek(), false);
    await viber('gold'); const [manual] = await shown(['COMPUTER']); await call('POST', `/device/photos/${manual.photoId}/dismiss`, {token: ctoken}); await viber('navy'); await shown(['VIBER']); await viber('olive'); await shown(['VIBER']);
    const known = await call('POST', '/device/reads', {token: ctoken}); await call('POST', `/device/reads/${known.data.read.readId}/start`, {token: ctoken});
    assert.equal((await call('POST', `/device/reads/${known.data.read.readId}/result`, {token: ctoken, body: {ok: true, log: '', data: {mydata: {cols: MY, rows: myRow('500', ['55', '28/12/2026', '1.1', '10,00 €', '1,30 €', '11,30 €'], [['', '', '', '', '', '', '']], 'ΠΕΡΑΣΜΕΝΟ')}}}})).status, 200);
    await shown([]); await viber('teal'); await shown([]); assert.equal(await peek(), true);
    assert.notEqual((await call('POST', '/device/photos/qr', {token: ctoken, body: {renew: true}})).data.url, qr.data.url); assert.equal((await call('POST', '/foto/list', {token: ptoken})).status, 401);

    const pair = async name => {
      const d = await call('POST', '/stores/kat/devices', {user: 'owner', body: {name}}); assert.equal(d.status, 201);
      const p = await call('POST', '/device/pair', {body: {code: d.data.pairingCode.toLowerCase()}}); assert.equal(p.status, 200); assert.equal(p.data.store, 'ΚΑΤ');
      assert.equal((await call('POST', '/device/pair', {body: {code: d.data.pairingCode}})).status, 410);
      return {id: d.data.deviceId, token: p.data.deviceToken};
    };
    const one = await pair('Laptop'), two = await pair('Γραφείο');
    assert.equal((await call('POST', '/device/next', {token: 'A'.repeat(43)})).status, 401);
    assert.equal((await call('POST', '/device/next', {token: one.token, body: {version: '1'}})).data.batch, null);

    assert.equal((await call('POST', '/device/update')).status, 401);
    const update = await call('POST', '/device/update', {token: one.token, body: {version: '1'}});
    assert.equal(update.status, 200); assert.deepEqual(update.data, invoicePassRelease());
    assert.equal((await call('POST', '/device/next', {token: one.token, body: {version: '1'}})).data.latest, update.data.version);

    // Διάβασμα από το Kiosk Manager: ένα κάθε φορά, δικό του κατάστημα, σελίδες και αναζήτηση
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'manager', body: {what: ['items']}})).status, 403);
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['payments']}})).status, 400);
    const ask = await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['items', 'history']}}); assert.equal(ask.status, 201); assert.deepEqual(ask.data.what, ['history', 'items']);
    assert.equal((await call('POST', '/stores/kat/reads', {user: 'owner', body: {what: ['items']}})).status, 409);
    assert.deepEqual((await call('POST', '/device/next', {token: one.token})).data.read, {readId: ask.data.readId, status: 'READY', what: 'history,items'});
    const read = `/device/reads/${ask.data.readId}`, data = {items: {cols: ['ID', 'Περιγραφή'], rows: [['1', 'ΝΕΡΌ 500ML'], ['2', 'Κεφίρ φράουλα'], ['3', 'Κεφίρ']]}};
    assert.equal((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x', data}})).status, 409);
    assert.equal((await call('POST', read + '/start', {token: one.token})).status, 200);
    assert.equal((await call('POST', read + '/start', {token: two.token})).status, 409);
    assert.equal((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x', data: {items: {cols: ['ID'], rows: [['1', '2']]}}}})).status, 400);
    assert.deepEqual((await call('POST', read + '/result', {token: one.token, body: {ok: true, log: 'x\u0000', data}})).data, {ok: true, counts: {items: 3}});
    const page = async query => (await call('GET', `/stores/kat/reads/${ask.data.readId}?${new URLSearchParams(query)}`, {user: 'owner'})).data;
    assert.deepEqual((await page({set: 'items', q: 'ΚΕΦΙΡ φραουλα'})).rows, [['2', 'Κεφίρ φράουλα']]);
    const p2 = await page({set: 'items', offset: 1, limit: 1, cols: 'Περιγραφή|ΑΛΛΟ'}); assert.deepEqual([p2.total, p2.cols, p2.rows], [3, ['Περιγραφή'], [['Κεφίρ φράουλα']]]);
    assert.equal((await call('GET', `/stores/kat/reads/${ask.data.readId}?set=history`, {user: 'owner'})).status, 404);
    assert.equal((await call('GET', `/stores/foreign/reads/${ask.data.readId}`, {user: 'foreign'})).status, 404);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'owner'})).data.reads[0].status, 'DONE');
    assert.equal((await call('POST', '/device/next', {token: one.token})).data.read, null);

    // Λιανικές που άλλαξε ο χρήστης: καταγράφονται και δεν διώχνουν τα διαβάσματα
    assert.equal((await call('POST', '/device/prices', {body: {rows: [{name: 'ΚΕΪΚ', from: 5, to: 5.3}]}})).status, 401);
    assert.equal((await call('POST', '/device/prices', {token: one.token, body: {rows: [{name: 'ΚΕΪΚ', from: 5, to: 0}]}})).status, 400);
    for (let n = 0; n < 3; n++) assert.equal((await call('POST', '/device/prices', {token: one.token, body: {rows: [{name: 'ΚΕΪΚ', from: 5, to: 5.3}]}})).status, 200);
    assert.equal((await call('POST', '/device/prices', {token: one.token, body: {rows: []}})).status, 400);
    assert.equal((await call('POST', '/device/prices', {token: one.token, body: {rows: [], asked: 1, log: 'δεν άλλαξε'}})).status, 200);
    const [missed] = (await call('GET', '/stores/kat/overview', {user: 'owner'})).data.reads; assert.deepEqual([missed.status, missed.counts], ['FAILED', {prices: 0, asked: 1}]);
    assert.equal((await call('GET', `/stores/kat/reads/${missed.readId}`, {user: 'owner'})).data.log, 'δεν άλλαξε');
    assert.equal((await call('POST', '/device/prices', {token: one.token, body: {rows: [{name: 'ΚΕΪΚ', from: 5, to: 5.3}]}})).status, 200);
    const [changed] = (await call('GET', '/stores/kat/overview', {user: 'owner'})).data.reads; assert.deepEqual([changed.what, changed.counts], [['prices'], {prices: 1}]);
    assert.deepEqual((await call('GET', `/stores/kat/reads/${changed.readId}?set=prices`, {user: 'owner'})).data.rows, [['ΚΕΪΚ', '5.00', '5.30']]);
    assert.equal((await page({set: 'items'})).total, 3);

    // Παρτίδα από τα τιμολόγια του MyWorkStation, και ξανά αν έμεινε στη μέση
    for (const sql of [`CREATE TABLE "Supplier"("id" text PRIMARY KEY,"name" text,"taxId" text)`, `CREATE TABLE "Product"("id" text PRIMARY KEY,"name" text,"sku" text,"salePrice" numeric)`,
      `CREATE TABLE "StoreProduct"("productId" text,"storeId" text,"salePrice" numeric)`, `CREATE TABLE "ProductBarcode"("productId" text,"barcode" text,"unitMultiplier" numeric)`,
      `CREATE TABLE "PurchaseOrder"("id" text PRIMARY KEY,"companyId" text,"storeId" text,"supplierId" text,"status" text,"invoiceNumber" text,"sourceDocumentId" text,"createdAt" timestamp DEFAULT '2026-12-05')`,
      `CREATE TABLE "PurchaseDocument"("id" text,"purchaseOrderId" text,"documentType" text,"documentDate" timestamp,"createdAt" timestamp DEFAULT now())`,
      `CREATE TABLE "PurchaseOrderLine"("id" text,"orderId" text,"productId" text,"supplierCode" text,"description" text,"quantity" numeric,"stockUnitsPerInvoiceUnit" numeric,"netAmount" numeric,"vatAmount" numeric,"vatRate" numeric,"ocrSequence" int)`,
      `INSERT INTO "Supplier" VALUES ('s','ΠΡΟΜΗΘΕΥΤΗΣ','123456789')`, `INSERT INTO "Product" VALUES ('p','ΕΙΔΟΣ','KAT-7',5),('q','ΝΕΟ','X-1',5)`, `INSERT INTO "ProductBarcode" VALUES ('p','5200000000001',1),('p','5200000000099',6)`,
      `INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber") VALUES ('o1','a','kat','s','INVOICED','Τ 501'),('o2','a','kat','s','NEW','Τ 502'),('o3','a','other','s','NEW','Τ 503'),('o4','a','kat','s','ARCHIVED','Τ 504')`,
      `INSERT INTO "PurchaseDocument" VALUES ('d1','o1','INVOICE','2026-12-01'),('d2','o2','INVOICE','2026-12-02'),('d3','o3','INVOICE','2026-12-02'),('d4','o4','INVOICE','2026-12-02')`,
      `INSERT INTO "PurchaseOrderLine" VALUES ('l1','o1','p','A','ΕΙΔΟΣ',2,1,4,0.52,13,1),('l2','o2','q','B','ΝΕΟ',1,1,4,0.52,13,1),('l3','o3','p','A','ΕΙΔΟΣ',1,1,4,0.52,13,1)`]) await db.$executeRawUnsafe(sql);
    const orders = async () => (await call('GET', '/stores/kat/orders?from=2026-12-01&to=2026-12-31', {user: 'owner'})).data;
    const first = await orders(); assert.deepEqual([first.ready.map(o => o.orderId), first.missing.map(o => o.orderId), first.sent], [['o1'], ['o2'], []]); assert.match(first.missing[0].why[0], /δεν έχει κάρτα/);
    assert.equal((await call('GET', '/stores/kat/orders', {user: 'owner'})).status, 400);
    assert.equal((await call('POST', '/stores/kat/batches/from-orders', {user: 'owner', body: {orderIds: ['o1', 'o3']}})).status, 404);
    assert.equal((await call('POST', '/stores/kat/batches/from-orders', {user: 'owner', body: {orderIds: ['o2']}})).status, 409);
    const auto = await call('POST', '/stores/kat/batches/from-orders', {user: 'owner', body: {orderIds: ['o1']}}); assert.equal(auto.status, 201); assert.equal(auto.data.gross, 4.52);
    assert.deepEqual((await orders()).sent.map(o => o.orderId), ['o1']);
    const got = (await call('POST', '/device/next', {token: one.token})).data.batch; assert.deepEqual(got.Invoices[0].Lines, [{Name: 'ΕΙΔΟΣ', Qty: 2, Code: 'A', Total: 4, VatRate: 13, Barcodes: ['5200000000001']}]);
    const autoPath = `/device/batches/${auto.data.batchId}`, retry = `/stores/kat/batches/${auto.data.batchId}/retry`;
    assert.equal((await call('POST', retry, {user: 'owner'})).status, 409);
    await call('POST', autoPath + '/start', {token: one.token}); await call('POST', autoPath + '/result', {token: one.token, body: {done: 0, log: 'κόπηκε'}});
    assert.equal((await call('POST', retry, {user: 'foreign'})).status, 404); assert.equal((await call('POST', retry, {user: 'owner'})).data.status, 'READY');
    assert.equal((await call('POST', autoPath + '/start', {token: two.token})).status, 200); await call('POST', autoPath + '/result', {token: two.token, body: {done: 1, log: 'όλα'}});

    // Κατάστημα του MyWorkStation: τα ελεγμένα τιμολόγια μπαίνουν στη λίστα χωρίς φωτογραφία, τα πρόχειρα και τα πιστωτικά όχι, και η φωτογραφία του ίδιου τιμολογίου φεύγει
    for (const sql of [`INSERT INTO "Supplier" VALUES ('g','ΚΑΦΕΣ ΑΕ','094043325')`, `INSERT INTO "PurchaseOrder"("id","companyId","storeId","supplierId","status","invoiceNumber") VALUES ('n1','a','kat','g','INVOICED','00 55'),('n2','a','kat','g','NEW','Τ 56'),('n3','a','kat','g','INVOICED','Τ 57')`,
      `INSERT INTO "PurchaseDocument" VALUES ('e1','n1','INVOICE',CURRENT_DATE),('e2','n2','INVOICE',CURRENT_DATE),('e3','n3','CREDIT_NOTE',CURRENT_DATE)`, `INSERT INTO "PurchaseOrderLine" VALUES ('m1','n1',NULL,'Z','ΕΣΠΡΕΣΣΟ',6,1,428.43,55.7,13,1),('m2','n1','p','A','ΕΙΔΟΣ',2,12,4,0.52,13,2),('m3','n2','p','A','ΕΙΔΟΣ',1,1,4,0.52,13,1),('m4','n3','p','A','ΕΙΔΟΣ',1,1,4,0.52,13,1)`]) await db.$executeRawUnsafe(sql);
    const central = (await call('POST', '/device/photos', {token: two.token})).data.photos; assert.deepEqual(central.map(p => [p.supplier, p.number, p.source, p.lines, p.gross, p.why]), [['ΚΑΦΕΣ ΑΕ', '55', 'MYDATA', 2, 488.65, []]]);
    const cl = (await call('POST', `/device/photos/${central[0].photoId}`, {token: two.token})).data.photo.lines; assert.deepEqual(cl.map(l => [l.quantity, l.pieces, l.net]), [[6, 1, 428.43], [2, 12, 4]]);
    const copy = await call('POST', '/device/photos/add', {token: two.token, body: {images: [await jpg('pink')], source: 'VIBER'}}); assert.equal(copy.status, 202);
    for (let n = 0; n < 60; n++) {const [x] = await db.$queryRaw`SELECT "status" FROM "InvoicePassPhoto" WHERE "id"=${copy.data.photoId}`; if (x.status === 'DISMISSED') break; if (n === 59) assert.fail(x.status); await new Promise(r => setTimeout(r, 40));}
    await db.$executeRawUnsafe(`ALTER TABLE "PurchaseOrder" ADD COLUMN "description" text`); await db.$executeRawUnsafe(`UPDATE "PurchaseOrder" SET "description"='myDATA • MARK 1' WHERE "id"='n2'`);
    assert.deepEqual((await call('GET', '/stores/kat/compare', {user: 'owner'})).data.counts, {myData: 1, both: 0, photoOnly: 1, photoOnlyPassed: 0, myDataOnly: 1}); assert.equal((await call('GET', '/stores/kat/compare', {user: 'foreign'})).status, 404); assert.match((await call('POST', '/device/compare', {token: two.token, body: {days: 5}})).data.text, /ΧΩΡΙΣ ΦΩΤΟΓΡΑΦΙΑ \(1\)/);

    const sent = await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice(), invoice('102')], fix: [{Name: 'Χ', Bad: '1 A1', Good: '1'}]}});
    assert.equal(sent.status, 201); assert.equal(sent.data.gross, 23.28);
    assert.equal((await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('102')]}})).status, 409);
    assert.equal((await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('103', {Net: 1})]}})).status, 400);
    const next = await call('POST', '/device/next', {token: one.token, body: {version: '1'}});
    assert.equal(next.data.batch.Invoices.length, 2); assert.equal(next.data.batch.Fix[0].Good, '1'); assert.equal(next.data.batch.status, 'READY');
    const path = `/device/batches/${sent.data.batchId}`;
    assert.equal((await call('POST', path + '/result', {token: one.token, body: {done: 2, log: 'x'}})).status, 409);
    const starts = await Promise.all([one, two].map(d => call('POST', path + '/start', {token: d.token})));
    assert.deepEqual(starts.map(s => s.status).sort(), [200, 409]);
    const [mine, theirs] = starts[0].status === 200 ? [one, two] : [two, one];
    assert.equal((await call('POST', path + '/start', {token: mine.token})).status, 200);
    assert.equal((await call('POST', '/device/next', {token: theirs.token})).data.batch, null);
    assert.equal((await call('POST', '/device/next', {token: mine.token})).data.batch.status, 'RUNNING');
    assert.equal((await call('POST', `/stores/kat/batches/${sent.data.batchId}/cancel`, {user: 'owner'})).status, 409);
    assert.equal((await call('POST', path + '/result', {token: theirs.token, body: {done: 2, log: 'x'}})).status, 409);
    assert.equal((await call('POST', path + '/result', {token: mine.token, body: {done: 1, log: 'ΣΤΗΝ ΑΚΡΗ: 1'}})).status, 200);
    assert.equal((await call('GET', `/stores/kat/batches/${sent.data.batchId}`, {user: 'owner'})).data.status, 'PARTIAL');
    assert.equal((await call('POST', path + '/result', {token: mine.token, body: {done: 2, log: 'όλα'}})).status, 200);
    const detail = await call('GET', `/stores/kat/batches/${sent.data.batchId}`, {user: 'owner'});
    assert.equal(detail.data.status, 'DONE'); assert.equal(detail.data.log, 'όλα'); assert.equal(detail.data.invoices[0].number, '101');
    assert.equal((await call('POST', path + '/start', {token: mine.token})).status, 409);

    const second = await call('POST', '/stores/kat/batches', {user: 'owner', body: {invoices: [invoice('104')]}});
    assert.equal((await call('POST', `/stores/kat/batches/${second.data.batchId}/cancel`, {user: 'owner'})).status, 200);
    assert.equal((await call('POST', '/device/next', {token: one.token})).data.batch, null);
    await call('POST', `/stores/kat/devices/${one.id}/revoke`, {user: 'owner'});
    assert.equal((await call('POST', '/device/next', {token: one.token})).status, 401);
    assert.equal((await call('GET', '/stores/kat/overview', {user: 'owner'})).data.devices.length, 1);
  } finally {
    server?.close(); await db.$disconnect(); await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await admin.$disconnect();
  }
});

test('weighed goods pass in kilos; decimals of anything else, or an older program, stop with a reason', () => {
  const doc = l => ({number: '104385', date: '2026-12-30', supplierTaxId: '800738186', supplierName: 'VF', net: 7.62, vat: 1.83, gross: 9.45, lines: [{name: 'ΣΑΚΟΙ', code: 'A1', quantity: 5.645, net: 7.62, vatRate: 24, byWeight: true, known: false, ...l}]});
  const match = pieces => [{state: 'FOUND', by: 'CHOICE', pieces, card: {name: 'ΣΑΚΟΙ 80Χ100', code: '02803', cost: 1.55}}];
  assert.equal(photoInvoice(doc(), match(1)).invoice.Lines[0].Qty, 5.645);
  assert.match(photoInvoice(doc({byWeight: false}), match(1)).why[0], /ποσότητα 5.645/); assert.match(photoInvoice(doc(), match(3)).why[0], /ποσότητα 16.935/);
  assert.match(photoInvoice(doc(), match(1), {kilos: false}).why[0], /νέα έκδοση/);
});

test('pieces without asking: cups, lids and straws one by one, the rest only when it would sell at a loss', () => {
  const n = (name, quantity, net, vatRate, sale, pieces) => autoPieces({name, quantity, net, vatRate}, {sale}, pieces);
  assert.deepEqual(packSizes('ΜΩΡΟΜΑΝΤΗΛΑ "MINI" 48Τ (8ΤΜΧ/ΣΥΣΚ) (6ΣΥΣΚ/ΚΙΒ)'), [48, 8]); assert.deepEqual(packSizes('ΜΠΥΡΑ (500ML) T.1'), []); assert.deepEqual(packSizes('ΑΝΑΨ/ΚΟ(1,5ΛΤΡ) Τ,24'), []);
  assert.equal(n('ΚΑΠΑΚΙ ΠΟΜΠΕ 95mm (20x100Τ) THR', 6, 9.9, 24, 2), 100); assert.equal(n('ΧΑΡΤΙΝΑ ΜΟΝΟΤΟΙΧΑ 8OZ (100ΤΕΜ)', 2, 11.7, 24, 7), 100); assert.equal(n('ΠΟΤ ΧΑΡΤ. 4oz (60x50Τ)', 2, 0.99, 24, 0), 50);
  assert.equal(n('ΚΑΠΑΚΙ (20x100Τ)', 600, 9.9, 24, 0.1), 1); assert.equal(n('ΚΑΠΑΚΙ (20x100Τ)', 6, 9.9, 24, 2, 50), 50);
  assert.equal(n('ΜΩΡΟΜΑΝΤΗΛΑ "MINI" 48Τ (8ΤΜΧ/ΣΥΣΚ) (6ΣΥΣΚ/ΚΙΒ)', 3, 5.4, 6, 0.7), 8); assert.equal(n('ΠΑΝΑ No3 10Τ (15Π/ΔΕΜΑ)', 7, 25.76, 24, 5.5), 1); assert.equal(n('ΧΑΡΤ/ΛΑ ΤΣΕΠΗΣ (24x10Τ)', 30, 1.8, 24, 0), 1);
  const items = {cols: ['Περιγραφή', 'Εσωτ. κωδικός', 'Κατηγορία', 'Πώληση (με ΦΠΑ)', 'Τελ. αγορά (με εκπτ)'], rows: [['ΚΑΠΑΚΙ ΠΟΜΠΕ', '1', '', '2,00 €', '1,65 €']]}, line = {name: 'ΚΑΠΑΚΙ ΠΟΜΠΕ 95mm (20x100Τ)', code: 'A1', quantity: 6, net: 9.9, vatRate: 24, known: true}, doc = {number: '7', date: '2026-12-30', supplierTaxId: '800738186', net: 9.9, vat: 2.38, gross: 12.28, lines: [line]};
  const pick = by => matchPhoto(doc, {items}, [{key: 'X', code: codeKey('A1'), name: line.name, card: 'ΚΑΠΑΚΙ ΠΟΜΠΕ', cardCode: '1', pieces: 1, by}]);
  assert.deepEqual([pick('PAST')[0].pieces, pick('PAST')[0].auto], [100, true]); assert.deepEqual([pick(undefined)[0].pieces, pick(undefined)[0].auto], [1, undefined], 'what the user chose stays');
  const mark = '400016542942036'; assert.equal(photoInvoice(doc, kioskMatch(doc, pick('PAST'), mark), {mark}).invoice.Lines[0].Want, 600);
  const got = photoInvoice(doc, kioskMatch(doc, pick('PAST'), mark), {mark}).invoice.Lines[0]; assert.equal(got.Retail, 0.1, 'one lid sells at 0,10');
  assert.equal(photoInvoice({...doc, lines: [{...line, known: false}]}, pick('PAST'), {}).invoice.Lines[0].Retail, 0.1); assert.equal(photoInvoice({...doc, lines: [{...line, known: false}]}, pick(undefined), {}).invoice.Lines[0].Retail, undefined, 'packs keep their price');
  assert.equal(batchInput.safeParse({invoices: [photoInvoice(doc, kioskMatch(doc, pick('PAST'), mark), {mark}).invoice]}).success, true);
});

test('what the store itself uses up does not stop an invoice for its retail price', () => {
  const items = {cols: ['Περιγραφή', 'Κατηγορία'], rows: [['ΣΑΚΟΙ', 'ΕΙΔΗ ΜΗ ΑΠΟΘΗΚΗΣ'], ['ΚΕΙΚ', 'ΓΛΥΚΑ']]}, used = usedCards(items); assert.deepEqual([...used], ['ΣΑΚΟΙ']); assert.equal(usedCards(null).size, 0);
  const doc = {number: '7', date: '2026-12-30', supplierTaxId: '800738186', net: 4, vat: 0.96, gross: 4.96, lines: [{name: 'ΣΑΚΟΙ 80Χ110', code: 'A1', quantity: 2, net: 4, vatRate: 24, known: false}]}, m = (name, cost) => [{state: 'FOUND', card: {name, code: '1', cost}, near: [], pieces: 1, by: 'CHOICE'}];
  assert.equal(photoInvoice(doc, m('ΣΑΚΟΙ', 1.9), {used}).invoice.Lines[0].NoSale, true); assert.equal(photoInvoice(doc, m('ΣΑΚΟΙ', 20), {used}).invoice.Lines[0].NoSale, undefined, 'wrong pieces still stop'); assert.equal(photoInvoice(doc, m('ΚΕΙΚ', 1.9), {used}).invoice.Lines[0].NoSale, undefined);
  const mark = '400016542942036', known = {...doc, lines: [{...doc.lines[0], known: true}]}, inv = photoInvoice(known, kioskMatch(known, m('ΣΑΚΟΙ', 1.9), mark), {used, mark}).invoice; assert.deepEqual(inv.Lines[0].OldCosts, [{Name: 'ΣΑΚΟΙ', Cost: 1.9, Used: true}]); assert.equal(batchInput.safeParse({invoices: [inv]}).success, true);
});

test('pieces the program filled in are not asked about when the card still has the pack cost', () => {
  const doc = {number: '7', date: '2026-12-30', supplierTaxId: '800738186', net: 9.9, vat: 2.38, gross: 12.28, lines: [{name: 'ΚΑΠΑΚΙ ΠΟΜΠΕ 95mm (20x100Τ)', code: 'A1', quantity: 6, net: 9.9, vatRate: 24, known: false}]}, ask = (cost, auto) => photoInvoice(doc, [{state: 'FOUND', card: {name: 'ΚΑΠΑΚΙ', code: '1', cost}, near: [], pieces: 100, by: 'PAST', ...(auto ? {auto: true} : {})}]).ask.length;
  assert.equal(ask(1.65, true), 0); assert.equal(ask(1.65, false), 1, 'what someone typed is still asked about'); assert.equal(ask(0.5, true), 1, 'a cost that fits neither pack nor piece is still asked about');
});
