import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = f => readFileSync(new URL(`../../client/src/${f}`, import.meta.url), 'utf8');

// Εύρημα 26/12/2026: οι οδηγίες σύνδεσης ήταν σε οθόνη που δεν ανοίγει από κανένα μενού.
test('the Claude connection section is on the reachable staff page, for the owner only', () => {
  const main = read('main.jsx'), at = main.indexOf('<ClaudeConnectInfo'), line = main.slice(main.lastIndexOf('\n', at), at);
  assert.ok(at > 0); assert.match(line, /page==="workforce"&&\(user\.role==="OWNER"\|\|user\.role==="SUPER_ADMIN"\|\|supportContext\)/);
  assert.ok(main.indexOf('if(user.staffAccess)return') < at);
  assert.doesNotMatch(read('components/BackofficeStaffAdmin.jsx'), /ClaudeConnectInfo/);
});
test('it loads the whole staff list itself, only when opened', () => {
  const info = read('components/backoffice/ClaudeConnectInfo.jsx');
  assert.match(info, /api\("\/api\/backoffice-staff\/admin"\)/);
  assert.match(info, /if\(open&&!data\)reload\(\)/);
});
