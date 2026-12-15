import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const schema=fs.readFileSync(new URL("../prisma/schema.prisma",import.meta.url),"utf8");
const bootstrap=fs.readFileSync(new URL("../src/platform-schema-only.js",import.meta.url),"utf8");
const platform=fs.readFileSync(new URL("../src/routes/platform-admin.js",import.meta.url),"utf8");
const cash=fs.readFileSync(new URL("../src/routes/cash-control.js",import.meta.url),"utf8");
const ui=fs.readFileSync(new URL("../../client/src/components/platform/PlatformAdminApp.jsx",import.meta.url),"utf8");
const recipientsUi=fs.readFileSync(new URL("../../client/src/components/platform/ReportRecipientFields.jsx",import.meta.url),"utf8");

test("store responsible email schema is additive",()=>{
  assert.match(schema,/responsibleEmail\s+String\?/);
  assert.match(bootstrap,/ALTER TABLE "Store" ADD COLUMN IF NOT EXISTS "responsibleEmail" TEXT/);
});

test("Super Admin can update only a store owned by the selected company",()=>{
  assert.match(platform,/\/companies\/:companyId\/stores\/:storeId/);
  assert.match(platform,/id:req\.params\.storeId,companyId:req\.params\.companyId/);
  assert.match(platform,/responsibleEmail:reportRecipientListSchema/);
  assert.match(ui,/ReportRecipientFields key=\{`\$\{storeCompany.id\}:\$\{storeEdit.id\}`\}/);
  assert.match(recipientsUi,/Παραλήπτες αναφορών/);
  assert.match(recipientsUi,/name="responsibleEmail"/);
  assert.match(ui,/Οι αναφορές στέλνονται μόνο όταν ο Super Admin πατήσει την αποστολή/);
});

test("manual report deduplicates owner and store-responsible recipients",()=>{
  assert.match(platform,/store\.responsibleEmail/);
  assert.match(platform,/new Set/);
  assert.match(fs.readFileSync(new URL("../src/services/report-recipients.js",import.meta.url),"utf8"),/new Set/);
});
