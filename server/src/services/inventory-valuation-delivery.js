import {createHash} from 'node:crypto';
import {z} from 'zod';
import {sendEmail} from './mail.js';
import {valuationAttachment, valuationEmail, valuationPresentation} from './inventory-valuation-export.js';

const kind = 'INVENTORY_VALUATION_MAIL';
const limit = 10 * 1024 * 1024;
const formatSchema = z.enum(['pdf', 'xlsx']);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const error = (status, message) => Object.assign(new Error(message), {status});
const missingReport = () => error(404, 'Δεν βρέθηκαν όλες οι επιλεγμένες απογραφές στο κατάστημα.');
const reportHash = report => hash(report);
const stocktakeKey = ids => hash([...new Set(ids)].sort());
const optionList = items => [...new Set(items.map(email => email.trim().toLowerCase()))].sort();

export function createValuationDeliveryHandler({db, schema, readValuation, authorizeValuation, canDistributeValuation, send = sendEmail}) {
  const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);
  const exportSchema = schema.extend({format:formatSchema, reportHash:fingerprint});
  const emailSchema = schema.extend({
    reportHash:fingerprint,
    operationId:z.string().uuid(),
    recipients:z.array(z.string().trim().max(254).email()).min(1).max(10),
    formats:z.array(formatSchema).min(1).max(2),
  });
  const log = db.workforceAuditLog;
  async function verifyAccess(req, storeId, report) {
    const historyAllowed = await authorizeValuation(req, storeId);
    if (!historyAllowed && report.stocktakes.some(stocktake => stocktake.status === 'FINALIZED')) {
      throw error(403, 'Δεν έχεις πρόσβαση σε ολοκληρωμένες απογραφές.');
    }
  }

  async function history(scope, entityId) {
    const attempts = await log.findMany({
      where:{...scope, entityId, entityType:kind, action:'VALUATION_MAIL_ATTEMPT'},
      orderBy:[{createdAt:'desc'}, {id:'desc'}], take:30,
    });
    const outcomes = await log.findMany({
      where:{...scope, entityId, entityType:kind, action:'VALUATION_MAIL_RESULT', id:{in:attempts.map(a => a.id + ':result')}},
    });
    const byId = new Map(outcomes.map(row => [row.id, row.afterJson]));
    return attempts.map(attempt => ({
      id:attempt.id,
      at:attempt.createdAt,
      subject:attempt.afterJson.subject,
      recipients:attempt.afterJson.recipients,
      formats:attempt.afterJson.formats,
      ...(byId.get(attempt.id + ':result') ?? {status:'PENDING'}),
    }));
  }

  async function delivery(req, input, report, scope, entityId) {
    const recipients = optionList(input.recipients);
    const formats = [...new Set(input.formats)].sort();
    const actorUserId = req.user.id;
    if (!actorUserId) throw error(403, 'Απαιτείται προσωπική σύνδεση για αποστολή.');
    const id = 'valuation-mail:' + hash([scope.companyId, scope.storeId, actorUserId, input.operationId]);
    const payload = hash([entityId, input.reportHash, recipients, formats]);
    const where = {id, ...scope, entityId, entityType:kind, actorUserId};
    const findExisting = async () => {
      const attempt = await log.findUnique({where:{id}});
      if (!attempt) return null;
      if (attempt.afterJson?.payload !== payload) throw error(409, 'Το αίτημα αποστολής έχει ήδη χρησιμοποιηθεί.');
      const result = await log.findFirst({where:{...scope, entityId, entityType:kind, id:id + ':result'}});
      return result?.afterJson ?? {status:'PENDING'};
    };
    const existing = await findExisting();
    if (existing) return existing;
    const attachments = await Promise.all(formats.map(format => valuationAttachment(report, format)));
    if (attachments.reduce((size, attachment) => size + attachment.content.length, 0) > limit) {
      throw error(413, 'Τα συνημμένα υπερβαίνουν τα 10 MB. Δοκιμάστε μικρότερη επιλογή απογραφών.');
    }

    await verifyAccess(req, scope.storeId, report);
    const message = valuationEmail(report);
    const {count} = await log.createMany({
      data:[{...where, action:'VALUATION_MAIL_ATTEMPT', afterJson:{payload, recipients, formats, subject:message.subject}}],
      skipDuplicates:true,
    });
    if (!count) return await findExisting();

    let outcome;
    try {
      const sent = await send({...scope, ...message, attachments, to:recipients, includeDeliveryResult:true});
      const accepted = (sent.accepted ?? []).filter(addr => recipients.includes(addr));
      const rejected = recipients.filter(addr => !accepted.includes(addr));
      outcome = {
        status:!accepted.length ? 'FAILED' : rejected.length ? 'PARTIAL' : 'SENT',
        accepted, rejected, messageId:sent.messageId ?? null,
      };
    } catch (cause) {
      // A transport timeout can occur after acceptance. Preserve the claim and
      // never automatically send again when delivery is unknown.
      outcome = {status:[403,422,503].includes(cause?.status) ? 'FAILED' : 'UNKNOWN'};
    }
    await log.create({data:{...where, id:id + ':result', action:'VALUATION_MAIL_RESULT', afterJson:outcome}});
    return outcome;
  }

  return action => async (req, res, next) => {
    try {
      const parsed = (action === 'email' ? emailSchema : action === 'export' ? exportSchema : schema).safeParse(req.body);
      if (!parsed.success) throw error(400, action === 'email' ?
        'Επίλεξε απογραφές, μία ή δύο μορφές αρχείου και έως 10 έγκυρους παραλήπτες.' :
        'Επίλεξε κατάστημα και έως 200 απογραφές του.');
      const input = parsed.data;
      const deliveryAllowed = canDistributeValuation(req.user);
      if (action !== 'preview' && !deliveryAllowed) {
        throw error(403, 'Δεν έχεις πρόσβαση στην εξαγωγή ή αποστολή της αποτίμησης.');
      }
      res.set('Cache-Control', 'private, no-store');
      const report = await readValuation(req, input);
      if (!report) throw missingReport();
      await verifyAccess(req, input.storeId, report);
      if (action === 'preview') return res.json({...report, reportHash:reportHash(report), emailSubject:valuationPresentation(report).subject, deliveryAllowed});
      if (input.reportHash && input.reportHash !== reportHash(report)) {
        throw error(409, 'Η αναφορά άλλαξε. Άνοιξε ξανά την προεπισκόπηση πριν συνεχίσεις.');
      }
      if (action === 'export') {
        const file = await valuationAttachment(report, input.format);
        await verifyAccess(req, input.storeId, report);
        return res.json({filename:file.filename, mimeType:file.contentType, base64:file.content.toString('base64')});
      }
      const scope = {companyId:req.user.companyId, storeId:input.storeId};
      const entityId = stocktakeKey(input.stocktakeIds);
      if (action === 'history') {
        const items = await history(scope, entityId);
        await verifyAccess(req, input.storeId, report);
        return res.json({items});
      }
      return res.json(await delivery(req, input, report, scope, entityId));
    } catch (cause) {
      return next(cause);
    }
  };
}
