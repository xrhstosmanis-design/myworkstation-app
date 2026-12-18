import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {spawnSync} from "node:child_process";

const archivePath=new URL("../src/routes/inventory-archive.js",import.meta.url);
const importPath=new URL("../src/routes/inventory-archive-import.js",import.meta.url);
const panelPath=new URL("../../client/src/components/commerce/InventoryArchivePanel.jsx",import.meta.url);
const actionsPath=new URL("../../client/src/components/commerce/inventoryProductActionsV2.js",import.meta.url);
const cssPath=new URL("../../client/src/components/commerce/inventory-archive.css",import.meta.url);
const launcherPath=new URL("../../client/src/components/commerce/CommerceLauncher.jsx",import.meta.url);
const indexPath=new URL("../src/index.js",import.meta.url);
const archive=fs.readFileSync(archivePath,"utf8");
const importer=fs.readFileSync(importPath,"utf8");
const panel=fs.readFileSync(panelPath,"utf8");
const actions=fs.readFileSync(actionsPath,"utf8");
const css=fs.readFileSync(cssPath,"utf8");
const launcher=fs.readFileSync(launcherPath,"utf8");
const index=fs.readFileSync(indexPath,"utf8");

test("inventory archive server routes parse",()=>{
  for(const path of [archivePath,importPath]){
    const r=spawnSync(process.execPath,["--check",path.pathname],{encoding:"utf8"});
    assert.equal(r.status,0,r.stderr||r.stdout);
  }
});

