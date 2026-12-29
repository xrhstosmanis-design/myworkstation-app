// 26/12/2026 — Ελάχιστος πελάτης IMAP (μόνο ανάγνωση) για τις απαντήσεις των προμηθευτών στο αίτημα καρτέλας πελάτη.
// Συνδέεται με TLS στο κεντρικό γραμματοκιβώτιο (το ίδιο με το MAIL_FROM), ψάχνει μηνύματα των τελευταίων ημερών και
// διαβάζει θέμα, αποστολέα και συνημμένα. Δεν σβήνει, δεν μετακινεί και δεν σημαδεύει μηνύματα (BODY.PEEK).
// Χωρίς εξωτερική βιβλιοθήκη: το project δεν έχει πελάτη IMAP.
import tls from 'node:tls';

export function imapConfig(env = process.env) {
  const smtpHost = String(env.SMTP_HOST || '').trim();
  // 26/12/2026: Papaki 2.0 — εξερχόμενα smtp-gr.securemail.pro, εισερχόμενα mail-gr.securemail.pro (οδηγίες Papaki).
  const known = {'smtp-gr.securemail.pro': 'mail-gr.securemail.pro'}[smtpHost.toLowerCase()];
  const host = String(env.IMAP_HOST || known || (smtpHost.startsWith('smtp.') ? 'imap.' + smtpHost.slice(5) : '')).trim();
  const user = String(env.IMAP_USER || env.SMTP_USER || '').trim(), password = String(env.IMAP_PASSWORD || env.SMTP_PASSWORD || '');
  const port = Number(env.IMAP_PORT || 993);
  return host && user && password ? {host, port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 993, user, password, mailbox: String(env.IMAP_MAILBOX || 'INBOX')} : null;
}

const quote = s => '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const imapDate = d => `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

// Μία απάντηση IMAP: γραμμές + literals {n}. Επιστρέφει [{line, literal?}] μέχρι τη γραμμή με το tag.
export function takeResponse(buffer, tag) {
  const items = [];
  let pos = 0;
  while (true) {
    const nl = buffer.indexOf('\r\n', pos);
    if (nl < 0) return null;
    const line = buffer.subarray(pos, nl).toString('utf8');
    const lit = line.match(/\{(\d+)\}$/);
    if (lit) {
      const n = Number(lit[1]), start = nl + 2;
      if (buffer.length < start + n) return null;
      items.push({line, literal: buffer.subarray(start, start + n)});
      pos = start + n;
      continue;
    }
    items.push({line});
    pos = nl + 2;
    if (line.startsWith(tag + ' ')) return {items, rest: buffer.subarray(pos), status: line.slice(tag.length + 1).split(' ')[0]};
  }
}

export async function withImap(config, fn, {timeoutMs = 60_000, connect = tls.connect} = {}) {
  const socket = connect({host: config.host, port: config.port, servername: config.host, timeout: timeoutMs});
  let buffer = Buffer.alloc(0), waiter = null, n = 0, failure = null;
  const wake = () => {if (waiter) {const w = waiter; waiter = null; w();}};
  socket.on('data', chunk => {buffer = Buffer.concat([buffer, chunk]); wake();});
  socket.on('error', e => {failure = e; wake();});
  socket.on('timeout', () => {failure = new Error('IMAP timeout'); socket.destroy(); wake();});
  socket.on('close', () => {failure = failure || new Error('IMAP closed'); wake();});
  const wait = () => new Promise(r => {waiter = r;});
  const until = async test => {while (true) {const r = test(); if (r) return r; if (failure) throw failure; await wait();}};
  await until(() => buffer.indexOf('\r\n') >= 0);
  const greeting = buffer.subarray(0, buffer.indexOf('\r\n')).toString();
  buffer = buffer.subarray(buffer.indexOf('\r\n') + 2);
  if (!greeting.startsWith('* OK')) {socket.destroy(); throw new Error('IMAP greeting refused');}
  const command = async text => {
    const tag = 'M' + (++n);
    socket.write(`${tag} ${text}\r\n`);
    const r = await until(() => takeResponse(buffer, tag));
    buffer = r.rest;
    if (r.status !== 'OK') throw Object.assign(new Error(`IMAP ${text.split(' ')[0]} ${r.status}`), {imap: r.items.at(-1)?.line});
    return r.items;
  };
  try {
    await command(`LOGIN ${quote(config.user)} ${quote(config.password)}`);
    await command(`EXAMINE ${quote(config.mailbox)}`);   // μόνο ανάγνωση
    const api = {
      async searchSince(date) {
        const items = await command(`UID SEARCH SINCE ${imapDate(date)}`);
        const line = items.find(i => i.line.startsWith('* SEARCH'))?.line || '';
        return line.slice(8).trim().split(/\s+/).filter(Boolean).map(Number).filter(Number.isInteger);
      },
      async headers(uids) {
        if (!uids.length) return [];
        const items = await command(`UID FETCH ${uids.join(',')} (UID BODY.PEEK[HEADER.FIELDS (SUBJECT FROM DATE MESSAGE-ID TO)])`);
        return items.filter(i => i.literal).map(i => ({uid: Number(i.line.match(/UID (\d+)/)?.[1]), header: i.literal.toString('latin1')})).filter(x => x.uid);
      },
      async message(uid) {
        const items = await command(`UID FETCH ${uid} (UID BODY.PEEK[])`);
        return items.find(i => i.literal)?.literal || null;
      },
    };
    return await fn(api);
  } finally {
    try {socket.write(`Z LOGOUT\r\n`);} catch {/* */}
    socket.destroy();
  }
}

