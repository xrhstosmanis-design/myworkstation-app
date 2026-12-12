import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const route=await readFile(new URL("../src/routes/store-operators.js",import.meta.url),"utf8");
const auth=await readFile(new URL("../src/middleware/auth.js",import.meta.url),"utf8");
const ui=await readFile(new URL("../../client/src/components/store/StoreOperatorApp.jsx",import.meta.url),"utf8");

test("every Store Mode login creates a server-side expiring session",()=>{
  assert.match(route,/CREATE TABLE IF NOT EXISTS "StoreOperatorSession"/);
  assert.match(route,/operatorSessionId:sessionId/);
  assert.match(route,/createOperatorSession\(req,operator\)/);
  assert.match(auth,/JOIN "StoreOperatorSession"/);
  assert.match(auth,/operatorSessionExpired/);
});

test("Store Mode logout revokes the exact server session before clearing only operator auth",()=>{
  assert.match(route,/router\.post\("\/logout",auth/);
  assert.match(route,/"revokedAt"=COALESCE\("revokedAt",NOW\(\)\)/);
  assert.match(route,/eventType:"OPERATOR_LOGOUT"/);
  assert.match(ui,/await api\("\/api\/operators\/logout",\{method:"POST",body:JSON\.stringify\(\{storeId:session\.store\.id\}\)\}\)/);
  assert.match(ui,/Η αποσύνδεση δεν επιβεβαιώθηκε/);
  assert.match(ui,/sessionStorage\.removeItem\("storeOperatorSession"\)/);
  assert.doesNotMatch(ui,/localStorage\.removeItem\("token"\)/);
});

test("legacy Store Mode tokens are rejected after the session upgrade",()=>{
  assert.match(auth,/if\(!payload\.operatorSessionId\)/);
  assert.match(auth,/STORE_OPERATOR_SESSION_REQUIRED/);
});

test("a transient auth validation failure does not erase a valid POS operator session",()=>{
  assert.match(auth,/TokenExpiredError[\s\S]*AUTH_TOKEN_EXPIRED/);
  assert.match(auth,/JsonWebTokenError[\s\S]*AUTH_TOKEN_INVALID/);
  assert.match(auth,/status\(503\)[\s\S]*AUTH_VALIDATION_UNAVAILABLE/);
  assert.match(ui,/const terminalAuthCodes=new Set\(\[/);
  assert.match(ui,/response\.status===401&&terminalAuthCodes\.has/);
  assert.doesNotMatch(ui,/if\(response\.status===401\)\{sessionStorage\.removeItem/);
});

test("Store Mode skips the exclusive session ALTER when terminalPos already exists",()=>{
  assert.match(route,/IF NOT EXISTS \(\s*SELECT 1 FROM pg_catalog\.pg_attribute[\s\S]*?attname = 'terminalPos' AND NOT attisdropped[\s\S]*?THEN\s*ALTER TABLE "StoreOperatorSession" ADD COLUMN IF NOT EXISTS "terminalPos" TEXT;\s*END IF/);
  assert.doesNotMatch(route,/`ALTER TABLE "StoreOperatorSession" ADD COLUMN/);
});
