export class ClaudeWorkstationError extends Error {
  constructor(code, status = 400) {super(code); this.code = code; this.status = status;}
}
export const fail = (code, status = 400) => {throw new ClaudeWorkstationError(code, status);};
