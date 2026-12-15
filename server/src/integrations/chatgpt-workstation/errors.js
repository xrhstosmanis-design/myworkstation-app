export class WorkstationError extends Error {
  constructor(code, status = 400) { super(code); this.code = code; this.status = status; }
}
export const deny = (code = 'MWS_ACCESS_DENIED', status = 403) => { throw new WorkstationError(code, status); };
