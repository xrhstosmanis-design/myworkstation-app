import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

const catalog=await readFile(new URL("../src/services/module-catalog.js",import.meta.url),"utf8");
const tableRoute=await readFile(new URL("../src/routes/store-table-orders.js",import.meta.url),"utf8");
const posRoute=await readFile(new URL("../src/routes/store-pos.js",import.meta.url),"utf8");
const platformRoute=await readFile(new URL("../src/routes/platform-admin.js",import.meta.url),"utf8");
const platformUi=await readFile(new URL("../../client/src/components/platform/PlatformAdminApp.jsx",import.meta.url),"utf8");
const launcher=await readFile(new URL("../../client/src/components/commerce/CommerceLauncher.jsx",import.meta.url),"utf8");
const posUi=await readFile(new URL("../../client/src/components/store/StorePosPanel.jsx",import.meta.url),"utf8");
const backoffice=await readFile(new URL("../../client/src/components/commerce/TableServiceBackofficePanel.jsx",import.meta.url),"utf8");

test("TABLE_SERVICE is a separately licensed commercial module",()=>{
  assert.match(catalog,/key:"TABLE_SERVICE"[\s\S]*commercialReady:true/);
  assert.match(tableRoute,/moduleKey:"TABLE_SERVICE",active:true/);
  assert.match(tableRoute,/StoreTableServiceConfig/);
  assert.match(tableRoute,/config\?\.enabled/);
});

test("Super Admin can enable the module per store with audit",()=>{
  assert.match(platformRoute,/stores\/:storeId\/table-service/);
  assert.match(platformRoute,/TABLE_SERVICE_STORE_ENABLED/);
  assert.match(platformRoute,/TABLE_SERVICE_STORE_DISABLED/);
  assert.match(platformUi,/toggleTableService/);
  assert.match(platformUi,/TABLE_SERVICE ενεργό/);
});

test("inactive table service is hidden and checkout is blocked",()=>{
  assert.match(posRoute,/tableServiceEnabled/);
  assert.match(posRoute,/if\(!await hasTableService/);
  assert.match(posUi,/setTableServiceAvailable\(pos\.tableServiceEnabled===true\)/);
  assert.doesNotMatch(posUi,/\/table-service`/);
  assert.match(posUi,/tableServiceAvailable&&<button[^}]*table-service-top-button[\s\S]*Ασύρματη παραγγελιοληψία/);
  const topStart=posUi.indexOf('<div className="store-pos-top">');
  const actionBarStart=posUi.indexOf('<div className="standard-action-bar">');
  assert.ok(posUi.indexOf("Ασύρματη παραγγελιοληψία",topStart)<actionBarStart,"Ασύρματη παραγγελιοληψία must be in the top POS header");
  assert.doesNotMatch(posUi.slice(actionBarStart),/Ασύρματη παραγγελιοληψία/);
  assert.match(launcher,/activeModules\.includes\("TABLE_SERVICE"\)/);
  assert.match(launcher,/\/api\/license\/current/);
});

test("BackOffice includes complete searchable table history",()=>{
  assert.match(tableRoute,/table-service\/history/);
  assert.match(tableRoute,/tokenType==="STORE_OPERATOR"&&req\.user\?\.role!=="MANAGER"/);
  assert.match(tableRoute,/receiptNumber/);
  assert.match(tableRoute,/PosSaleActionAudit/);
  assert.match(backoffice,/Τραπέζια και σερβιτόροι/);
  assert.match(backoffice,/Παραγγελίες, παρασκευή, πληρωμές, φύρα χωρίς απόδειξη/);
  assert.match(backoffice,/Τραπέζι, σερβιτόρος, είδος, πώληση/);
  assert.match(backoffice,/toLocaleString\("el-GR"/);
});

test("Owner and Super Admin configure dining areas and tables from the shared BackOffice",()=>{
  assert.match(launcher,/<TableServiceBackofficePanel api=\{retailRequest\} stores=\{stores\} activeStoreId=\{supportStoreId\}/);
  assert.match(backoffice,/ΡΥΘΜΙΣΗ ΚΑΤΑΣΤΗΜΑΤΟΣ/);
  assert.match(backoffice,/ΔΗΜΙΟΥΡΓΙΑ ΣΑΛΑΣ/);
  assert.match(backoffice,/ΔΗΜΙΟΥΡΓΙΑ ΤΡΑΠΕΖΙΟΥ/);
  assert.match(backoffice,/ΑΠΟΘΗΚΕΥΣΗ ΑΛΛΑΓΩΝ/);
  assert.match(backoffice,/table-service\/areas/);
  assert.match(backoffice,/\/tables\/\$\{encodeURIComponent\(editingId\)\}/);
  assert.match(tableRoute,/DINING_AREA_CREATED/);
  assert.match(tableRoute,/DINING_TABLE_CREATED/);
  assert.match(tableRoute,/DINING_TABLE_UPDATED/);
  assert.match(tableRoute,/tokenType!=="STORE_OPERATOR"\|\|req\.user\?\.role==="MANAGER"/);
});
