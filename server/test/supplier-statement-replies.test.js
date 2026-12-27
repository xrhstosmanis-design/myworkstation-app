import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {EventEmitter} from 'node:events';
import {takeResponse, withImap, parseMessage, decodeWords, imapConfig, imapDate} from '../src/services/imap-mini.js';
import {parseStatement, compareStatement, statementOk, resultEmail, runStatementReplies, readStatementAttachment, STATEMENT_RECEIVED} from '../src/services/supplier-statement-replies.js';

test('26/12: IMAP config falls back to SMTP account; date format', () => {
  assert.deepEqual(imapConfig({SMTP_HOST: 'smtp.gmail.com', SMTP_USER: 'u@x.gr', SMTP_PASSWORD: 'p'}), {host: 'imap.gmail.com', port: 993, user: 'u@x.gr', password: 'p', mailbox: 'INBOX'});
  assert.equal(imapConfig({SMTP_HOST: 'mail.x.gr', SMTP_USER: 'u', SMTP_PASSWORD: 'p'}), null);
  assert.equal(imapDate(new Date('2026-12-05T10:00:00Z')), '5-Dec-2026');
});

test('26/12: IMAP responses with literals', () => {
  const b = Buffer.from('* 1 FETCH (UID 7 BODY[HEADER] {5}\r\nHELLO)\r\nM3 OK done\r\nextra');
  const r = takeResponse(b, 'M3');
  assert.equal(r.status, 'OK');
  assert.equal(r.items[0].literal.toString(), 'HELLO');
  assert.equal(r.rest.toString(), 'extra');
  assert.equal(takeResponse(Buffer.from('* 1 FETCH {10}\r\nabc'), 'M3'), null);
});

