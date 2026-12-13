import {randomUUID} from 'node:crypto';
import {FIXTURE_ID, syntheticFixture} from './synthetic-fixture.js';

export const LAB_AUDIENCE = 'myworkstation-chatgpt-lab';
const LAB_ENVIRONMENT = 'MYWORKSTATION_LAB';
const SCOPE = 'lab:preview';

export class LabPreviewError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const fail = (code, status) => { throw new LabPreviewError(code, status); };
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const plainObject = value => value !== null && typeof value === 'object' &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const nameKey = value => typeof value === 'string' ? value.trim().normalize('NFC').toLowerCase() : '';

export function strictIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.toISOString().slice(0, 10) === value ? value : null;
}

// Explicit positive EUR decimal strings; direction is a separate required field.
// Locale-specific bank formats belong in future reviewed file adapters.
export function euroCents(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d{0,8})\.\d{2}$/.test(value)) return null;
  const [whole, fraction] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction);
  return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
}

export function previewSyntheticRows(rows, suppliers) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100 || !Array.isArray(suppliers) || suppliers.length > 100) fail('INVALID_FIXTURE');
  const identities = new Map();
  for (const row of rows) {
    if (plainObject(row) && identifier(row.accountRef) && identifier(row.reference)) {
      const key = JSON.stringify([row.accountRef, row.reference]);
      identities.set(key, (identities.get(key) || 0) + 1);
    }
  }
  return rows.map((row, index) => {
    const result = {row: index + 1, status: 'INVALID', supplierId: null};
    if (!plainObject(row) || !identifier(row.accountRef) || !identifier(row.reference)) return {...result, reason: 'INVALID_IDENTITY'};
    result.reference = row.reference;
    if (!strictIsoDate(row.date)) return {...result, reason: 'INVALID_DATE'};
    const cents = euroCents(row.amount);
    if (cents === null || row.currency !== 'EUR') return {...result, reason: 'INVALID_AMOUNT_OR_CURRENCY'};
    if (!['INCOMING', 'OUTGOING'].includes(row.direction)) return {...result, reason: 'INVALID_DIRECTION'};
    if (identities.get(JSON.stringify([row.accountRef, row.reference])) > 1) return {...result, status: 'DUPLICATE', reason: 'REPEATED_TRANSACTION_ID'};
    if (row.direction === 'INCOMING') return {...result, status: 'EXCLUDED', reason: 'INCOMING_TRANSFER'};
    const beneficiary = nameKey(row.beneficiary);
    const candidates = beneficiary ? suppliers.filter(s => identifier(s.id) && nameKey(s.name) === beneficiary) : [];
    if (candidates.length !== 1) return {...result, status: 'PENDING', reason: candidates.length > 1 ? 'AMBIGUOUS_SUPPLIER' : 'NO_SUPPLIER_MATCH'};
    return {...result, status: 'MATCHED', supplierId: candidates[0].id, amountCents: cents, date: row.date};
  });
}

const tools = [
  {name: 'lab_connection_status', description: 'Read the configured synthetic LAB preview boundary. Account linking is not implemented.', inputSchema: {type: 'object', properties: {}, additionalProperties: false}},
  {name: 'lab_preview_bank_rows', description: 'Preview the built-in fictional bank fixture only. Does not read files, invoices or real transactions.', inputSchema: {type: 'object', properties: {fixtureId: {type: 'string', enum: [FIXTURE_ID]}}, required: ['fixtureId'], additionalProperties: false}},
  {name: 'lab_get_preview', description: 'Read a synthetic preview created by the same current grant before it expires.', inputSchema: {type: 'object', properties: {previewId: {type: 'string', format: 'uuid'}}, required: ['previewId'], additionalProperties: false}},
].map(tool => ({...tool, annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false}}));

/**
 * Unmounted integration core. The host MUST authenticate the credential, check
 * live revocation/permissions and return a trusted principal through authorize.
 * This is not an OAuth server or an MCP transport. No DB or financial writer.
 */
export function createLabPreviewCore({binding, authorize, now = Date.now, ttlMs = 300_000, capacity = 20} = {}) {
  if (!plainObject(binding) || binding.environment !== LAB_ENVIRONMENT ||
      !['companyId', 'storeId', 'actorId'].every(key => identifier(binding[key])) ||
      typeof authorize !== 'function' || typeof now !== 'function' ||
      !Number.isInteger(ttlMs) || ttlMs < 1000 || ttlMs > 300_000 ||
      !Number.isInteger(capacity) || capacity < 1 || capacity > 100) fail('INVALID_CONFIGURATION');
  const boundary = Object.freeze({...binding});
  const previews = new Map();

  async function principalFor(credential) {
    let principal;
    try { principal = await authorize(credential); }
    catch { fail('UNAUTHENTICATED', 401); }
    const time = now();
    if (!plainObject(principal) || !Number.isSafeInteger(time) || !identifier(principal.grantId) ||
        principal.audience !== LAB_AUDIENCE || principal.revoked !== false ||
        !Number.isSafeInteger(principal.expiresAt) || principal.expiresAt <= time) fail('UNAUTHENTICATED', 401);
    if (principal.environment !== LAB_ENVIRONMENT || principal.companyId !== boundary.companyId ||
        principal.storeId !== boundary.storeId || principal.subject !== boundary.actorId ||
        !Array.isArray(principal.scopes) || !principal.scopes.includes(SCOPE)) fail('FORBIDDEN', 403);
    // Capture trusted fields now; do not retain mutable authorizer-owned objects.
    return {grantId: principal.grantId, expiresAt: principal.expiresAt, time};
  }

  return Object.freeze({
    async listTools(credential) {
      await principalFor(credential);
      return structuredClone(tools);
    },
    async callTool(credential, name, args = {}) {
      const principal = await principalFor(credential);
      const tool = tools.find(t => t.name === name);
      if (!tool) fail('UNKNOWN_TOOL', 404);
      if (!plainObject(args) || Object.keys(args).some(key => !Object.hasOwn(tool.inputSchema.properties, key))) fail('INVALID_ARGUMENTS');
      if (name === 'lab_connection_status') return {synthetic: true, previewOnly: true, environment: LAB_ENVIRONMENT, storeId: boundary.storeId, accountLinkingImplemented: false, financialWritesEnabled: false};
      for (const [id, preview] of previews) if (preview.expiresAt <= principal.time) previews.delete(id);
      if (name === 'lab_preview_bank_rows') {
        if (args.fixtureId !== FIXTURE_ID) fail('UNKNOWN_FIXTURE');
        if (previews.size >= capacity) fail('PREVIEW_CAPACITY_REACHED', 429);
        const fixture = syntheticFixture();
        const preview = {previewId: randomUUID(), fixtureId: FIXTURE_ID, synthetic: true, previewOnly: true,
          expiresAt: Math.min(principal.time + ttlMs, principal.expiresAt), rows: previewSyntheticRows(fixture.rows, fixture.suppliers)};
        previews.set(preview.previewId, {...structuredClone(preview), grantId: principal.grantId});
        return preview;
      }
      if (typeof args.previewId !== 'string' || !/^[0-9a-f-]{36}$/.test(args.previewId)) fail('INVALID_ARGUMENTS');
      const saved = previews.get(args.previewId);
      if (!saved || saved.grantId !== principal.grantId) fail('PREVIEW_NOT_FOUND', 404);
      const {grantId, ...preview} = saved;
      return structuredClone(preview);
    },
  });
}
