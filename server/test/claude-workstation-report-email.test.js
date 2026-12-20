import test from 'node:test';
import assert from 'node:assert/strict';
import {listReportRecipients, buildReportPdf, createReportMailer} from '../src/integrations/claude-workstation/report-email.js';

test('recipients: not revoked, only this store, invalid/test domains dropped', async () => {
  let sql = '';
  const db = {$queryRaw: async (strings, ...values) => {sql = strings.join('?'); assert.deepEqual(values, ['c1', 'st1']);
    return [{email: 'a@example.com', verified: false}, {email: 'lab-report-a-20261101@example.invalid', verified: false}, {email: 'b@example.com', verified: true}];}};
  const r = await listReportRecipients(db, {companyId: 'c1', storeId: 'st1'});
  assert.deepEqual(r, [{email: 'a@example.com', verified: false}, {email: 'b@example.com', verified: true}]);
  assert.match(sql, /"revokedAt" IS NULL/); assert.match(sql, /"storeId"=\?/); assert.doesNotMatch(sql, /IS NULL\)/);
});

test('pdf: Greek text renders to a PDF buffer', async () => {
  const pdf = await buildReportPdf({title: 'Έλεγχος ταμείων 18/12', storeName: 'Αχαρνών 309', generatedAt: '20/12/26, 12:40',
    sections: [{heading: 'Βάρδιες', text: 'Θεόφιλος −5,36 €\nΒιολέτα +3,90 €'}]});
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF'); assert.ok(pdf.length > 1000);
});

test('mailer: PDF attachment, single recipient, SMTP config required', async () => {
  const sent = [];
  const send = createReportMailer({env: {SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASSWORD: 'p', MAIL_FROM: 'reports@test.gr'},
    createTransport: () => ({sendMail: async m => {sent.push(m); return {accepted: [m.to], rejected: [], messageId: 'id'};}})});
  const r = await send({companyId: 'c1', storeId: 'st1', to: 'a@example.com', subject: 'Θέμα', text: 'κείμενο', pdf: Buffer.from('%PDF'), filename: 'r.pdf'});
  assert.deepEqual(r.accepted, ['a@example.com']); assert.equal(sent[0].attachments[0].contentType, 'application/pdf'); assert.equal(sent[0].to, 'a@example.com');
  const none = createReportMailer({env: {}});
  await assert.rejects(none({companyId: 'c1', storeId: 'st1', to: 'a@example.com', subject: 'x', text: 'y', pdf: Buffer.from('x'), filename: 'r.pdf'}), {code: 'MWS_SMTP_NOT_CONFIGURED'});
  await assert.rejects(send({companyId: 'c1', storeId: 'st1', to: 'a@example.com', subject: 'x\r\nBcc: z@z.z', text: 'y', pdf: Buffer.from('x'), filename: 'r.pdf'}));
});