class FakeSocket extends EventEmitter {
  constructor(script) {super(); this.script = script; this.sent = []; setImmediate(() => this.emit('data', Buffer.from('* OK ready\r\n')));}
  write(line) {this.sent.push(line); const tag = line.split(' ')[0]; const reply = this.script(line, tag); if (reply) setImmediate(() => this.emit('data', Buffer.from(reply)));}
  destroy() {}
}
test('26/12: IMAP client logs in read-only (EXAMINE), searches, fetches headers and a message', async () => {
  let sock;
  const script = (line, tag) => {
    if (/LOGIN/.test(line)) return `${tag} OK\r\n`;
    if (/EXAMINE/.test(line)) return `* 3 EXISTS\r\n${tag} OK\r\n`;
    if (/UID SEARCH/.test(line)) return `* SEARCH 11 12\r\n${tag} OK\r\n`;
    if (/HEADER\.FIELDS/.test(line)) {const h = 'Subject: Re: test [ΚΑΡΤΕΛΑ AB12CD34]\r\n\r\n'; return `* 1 FETCH (UID 12 BODY[HEADER.FIELDS (SUBJECT)] {${Buffer.byteLength(h)}}\r\n${h})\r\n${tag} OK\r\n`;}
    if (/BODY\.PEEK\[\]/.test(line)) return `* 1 FETCH (UID 12 BODY[] {3}\r\nabc)\r\n${tag} OK\r\n`;
    return null;
  };
  const out = await withImap({host: 'h', port: 993, user: 'u', password: 'p"q', mailbox: 'INBOX'}, async api => {
    const uids = await api.searchSince(new Date('2026-12-01T00:00:00Z'));
    const hs = await api.headers(uids);
    return {uids, hs, msg: (await api.message(12)).toString()};
  }, {connect: () => (sock = new FakeSocket(script))});
  assert.deepEqual(out.uids, [11, 12]);
  assert.equal(out.hs[0].uid, 12);
  assert.match(Buffer.from(out.hs[0].header, 'latin1').toString('utf8'), /ΚΑΡΤΕΛΑ AB12CD34/);
  assert.equal(out.msg, 'abc');
  assert.match(sock.sent[0], /^M1 LOGIN "u" "p\\"q"/);
  assert.ok(sock.sent.some(l => /EXAMINE "INBOX"/.test(l)) && !sock.sent.some(l => /STORE|EXPUNGE|DELETE|SELECT/.test(l)));
});

test('26/12: MIME: encoded subject and base64 attachment with Greek file name', () => {
  assert.equal(decodeWords('=?UTF-8?B?zprOkc6hzqTOlc6bzpE=?= [x]'), 'ΚΑΡΤΕΛΑ [x]');
  const pdf = Buffer.from('%PDF-1.4 test');
  const raw = ['From: Προμηθευτής <a@alfa.gr>', 'Subject: =?UTF-8?B?UmU6IM6azrHPgc+Ezq3Ou86x?= [ΚΑΡΤΕΛΑ AB12CD34]', 'Content-Type: multipart/mixed; boundary="XX"', '',
    '--XX', 'Content-Type: text/plain; charset=utf-8', '', 'Σας στέλνουμε την καρτέλα.', '--XX',
    "Content-Type: application/pdf; name*=utf-8''%CE%BA%CE%B1%CF%81%CF%84%CE%AD%CE%BB%CE%B1.pdf", 'Content-Disposition: attachment', 'Content-Transfer-Encoding: base64', '',
    pdf.toString('base64'), '--XX--', ''].join('\r\n');
  const m = parseMessage(Buffer.from(raw, 'utf8'));
  assert.equal(m.attachments.length, 1);
  assert.equal(m.attachments[0].filename, 'καρτέλα.pdf');
  assert.equal(m.attachments[0].data.toString(), '%PDF-1.4 test');
  assert.match(m.subject, /ΚΑΡΤΕΛΑ AB12CD34/);
});

const LINES = [
  'ΚΑΡΤΕΛΑ ΠΕΛΑΤΗ\tΠΕΡΙΠΤΕΡΟ ΔΙΑΔΟΧΟΥ',
  '01/12/2026\tΑΠΟ ΜΕΤΑΦΟΡΑ\t\t\t1.000,00',
  '02/12/2026\tΤΙΜΟΛΟΓΙΟ ΤΔΑ 16295\t674,81\t\t1.674,81',
  '05/12/2026\tΠΙΣΤΩΤΙΚΟ ΠΕΓ 1242\t\t134,06\t1.540,75',
  '10/12/2026\tΕΙΣΠΡΑΞΗ ΜΕΤΡΗΤΑ\t\t400,00\t1.140,75',
  '20/12/2026\tΤΙΜΟΛΟΓΙΟ ΤΔΑ 16641\t268,11\t\t1.408,86',
  '\tΓΕΝΙΚΟ ΣΥΝΟΛΟ\t942,92\t534,06\t1.408,86',
];
test('26/12: statement parsing: invoices, credits, payments, closing balance', () => {
  const s = parseStatement(LINES);
  assert.deepEqual(s.entries.filter(e => e.kind !== 'OPENING').map(e => [e.kind, e.number, e.amount]),
    [['INVOICE', 'ΤΙΜΟΛΟΓΙΟ ΤΔΑ 16295', 674.81], ['CREDIT', 'ΠΙΣΤΩΤΙΚΟ ΠΕΓ 1242', 134.06], ['PAYMENT', null, 400], ['INVOICE', 'ΤΙΜΟΛΟΓΙΟ ΤΔΑ 16641', 268.11]]);
  assert.equal(s.closing, 1408.86);
});

test('26/12: statement vs MyWorkStation: missing, extra, payments and balance differences', () => {
  const statement = parseStatement(LINES);
  const D = x => new Date(x + 'T10:00:00Z');
  const mws = [{id: 'a', number: '00ΤΔΓ 16295', date: D('2026-12-02'), gross: 674.81}, {id: 'b', number: '00ΤΔΓ 16999', date: D('2026-12-21'), gross: 50}, {id: 'c', number: '1242', date: D('2026-12-05'), gross: 134.06, credit: true}];
  const c = compareStatement({statement, month: '2026-12', mws, mwsPayments: 300, mwsBalance: 1408.86});
  assert.deepEqual(c.missingInMws.map(x => x.number), ['ΤΙΜΟΛΟΓΙΟ ΤΔΑ 16641']);
  assert.deepEqual(c.notInStatement.map(x => x.number), ['00ΤΔΓ 16999']);
  assert.deepEqual(c.payments, {statement: 400, mws: 300, difference: -100});
  assert.equal(c.balance.difference, 0);
  assert.equal(statementOk(c), false);
  const {subject, text} = resultEmail({storeName: 'Διαδόχου', supplierName: 'ΜΑΝΤΖΙΛΑΣ', month: '2026-12', from: 'a@b.gr', outcome: 'COMPARED', comparison: c, attachment: 'k.pdf'});
  assert.equal(subject, 'Διαδόχου · Καρτέλα ΜΑΝΤΖΙΛΑΣ Δεκέμβριο 2026 · υπάρχουν διαφορές');
  assert.match(text, /λείπει από το MyWorkStation: ΤΙΜΟΛΟΓΙΟ ΤΔΑ 16641 της 20\/12\/2026 \(268,11 €\)/);
  assert.match(text, /όχι στην καρτέλα: 00ΤΔΓ 16999 της 21\/12\/2026 \(50,00 €\)/);
  assert.match(text, /Πληρωμές του μήνα: καρτέλα 400,00 €, MyWorkStation 300,00 € \(διαφορά -100,00 €\)/);
});

test('26/12: reply without a usable attachment is reported, not guessed', async () => {
  assert.deepEqual(await readStatementAttachment([]), {outcome: 'NO_ATTACHMENT'});
  assert.equal((await readStatementAttachment([{filename: 'scan.jpg', contentType: 'image/jpeg', data: Buffer.from('x')}])).outcome, 'NO_ATTACHMENT');
});

test('26/12: replies job: no IMAP connection without open requests; matches by code; one reply per request', async () => {
  const gate = {enabled: async ids => new Set(ids)};
  let connected = 0;
  const imap = async (config, fn) => {connected++; return fn({
    searchSince: async () => [5, 6],
    headers: async () => [{uid: 5, header: 'Subject: Re: other\r\n'}, {uid: 6, header: 'Subject: Re: [ΚΑΡΤΕΛΑ AB12CD34]\r\n'}],
    message: async () => Buffer.from('Subject: Re: [ΚΑΡΤΕΛΑ AB12CD34]\r\nFrom: a@alfa.gr\r\nContent-Type: text/plain\r\n\r\nΣυνημμένη η καρτέλα (ξεχάσαμε το αρχείο)'),
  });};
  const empty = {async $queryRaw() {return [];}};
  assert.deepEqual(await runStatementReplies(empty, {send: async () => ({}), moduleGate: gate, config: {host: 'h'}, imap}), {skipped: 'NO_OPEN_REQUESTS'});
  assert.equal(connected, 0);
  assert.deepEqual(await runStatementReplies(empty, {send: async () => ({}), moduleGate: gate, config: null, imap}), {skipped: 'IMAP_NOT_CONFIGURED'});
  const inserts = [], sent = [];
  const db = {
    async $queryRaw(strings) {
      const sql = strings.join('?');
      if (sql.includes('NOT EXISTS')) return [{companyId: 'c1', storeId: 's1', storeName: 'Διαδόχου', createdAt: new Date('2026-12-31T19:00:00Z'), token: 'AB12CD34', month: '2026-12', supplierId: 'sup1', supplierName: 'ΑΛΦΑ', to: 'a@alfa.gr'}];
      if (sql.includes('"User" u')) return [{email: 'owner@example.invalid'}];
      return [];
    },
    async $executeRaw(strings, ...values) {if (strings.join('?').includes('INSERT')) inserts.push(values); return 1;}};
  const r = await runStatementReplies(db, {send: async m => {sent.push(m); return {accepted: [m.to]};}, moduleGate: gate, config: {host: 'h'}, imap});
  assert.deepEqual(r, {processed: 1, results: [{token: 'AB12CD34', outcome: 'NO_ATTACHMENT', ok: null}]});
  assert.equal(inserts[0][3], STATEMENT_RECEIVED);
  assert.match(sent[0].subject, /Καρτέλα ΑΛΦΑ Δεκέμβριο 2026 · χρειάζεται έλεγχος/);
});

test('26/12: replies wired (results route, Claude tool, scheduler with kill switch)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /app\.get\("\/api\/commerce\/supplier-statement-results",auth,commerceTenantGuard,requireCompanyModule\("INVENTORY"\),createStatementResultsHandler\(\)\)/);
  assert.match(index, /SUPPLIER_STATEMENT_REPLIES_ENABLED!=="false"\)supplierStatementRepliesScheduler\.start\(\)/);
  assert.match(readFileSync(new URL('../src/integrations/claude-workstation/supplier-reconciliation-tools.js', import.meta.url), 'utf8'), /name: 'mws_supplier_statement_results'/);
});