test("archive is tenant/store scoped and server paginated",()=>{
  assert.match(archive,/companyId=req\.user\.companyId/);
  assert.match(archive,/storeId=String\(req\.query\.storeId/);
  assert.match(archive,/Math\.min\(200/);
  assert.match(archive,/LIMIT \$\{pageSize\} OFFSET \$\{offset\}/);
  assert.doesNotMatch(archive,/LIMIT 10000/);
});

test("archive uses real inventory purchase and sales sources",()=>{
  for(const source of ["StoreProduct","ProductBarcode","PurchaseDocumentLine","PurchaseDocument","Supplier","SaleLine","Sale","MasterProduct"])
    assert.ok(archive.includes(`\"${source}\"`),source);
  assert.match(archive,/lastPurchasePrice/);
  assert.match(archive,/averagePurchasePrice/);
  assert.match(archive,/sales15Qty/);
  assert.match(archive,/retailStockValue/);
  assert.match(archive,/costStockValue/);
});

test("purchase cost priority keeps real stored fallback",()=>{
  assert.match(archive,/latest\|\|average\|\|stored/);
  assert.match(archive,/p\."costPrice"/);
  assert.match(archive,/inventoryPurchaseUnitCostSql\(\)/);
  assert.match(fs.readFileSync(new URL('../src/lib/inventory-purchase-unit-cost.js',import.meta.url),'utf8'),/CASE WHEN l\."unit"='PACKAGE'/);
});

test("inventory UI follows photographed archive workflow and bottom actions",()=>{
  for(const text of ["Αρχείο ειδών (Αποθήκη)","Κριτήρια αναζήτησης","Αποτελέσματα αναζήτησης","Margin","MARKUP","Λιανική","Αποθήκη","Τελ. αγορά","Βασικός προμηθευτής","Πωλήσεις 15ημ.","Κλείσιμο","Νέο είδος","Ομαδική διόρθωση","Παραγγελία","Εισαγωγή από Excel","Εκτύπωση","e‑Delivery"])
    assert.ok(panel.includes(text),text);
  assert.match(panel,/openEdit\(row\)/);
  assert.match(panel,/stock-adjustment/);
  assert.match(panel,/ProductDeliveryFields/);
});

test("inventory edit pencil opens the complete product card",()=>{
  for(const text of ["Καρτέλα είδους","Βασικά στοιχεία","Barcodes","Κωδικοί προμηθευτών","Στατιστικά","Αγορές","Υποκατηγορία","Εταιρεία / Brand","Τελευταίος προμηθευτής","Τιμή προσωπικού","Τιμή delivery","Ελάχιστη παραγγελία","Ειδοποίηση αρνητικού stock","Επιτρέπεται έκπτωση","Αλλαγή τιμής στο POS","Ελεύθερη τιμή στο POS"])
    assert.ok(panel.includes(text),text);
  assert.match(panel,/\/api\/owner-products\/\$\{row\.productId\}\/details/);
  assert.match(panel,/details\.latestSupplier\|\|\(details\.purchases\|\|\[\]\)\.find\(x=>x\.supplierId\)/);
  assert.match(panel,/details\.supplierCodes\?\.\[0\]\?\.supplierName\|\|purchaseSupplier\?\.supplierName\|\|product\.supplierName/);
  assert.match(panel,/inferredSupplier=\(details\.suppliers\|\|\[\]\)\.find/);
  assert.match(panel,/purchaseSupplier\?\.supplierId\?\[\{supplierId:purchaseSupplier\.supplierId,supplierCode:""\}\]/);
});

test("complete product card uses dependent taxonomy and live retail calculations",()=>{
  assert.match(archive,/taxonomy:\{categories:taxonomyCategories,subcategories:taxonomySubcategories\}/);
  assert.match(archive,/ProductSubcategory/);
  assert.match(panel,/taxonomySubcategories\.filter\(row=>row\.categoryId===edit\.draft\.categoryId\)/);
  assert.match(panel,/retailFromMargin/);
  assert.match(panel,/retailFromMarkup/);
  assert.match(panel,/editPriceChange\("margin"/);
  assert.match(panel,/editPriceChange\("markup"/);
});

test("all product switches and supplier codes are editable and saved",()=>{
  for(const field of ["active","trackStock","negativeStockWarning","allowDiscount","allowPosPriceChange","freeSalePrice","isSet","isRecipe"])
    assert.match(panel,new RegExp(`\\[\\"${field}\\"`));
  assert.match(panel,/supplierCodes:edit\.draft\.supplierCodes/);
  assert.match(panel,/supplierCodes:edit\.draft\.supplierCodes\.filter\(x=>x\.supplierId\)/);
  assert.match(panel,/Νέος κωδικός προμηθευτή/);
  assert.match(panel,/error&&<div className="ia-alert error ia-modal-error" role="alert">/);
  assert.match(panel,/loading\?"Αποθήκευση…":"Καταχώρηση"/);
});

test("Excel import is preview first and stock overwrite is explicit",()=>{
  assert.match(importer,/router\.post\("\/import-preview"/);
  assert.match(importer,/router\.post\("\/import"/);
  assert.match(importer,/applyStock:z\.boolean\(\)\.default\(false\)/);
  assert.match(panel,/Προεπισκόπηση χωρίς καταχώρηση/);
  assert.match(panel,/Τελική εισαγωγή/);
  assert.match(panel,/preview\.summary\.invalid/);
});

test("catalog bulk clear is store-scoped, preview-first and concurrency-safe",()=>{
  assert.match(archive,/router\.post\("\/catalog-clear"/);
  assert.match(archive,/confirm:z\.boolean\(\)\.default\(false\)/);
  assert.match(archive,/expectedCount:z\.coerce\.number\(\)\.int\(\)\.min\(0\)\.optional\(\)/);
  assert.match(archive,/if\(!body\.confirm\)return res\.json\(\{ok:true,preview:true/);
  assert.match(archive,/body\.expectedCount!==undefined&&body\.expectedCount!==count/);
  assert.match(archive,/DELETE FROM "StoreProduct" WHERE "storeId"=\$\{store\.id\}/);
  assert.match(archive,/NOT EXISTS \(SELECT 1 FROM "StoreProduct" sp WHERE sp\."productId"=p\."id"\)/);
  assert.match(archive,/DELETE FROM "ProductBarcode" WHERE "productId"=ANY\(\$\{orphanIds\}::text\[\]\)/);
  assert.match(archive,/UPDATE "Product" SET "active"=false/);
  assert.match(archive,/\$transaction\(async tx=>/);
  assert.match(panel,/Καθαρισμός καταλόγου/);
  assert.match(panel,/Προσοχή:<\/b> Θα αφαιρεθούν/);
  assert.match(panel,/Επιβεβαιώνω τον καθαρισμό/);
  assert.match(panel,/expectedCount:catalogClear\.count/);
});

test("archive displays imported supplier and brand before the first purchase",()=>{
  assert.match(archive,/COALESCE\(lp\."supplierName",linkedSupplier\."name"\) AS "supplierName"/);
  assert.match(archive,/"SupplierProductLink" spl/);
  assert.match(archive,/COALESCE\(pc\."name",mp\."brandName"\) AS "brandName"/);
});

test("new archive reuses existing navigation without an observer",()=>{
  assert.match(launcher,/mode===?"inventory"|mode==="inventory"/);
  assert.match(launcher,/Αποθήκη/);
  assert.match(launcher,/onOrders={openWarehouseOrders}/);
  assert.doesNotMatch(panel,/MutationObserver/);
});

test("stock, destruction and price saves refresh the open archive without leaving BackOffice",()=>{
  assert.match(panel,/onRefresh:async message=>{await load/);
  assert.match(actions,/onRefresh\('Η διόρθωση αποθέματος καταχωρίστηκε\.'/);
  assert.match(actions,/onRefresh\('Η καταστροφή ποσότητας καταχωρίστηκε\.'/);
  assert.doesNotMatch(actions,/location\.reload\(\)/);
});

test("archive uses canonical MyWorkStation structural colors",()=>{
  assert.match(css,/#123b5d/);
  assert.match(css,/#0f766e/);
  assert.doesNotMatch(css,/#ffc76d|#ef9b20|#efb04f/i);
});

test("server mounts import before archive read route",()=>{
  const a=index.indexOf('app.use("/api/inventory-archive",auth,requireCompanyModule("INVENTORY"),inventoryArchiveImportRoutes)');
  const b=index.indexOf('app.use("/api/inventory-archive",auth,requireCompanyModule("INVENTORY"),inventoryArchiveRoutes)');
  assert.ok(a>0&&b>a);
});