// Κεφαλίδες με 8-bit UTF-8 (RFC 6532) διαβάζονται ως UTF-8· αλλιώς μένουν latin1 για τα =?..?= .
export function headerText(latin1) {
  const utf = Buffer.from(String(latin1), 'latin1').toString('utf8');
  return utf.includes('\uFFFD') ? String(latin1) : utf;
}
// ── MIME ──────────────────────────────────────────────────────────────────────────────────────────────
const decodeCharset = (bytes, charset) => {
  const cs = String(charset || 'utf-8').toLowerCase().replace(/^windows-?1253$/, 'windows-1253');
  try {return new TextDecoder(cs).decode(bytes);} catch {return Buffer.from(bytes).toString('utf8');}
};
export function decodeWords(value) {
  return String(value || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, text) => {
    const bytes = /b/i.test(enc) ? Buffer.from(text, 'base64') : Buffer.from(text.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
    return decodeCharset(bytes, cs);
  });
}
export function parseHeaders(text) {
  const out = {};
  for (const raw of String(text).replace(/\r\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = raw.indexOf(':'); if (i <= 0) continue;
    const key = raw.slice(0, i).trim().toLowerCase(); if (!(key in out)) out[key] = raw.slice(i + 1).trim();
  }
  return out;
}
const param = (header, name) => {
  const h = String(header || '');
  const star = h.match(new RegExp(`${name}\\*=([^']*)'[^']*'([^;]+)`, 'i'));
  if (star) {
    const bytes = Buffer.from(star[2].replace(/%([0-9A-Fa-f]{2})/g, (m, x) => String.fromCharCode(parseInt(x, 16))), 'latin1');
    return decodeCharset(bytes, star[1] || 'utf-8');
  }
  const parts = [...h.matchAll(new RegExp(`${name}\\*(\\d+)\\*?=("?)([^";]*)\\2`, 'gi'))];
  if (parts.length) return decodeWords(parts.sort((a, b) => a[1] - b[1]).map(p => p[3]).join(''));
  const m = h.match(new RegExp(`${name}=("?)([^";]*)\\1`, 'i'));
  return m ? decodeWords(m[2]) : null;
};
const body = (bytes, encoding) => {
  const e = String(encoding || '').toLowerCase();
  if (e === 'base64') return Buffer.from(bytes.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (e === 'quoted-printable') return Buffer.from(bytes.toString('latin1').replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
  return bytes;
};
// Συνημμένα και απλό κείμενο από ένα πλήρες μήνυμα (έως 8 επίπεδα multipart).
export function parseMessage(raw, depth = 0) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  const split = buf.indexOf('\r\n\r\n') >= 0 ? buf.indexOf('\r\n\r\n') : buf.indexOf('\n\n');
  const headText = buf.subarray(0, split < 0 ? buf.length : split).toString('latin1');
  const content = split < 0 ? Buffer.alloc(0) : buf.subarray(split + (buf[split] === 13 ? 4 : 2));
  const h = parseHeaders(headerText(headText)), type = String(h['content-type'] || 'text/plain').split(';')[0].trim().toLowerCase();
  const out = {headers: h, subject: decodeWords(h.subject || ''), from: decodeWords(h.from || ''), text: '', attachments: []};
  if (type.startsWith('multipart/') && depth < 8) {
    const boundary = param(h['content-type'], 'boundary');
    if (!boundary) return out;
    const marker = Buffer.from('--' + boundary);
    let pos = content.indexOf(marker);
    while (pos >= 0) {
      const start = content.indexOf('\n', pos) + 1, next = content.indexOf(marker, start);
      if (start <= 0 || next < 0) break;
      const part = parseMessage(content.subarray(start, next - (content[next - 2] === 13 ? 2 : 1)), depth + 1);
      out.text += part.text; out.attachments.push(...part.attachments);
      pos = next;
      if (content.subarray(next + marker.length, next + marker.length + 2).toString() === '--') break;
    }
    return out;
  }
  const disposition = h['content-disposition'] || '', filename = param(disposition, 'filename') || param(h['content-type'], 'name');
  const data = body(content, h['content-transfer-encoding']);
  if (filename || /^attachment/i.test(disposition) || /^(application|image)\//.test(type)) out.attachments.push({filename: filename || 'attachment', contentType: type, data});
  else if (type === 'text/plain') out.text += decodeCharset(data, param(h['content-type'], 'charset'));
  return out;
}
