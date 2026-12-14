import {randomBytes} from 'node:crypto';
import {deny} from './errors.js';

export const contextSchema = {oneOf: [
  {type: 'object', additionalProperties: false, properties: {kind: {type: 'string', const: 'all_stores'}}, required: ['kind']},
  {type: 'object', additionalProperties: false, properties: {kind: {type: 'string', const: 'selected_store'},
    companyId: {type: 'string', minLength: 1, maxLength: 160}, storeId: {type: 'string', minLength: 1, maxLength: 160}}, required: ['kind', 'companyId', 'storeId']},
]};
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const exact = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
export function parseContext(value) {
  if (exact(value, ['kind']) && value.kind === 'all_stores') return {selection: null, allStores: true};
  if (exact(value, ['kind', 'companyId', 'storeId']) && value.kind === 'selected_store' &&
      ['companyId', 'storeId'].every(k => typeof value[k] === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value[k]))) {
    return {selection: {companyId: value.companyId, storeId: value.storeId}, allStores: false};
  }
  deny('MWS_EXPLICIT_STORE_SCOPE_REQUIRED', 422);
}
const annotations = {readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false};
const mime = {xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pdf: 'application/pdf'};
const keyOf = grant => JSON.stringify([grant.identity.userId, grant.identity.sessionId, grant.identity.sessionVersion, grant.identity.platform, grant.grantId]);

// Calls only explicitly supplied native readers/builders, never /ask or an AI provider.
export function createWorkstationReportCore({authorize, createSession, listStores, buildFile, definitions, publicOrigin, now = Date.now}) {
  const reports = new Map(), files = new Map();
  const reads = new Map(definitions.map(d => ['mws_' + d.name, d]));
  const recheck = async (token, grant) => {const current = await authorize(token); if (keyOf(current) !== keyOf(grant)) deny('MWS_CONTEXT_CHANGED', 401); return current;};
  const sweep = () => {for (const map of [reports, files]) for (const [id, r] of map) if (r.expiresAt <= now()) map.delete(id);};
  const id = () => randomBytes(32).toString('base64url');
  const ownReport = (grant, reportId) => {
    sweep(); const report = typeof reportId === 'string' && reports.get(reportId);
    if (!report || report.key !== keyOf(grant)) deny('MWS_REPORT_UNAVAILABLE', 404);
    return report;
  };
  const tools = [
    {name: 'mws_connection_status', description: 'Πραγματική σύνδεση MyWorkStation: τρέχων λογαριασμός, διαθέσιμη πρόσβαση και όρια.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
    {name: 'mws_list_stores', description: 'Τρέχοντα εξουσιοδοτημένα καταστήματα του πραγματικού συνδεδεμένου χρήστη. Καμία αλλαγή.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
    ...definitions.map(d => ({name: 'mws_' + d.name, description: d.description + ' Απαιτεί ρητό context καταστήματος ή κεντρικής αναφοράς. Επιστρέφει πραγματικά δεδομένα και reportId για Excel/PDF.',
      inputSchema: {type: 'object', additionalProperties: false, properties: {context: contextSchema, arguments: d.parameters}, required: ['context', 'arguments']}})),
    {name: 'mws_export_report', description: 'Εξάγει μόνο ήδη διαβασμένη αναφορά της ίδιας σύνδεσης σε πραγματικό Excel ή PDF, με νέα επαλήθευση δικαιωμάτων.',
      inputSchema: {type: 'object', additionalProperties: false, properties: {reportId: {type: 'string'}, format: {type: 'string', enum: ['xlsx', 'pdf']}}, required: ['reportId', 'format']}},
  ].map(t => ({...t, annotations}));
  return {
    async listTools(token) {await authorize(token); return tools;},
    async callTool(token, name, args) {
      sweep(); const grant = await authorize(token);
      if (name === 'mws_connection_status' || name === 'mws_list_stores') {
        if (!exact(args, [])) deny('MWS_INVALID_ARGUMENTS', 400);
        if (name === 'mws_connection_status') return {synthetic: false, displayName: grant.displayName,
          actorRole: grant.platform ? 'SUPER_ADMIN' : 'OWNER', readOnly: true, financialWritesEnabled: false,
          registeredReads: definitions.map(d => d.name), permissionsRecheckedOnEveryCall: true,
          remaining: ['native_mutations', 'uploads', 'partner_authorization', 'readonly_daily_cash_bridge', 'other_native_modules'], expiresAt: grant.expiresAt};
        const stores = await listStores(grant); await recheck(token, grant); return {synthetic: false, stores};
      }
      if (name === 'mws_export_report') {
        if (!exact(args, ['reportId', 'format']) || !Object.hasOwn(mime, args.format)) deny('MWS_INVALID_ARGUMENTS', 400);
        const report = ownReport(grant, args.reportId); await report.session.verify();
        const artifact = await buildFile(args.format, report.evidence);
        await recheck(token, grant); await report.session.verify(); ownReport(grant, args.reportId);
        if (files.size >= 24) deny('MWS_EXPORT_LIMIT', 429);
        if (artifact.mimeType !== mime[args.format] || !/^[A-Za-z0-9._-]{1,180}$/.test(artifact.filename || '') ||
            !Number.isInteger(artifact.size) || artifact.size < 1 || artifact.size > 10 * 1024 * 1024 || typeof artifact.base64 !== 'string') deny('MWS_EXPORT_INVALID', 502);
        const buffer = Buffer.from(artifact.base64, 'base64');
        if (buffer.length !== artifact.size || !artifact.filename.endsWith('.' + args.format) ||
            (args.format === 'pdf' ? buffer.subarray(0, 5).toString() !== '%PDF-' : buffer.subarray(0, 2).toString() !== 'PK')) deny('MWS_EXPORT_INVALID', 502);
        const fileId = id(), expiresAt = Math.min(now() + 300000, report.expiresAt, grant.expiresAt);
        files.set(fileId, {token, reportId: args.reportId, buffer, filename: artifact.filename, mimeType: artifact.mimeType, key: keyOf(grant), expiresAt});
        return {synthetic: false, reportId: args.reportId, filename: artifact.filename, mimeType: artifact.mimeType,
          size: buffer.length, expiresAt, downloadUrl: publicOrigin + '/chatgpt-workstation/files/' + fileId};
      }
      const definition = reads.get(name);
      if (!definition || !exact(args, ['context', 'arguments']) || !object(args.arguments)) deny('MWS_INVALID_OPERATION', 400);
      if (reports.size >= 64) deny('MWS_REPORT_LIMIT', 429);
      const context = parseContext(args.context), session = await createSession(grant, context);
      const evidence = await session.replay([{name: definition.name, args: args.arguments}]);
      await recheck(token, grant); await session.verify();
      const reportId = id(), expiresAt = Math.min(now() + 300000, grant.expiresAt);
      reports.set(reportId, {key: keyOf(grant), evidence, session, expiresAt});
      return {synthetic: false, reportId, expiresAt, evidence};
    },
    async downloadFile(fileId) {
      sweep(); const file = files.get(fileId); if (!file) deny('MWS_FILE_UNAVAILABLE', 404);
      const grant = await authorize(file.token); if (file.key !== keyOf(grant)) deny('MWS_FILE_UNAVAILABLE', 404);
      const report = ownReport(grant, file.reportId); await report.session.verify();
      await recheck(file.token, grant); ownReport(grant, file.reportId);
      return {buffer: file.buffer, filename: file.filename, mimeType: file.mimeType};
    },
  };
}