test('26/12: Excel statement (dates, number formats) is read into the same lines', async t => {
  let XLSX; try {XLSX = (await import('xlsx')).default;} catch {t.skip('xlsx not installed'); return;}
  const {spreadsheetLines} = await import('../src/services/supplier-statement-replies.js');
  const ws = XLSX.utils.aoa_to_sheet([['Ημ/νία', 'Παραστατικό', 'Χρέωση', 'Πίστωση', 'Υπόλοιπο'],
    [new Date(Date.UTC(2026, 11, 2)), 'ΤΙΜΟΛΟΓΙΟ ΤΔΑ 16295', 674.81, '', 674.81], [new Date(Date.UTC(2026, 11, 10)), 'ΕΙΣΠΡΑΞΗ', '', 400, 274.81]], {cellDates: true});
  for (const c of ['C2', 'E2', 'D3', 'E3']) ws[c].z = '#,##0.00';
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Καρτέλα');
  const lines = await spreadsheetLines(XLSX.write(wb, {type: 'buffer', bookType: 'xlsx'}));
  const s = parseStatement(lines);
  assert.deepEqual(s.entries.map(e => [e.kind, e.amount]), [['INVOICE', 674.81], ['PAYMENT', 400]]);
  assert.equal(s.closing, 274.81);
});

