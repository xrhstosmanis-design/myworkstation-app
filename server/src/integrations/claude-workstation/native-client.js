import {fail} from './errors.js';

const MAX_BYTES = 512 * 1024;
const DELETE_ALLOWED = [
  /^\/api\/purchase-orders\/[A-Za-z0-9_-]{1,180}\/lines\/[A-Za-z0-9_-]{1,180}$/,
  // Price Checker (21/12/2026): αποσύνδεση συσκευής, διακοπή παρακολούθησης καρτελακιού.
  /^\/api\/price-checker\/stores\/[A-Za-z0-9_-]{1,180}\/devices\/[A-Za-z0-9_-]{1,180}$/,
  /^\/api\/price-checker\/stores\/[A-Za-z0-9_-]{1,180}\/shelf-checks\/\d{6,18}$/,
];
// PUT μόνο για την καταγραφή τιμής καρτελακιού ραφιού, τη διάταξη πλήκτρων POS (με expectedVersion)
// και τον κανόνα αυτόματου συνοδευτικού κατηγορίας (mws_prepare_category_companion → mws_confirm).
const PUT_ALLOWED = [/^\/api\/price-checker\/stores\/[A-Za-z0-9_-]{1,180}\/shelf-checks$/, /^\/api\/store-pos\/stores\/[A-Za-z0-9_-]{1,180}\/layout$/,
  /^\/api\/owner-products\/category-companion$/];
// Δυαδική απάντηση μόνο από την προβολή βίντεο του Audit και τα συνημμένα του Chat καταστήματος.
const BINARY_ALLOWED = [/^\/api\/reports\/video-media\/[0-9a-f-]{36}$/,
  /^\/api\/store-chat\/stores\/[A-Za-z0-9_-]{1,180}\/messages\/[A-Za-z0-9_.%:-]{1,200}\/attachment$/];

// Calls ONLY allowlisted native MyWorkStation routes on the same process,
// with the user's own native bearer. The native middleware (owner company
// checks, BackofficeStaff grant/store enforcement, modules, licensing)
// therefore decides exactly as in the normal screens. No generic URL access.
export function createNativeClient({nativeOrigin, fetchImpl = fetch, timeoutMs = 30_000}) {
  return async function call(grant, {method, path, query, body, storeId, authorization, terminalPos, maxBytes = MAX_BYTES, timeout, binary = false}) {
    if (!['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(method) || typeof path !== 'string' || !path.startsWith('/api/')) fail('MWS_TOOL_INVALID', 500);
    // DELETE/PUT μόνο σε ρητά επιτρεπόμενες διαδρομές (ο native έλεγχος αποφασίζει δικαιώματα/κατάσταση).
    if (method === 'DELETE' && !DELETE_ALLOWED.some(r => r.test(path))) fail('MWS_TOOL_INVALID', 500);
    if (method === 'PUT' && !PUT_ALLOWED.some(r => r.test(path))) fail('MWS_TOOL_INVALID', 500);
    if (binary && (method !== 'GET' || !BINARY_ALLOWED.some(r => r.test(path)))) fail('MWS_TOOL_INVALID', 500);
    const url = new URL(path, nativeOrigin);
    if (url.origin !== nativeOrigin) fail('MWS_TOOL_INVALID', 500);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    // `authorization` is only ever a native support token issued for this grant.
    const headers = {Authorization: authorization || grant.identity.authorization, Accept: 'application/json', 'x-mws-via': 'claude'};
    // Staff requests are scoped by the native store header, as in the BackOffice.
    if (grant.kind === 'STAFF' && storeId !== undefined) {
      if (typeof storeId !== 'string' || !storeId) fail('MWS_STORE_REQUIRED', 422);
      headers['x-backoffice-store-id'] = storeId;
    }
    // Only the native terminal selector header may be added (cash overview).
    if (terminalPos !== undefined) {
      if (typeof terminalPos !== 'string' || !/^[A-Za-z0-9 _.-]{1,120}$/.test(terminalPos)) fail('MWS_INVALID_ARGUMENTS', 422);
      headers['x-mws-terminal-pos'] = terminalPos;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await fetchImpl(url, {method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual', signal: AbortSignal.timeout(Number.isFinite(timeout) ? Math.min(Math.max(timeout, 1_000), 180_000) : timeoutMs)});
    } catch {fail('MWS_NATIVE_UNAVAILABLE', 503);}
    // Το Προσωπικό με δικαίωμα ανάγνωσης παίρνει το συνημμένο ως JSON.
    if (binary && response.ok && !String(response.headers.get('content-type') || '').startsWith('application/json')) {
      const limit = Math.min(maxBytes, 80 * 1024 * 1024);
      if (Number(response.headers.get('content-length') || 0) > limit) {await response.body?.cancel(); fail('MWS_RESULT_TOO_LARGE', 422);}
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > limit) fail('MWS_RESULT_TOO_LARGE', 422);
      return {ok: true, status: response.status, bytes, mimeType: String(response.headers.get('content-type') || '').split(';')[0]};
    }
    const raw = await response.text();
    if (Buffer.byteLength(raw) > Math.min(maxBytes, 32 * 1024 * 1024)) fail('MWS_RESULT_TOO_LARGE', 422);
    let data = null;
    try {data = raw ? JSON.parse(raw) : null;} catch {data = null;}
    if (!response.ok) {
      const message = typeof data?.error === 'string' ? data.error.slice(0, 300) : null;
      return {ok: false, status: response.status, code: typeof data?.code === 'string' ? data.code.slice(0, 60) : null, message};
    }
    return {ok: true, status: response.status, data};
  };
}
