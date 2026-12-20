import {fileURLToPath} from 'node:url';
import PDFDocument from 'pdfkit';
import nodemailer from 'nodemailer';
import {getMailConfig} from '../../services/mail.js';
import {assertCustomerDemoOutboundAllowed} from '../../customer-demo-runtime.js';
import {fail} from './errors.js';

const EMAIL = /^[^\s@,;<>"]{1,64}@[^\s@,;<>"]{1,190}\.[A-Za-z]{2,24}$/;
const FONT = fileURLToPath(new URL('../../../assets/fonts/DejaVuSans.ttf', import.meta.url));

// Recipients = every address the owner registered for automatic reports of THIS
// store only (owner decision 20/12/2026: each recipient gets only the stores they
// are registered for), except those that were revoked.
// Owner decision 20/12/2026: registration by the owner is the agreement;
// recipient-side email verification is not required for Claude sends.
export async function listReportRecipients(db, {companyId, storeId}) {
  const rows = await db.$queryRaw`SELECT DISTINCT ON (lower("email")) lower("email") AS "email", ("verifiedAt" IS NOT NULL) AS "verified", "storeId"
    FROM "AutomaticReportRecipient" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "revokedAt" IS NULL
    ORDER BY lower("email"), "verifiedAt" DESC NULLS LAST LIMIT 101`;
  if (rows.length > 100) fail('MWS_TOO_MANY_RECIPIENTS', 422);
  return rows.filter(r => EMAIL.test(r.email) && !/\.invalid$/i.test(r.email)).map(r => ({email: r.email, verified: r.verified === true}));
}

export function buildReportPdf({title, storeName, generatedAt, sections}) {
  const doc = new PDFDocument({size: 'A4', margin: 40, bufferPages: true, info: {Title: title, Author: 'MyWorkStation'}}), chunks = [];
  const done = new Promise((resolve, reject) => {doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);});
  doc.font(FONT);
  doc.fontSize(18).fillColor('#12304d').text('MyWorkStation');
  doc.fontSize(14).fillColor('#12304d').text(title);
  doc.fontSize(9).fillColor('#526477').text(`${storeName || ''}${storeName ? ' · ' : ''}${generatedAt}`).moveDown(0.8);
  for (const s of sections) {
    if (s.heading) doc.fontSize(12).fillColor('#12304d').text(s.heading).moveDown(0.2);
    if (s.text) doc.fontSize(10).fillColor('#172b3a').text(s.text, {lineGap: 2}).moveDown(0.6);
  }
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor('#8090a0').text(`Σελίδα ${i + 1}/${range.count} · Αναφορά από το Claude για το MyWorkStation`, 40, doc.page.height - 30, {lineBreak: false});
  }
  doc.end();
  return done;
}

export function createReportMailer({env = process.env, createTransport = nodemailer.createTransport} = {}) {
  return async function send({companyId, storeId, to, subject, text, pdf, filename}) {
    assertCustomerDemoOutboundAllowed({companyId, storeId});
    const config = getMailConfig(env);
    if (!config.host || !config.user || !config.password || !config.from) fail('MWS_SMTP_NOT_CONFIGURED', 503);
    if (!EMAIL.test(to) || /[\r\n]/.test(subject)) fail('MWS_INVALID_ARGUMENTS', 422);
    const transport = createTransport({host: config.host, port: config.port, secure: config.secure, auth: {user: config.user, pass: config.password},
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000});
    const result = await transport.sendMail({from: `MyWorkStation <${config.from}>`, to, subject, text,
      attachments: [{filename, content: pdf, contentType: 'application/pdf'}]});
    return {accepted: (result.accepted || []).map(String), rejected: (result.rejected || []).map(String), messageId: result.messageId || null};
  };
}
