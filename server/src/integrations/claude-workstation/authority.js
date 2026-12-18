import {fail} from './errors.js';

function unverifiedStaffClaim(authorization) {
  try {
    const payload = JSON.parse(Buffer.from(authorization.slice(7).split('.')[1] || '', 'base64url').toString('utf8'));
    return payload?.staffAccess === true;
  } catch {return false;}
}

// Delegates the ORIGINAL native bearer to the ORIGINAL auth middleware.
// Owner = normal OWNER session of the selected company. Super Admin = 2FA
// platform session; customer data only through the native audited support
// access, company by company. Staff = native
// BackofficeStaff session (partner/manager/auditor/stocktaker); their actual
// rights are decided later, per call, by the native staff enforcement.
// Never manufactures a JWT and never accepts identity fields from MCP input.
export function createClaudeAuthority({authenticate, db, now = Date.now}) {
  if (typeof authenticate !== 'function' || !db?.userSession?.findUnique) throw Error('Invalid Claude authority');
  async function run(authorization, {staff}) {
    // Staff: the only path the staff enforcement accepts as a pure session check.
    const url = staff ? '/api/backoffice-staff/me' : '/api/claude-workstation/session';
    const req = {headers: {authorization}, method: 'GET', body: {}, query: {}, originalUrl: url, url, path: url};
    req.get = name => req.headers[String(name).toLowerCase()];
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = error => {if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve();};
      const timer = setTimeout(() => done(Object.assign(Error('MWS_AUTH_UNAVAILABLE'), {status: 503})), 15000);
      const res = {statusCode: 200, headers: {}, setHeader(k, v) {this.headers[k] = v;}, set(k, v) {this.headers[k] = v; return this;},
        status(code) {this.statusCode = code; return this;},
        json() {done(Object.assign(Error('MWS_SESSION_REJECTED'), {status: this.statusCode >= 500 ? 503 : 401})); return this;}};
      try {Promise.resolve(authenticate(req, res, done)).catch(done);} catch (error) {done(error);}
    });
    return req.user;
  }
  async function fresh(authorization) {
    if (typeof authorization !== 'string' || !/^Bearer \S{1,16000}$/.test(authorization)) fail('MWS_SESSION_REQUIRED', 401);
    let user;
    try {
      // The unverified claim only selects which native session path to check;
      // the native middleware verifies the signature and decides access.
      user = await run(authorization, {staff: unverifiedStaffClaim(authorization)});
    } catch (error) {
      const client = error?.status >= 400 && error?.status < 500;
      fail(client ? 'MWS_SESSION_REVOKED' : 'MWS_AUTH_UNAVAILABLE', client ? 401 : 503);
    }
    const staff = user?.staffAccess === true;
    const platformClaim = !staff && user?.isSuperAdmin === true && user.platformRole === 'SUPER_ADMIN';
    const owner = !staff && !platformClaim && user?.role === 'OWNER' && user.platformRole !== 'SUPER_ADMIN' && !user.isSuperAdmin;
    if (!user || user.tokenType !== 'BACKOFFICE_USER' || user.supportContext || !user.sessionId || user.mustChangePassword ||
        (!staff && !owner && !platformClaim) || (staff && user.role !== 'EMPLOYEE')) fail('MWS_ROLE_NOT_SUPPORTED', 403);
    const session = await db.userSession.findUnique({where: {id: user.sessionId}, include: {user: {select: {
      id: true, role: true, companyId: true, sessionVersion: true, mustChangePassword: true, fullName: true, totpEnabled: true}}}});
    const actor = session?.user;
    const sessionExpiresAt = Number(new Date(session?.expiresAt ?? 0));
    const expiresAt = Math.min(sessionExpiresAt, Number.isFinite(user.exp) ? user.exp * 1000 : sessionExpiresAt);
    if (!session || session.userId !== user.id || actor?.id !== user.id || session.revokedAt || !Number.isFinite(expiresAt) ||
        expiresAt <= now() || actor.sessionVersion !== user.sessionVersion || actor.mustChangePassword) fail('MWS_SESSION_REVOKED', 401);
    // Super Admin only with a 2FA-protected platform session; owners/staff keep their DB role.
    if (platformClaim ? actor.role !== 'SUPER_ADMIN' || actor.totpEnabled !== true : actor.role === 'SUPER_ADMIN') fail('MWS_ROLE_NOT_SUPPORTED', 403);
    const kind = staff ? 'STAFF' : platformClaim ? 'SUPER_ADMIN' : 'OWNER';
    return {user, expiresAt, kind, displayName: actor.fullName || 'Χρήστης MyWorkStation',
      identity: {userId: user.id, companyId: user.companyId, sessionId: user.sessionId, sessionVersion: user.sessionVersion,
        kind, authorization}};
  }
  return {
    fromAuthorization: fresh,
    async verify(identity) {
      const current = await fresh(identity?.authorization);
      if (['userId', 'companyId', 'sessionId', 'sessionVersion', 'kind'].some(k => current.identity[k] !== identity[k])) fail('MWS_CONTEXT_CHANGED', 401);
      return current;
    },
  };
}