test('26/12: a fresh email from the supplier (no code, e.g. to the store address) matches its open request by sender', async () => {
  const gate = {enabled: async ids => new Set(ids)};
  const imap = async (config, fn) => fn({
    searchSince: async () => [9],
    headers: async () => [{uid: 9, header: 'Subject: Καρτέλα Δεκεμβρίου\r\nFrom: Λογιστήριο <Orders@Alfa.gr>\r\nTo: diadoxou@example.invalid\r\n'}],
    message: async () => Buffer.from('Subject: x\r\nFrom: orders@alfa.gr\r\nContent-Type: text/plain\r\n\r\nκαρτέλα'),
  });
  const db = {
    async $queryRaw(strings) {const sql = strings.join('?');
      if (sql.includes('NOT EXISTS')) return [{companyId: 'c1', storeId: 's1', storeName: 'Διαδόχου', createdAt: new Date('2026-12-31T19:00:00Z'), token: 'ZZ99ZZ99', month: '2026-12', supplierId: 'sup1', supplierName: 'ΑΛΦΑ', to: 'orders@alfa.gr'}];
      return [];},
    async $executeRaw() {return 1;}};
  const r = await runStatementReplies(db, {send: async () => ({accepted: []}), moduleGate: gate, config: {host: 'h'}, imap});
  assert.equal(r.processed, 1);
  assert.equal(r.results[0].token, 'ZZ99ZZ99');
});

test('26/12: Papaki 2.0 incoming server is mail-gr.securemail.pro when sending via smtp-gr', async () => {
  const {imapConfig} = await import('../src/services/imap-mini.js');
  assert.equal(imapConfig({SMTP_HOST: 'smtp-gr.securemail.pro', SMTP_USER: 'support@myworkstation.gr', SMTP_PASSWORD: 'p'}).host, 'mail-gr.securemail.pro');
  assert.equal(imapConfig({SMTP_HOST: 'smtp.example.gr', SMTP_USER: 'u', SMTP_PASSWORD: 'p'}).host, 'imap.example.gr');
  assert.equal(imapConfig({SMTP_HOST: 'smtp-gr.securemail.pro', IMAP_HOST: 'x.gr', SMTP_USER: 'u', SMTP_PASSWORD: 'p'}).host, 'x.gr');
});

test('ένα κακόβουλο ή χαλασμένο συνημμένο δεν παγώνει το πρόγραμμα', async () => {
  const {spreadsheetLines} = await import('../src/services/supplier-statement-replies.js');
  const bomb = Buffer.from('<!--'.repeat(300000)); let ticks = 0;
  const timer = setInterval(() => ticks++, 50), started = Date.now();
  try {await assert.rejects(spreadsheetLines(bomb, {limits: {bytes: 8 * 1024 * 1024, ms: 1500, memoryMb: 384}}), /SPREADSHEET_TIMEOUT/);} finally {clearInterval(timer);}
  assert.ok(Date.now() - started < 6000); assert.ok(ticks >= 10, 'το κύριο πρόγραμμα συνέχισε να δουλεύει');
  await assert.rejects(spreadsheetLines(Buffer.alloc(0)), /SPREADSHEET_SIZE/);
  await assert.rejects(spreadsheetLines(Buffer.alloc(20), {limits: {bytes: 10, ms: 1000, memoryMb: 64}}), /SPREADSHEET_SIZE/);
});
