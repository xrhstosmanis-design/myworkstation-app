import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root=path.resolve(process.cwd(),"..");
const read=relative=>fs.readFileSync(path.join(root,relative),"utf8");

test("new product modal keeps the selected invoice line values",()=>{
  const source=read("client/src/purchase-order-ocr-resolution-bootstrap.js");
  assert.match(source,/Στοιχεία από τη γραμμή του τιμολογίου/);
  assert.match(source,/data-supplier-code value="\$\{esc\(line\.supplierCode\|\|""\)\}"/);
  assert.match(source,/data-cost[^>]+value="\$\{invoiceUnitCost\}"/);
  assert.match(source,/data-invoice-unit/);
  assert.match(source,/data-pack/);
  assert.match(source,/data-piece-cost readonly/);
  assert.match(source,/landedInvoiceUnit\/size/);
  assert.match(source,/data-discount1/);
  assert.match(source,/data-discount2/);
  assert.match(source,/data-discount3/);
  assert.match(source,/data-excise/);
  assert.match(source,/data-markup/);
  assert.match(source,/factor=\(1-clampDiscount\(discount1\)\/100\)\*\(1-clampDiscount\(discount2\)\/100\)\*\(1-clampDiscount\(discount3\)\/100\)/);
  assert.match(source,/grossPieceCost\(\)\*\(1\+num\(markup\)\/100\)/);
  assert.match(source,/Number\(line\.vatRate\?\?candidate\.vatRate\?\?24\)/);
  assert.match(source,/supplierCode:supplierCode\.value\.trim\(\)\|\|null/);
  assert.match(source,/unitCost:num\(cost\)/);
});

test("invoice order review formats money and discounts and permits description correction",()=>{
  const source=fs.readFileSync(new URL("../../client/src/components/commerce/installPurchaseOrdersSuite.js",import.meta.url),"utf8");
  assert.match(source,/const roundMoney=value=>Math\.round\(\(Number\(value\|\|0\)\+Number\.EPSILON\)\*100\)\/100/);
  assert.match(source,/const compactNumber=/);
  assert.match(source,/compactNumber\(l\.discount1\)/);
  assert.doesNotMatch(source,/l\.discount1\.toFixed\(8\)/);
  assert.match(source,/name="description" maxlength="250" value="\$\{esc\(l\.description\)\}"/);
  assert.match(source,/description:String\(f\.get\("description"\)\|\|""\)\.trim\(\)/);
});

test("invoice detail subtotal adds taxable values including excise",()=>{
  const source=read("server/src/routes/purchase-orders.js");
  assert.match(source,/const money2=value=>Math\.round/);
  assert.match(source,/a\.net=money2\(a\.net\+money2\(r\.netAmount\+r\.exciseTotal\)\)/);
});

test("invoice report and summary add the same rounded line values shown to the operator",()=>{
  const source=read("server/src/routes/purchase-orders.js");
  assert.match(source,/SUM\(ROUND\(l\."netAmount"\+l\."exciseTotal",2\)\)/);
  assert.match(source,/SUM\(l\."vatAmount"\)/);
  assert.match(source,/SUM\(l\."grossAmount"\)/);
  assert.doesNotMatch(source,/SUM\(ROUND\(l\."grossAmount",2\)\)/);
  assert.match(source,/a\.net=money2\(a\.net\+r\.totalNet\)/);
  assert.match(source,/a\.gross=money2\(a\.gross\+r\.totalGross\)/);
});

test("create-product persists invoice supplier code and purchase economics",()=>{
  const source=read("server/src/routes/purchase-order-ocr-resolution.js");
  assert.match(source,/supplierCode:z\.string\(\)\.trim\(\)\.max\(100\)/);
  assert.match(source,/unitCost:z\.coerce\.number\(\)\.min\(0\)\.max\(1000000\)/);
  assert.match(source,/invoiceUnit:z\.enum\(\["PIECE","PACKAGE"\]\)/);
  assert.match(source,/discount1:z\.coerce\.number\(\)\.min\(0\)\.max\(100\)/);
  assert.match(source,/exciseTotal:z\.coerce\.number\(\)\.min\(0\)/);
  assert.match(source,/markupPercent:z\.coerce\.number\(\)\.min\(-100\)\.max\(999999\)/);
  assert.match(source,/pieceCost=\(net\+excise\)\/\(quantity\*packSize\)/);
  assert.match(source,/"discount1"=\$\{body\.discount1\}/);
  assert.match(source,/"exciseTotal"=\$\{excise\}/);
  assert.match(source,/"markupPercent"=\$\{body\.markupPercent\}/);
  assert.match(source,/"supplierCode"=\$\{supplierCode\|\|null\}/);
  assert.match(source,/"unitCost"=\$\{unitCost\}/);
  assert.match(source,/learnSupplierMapping\(tx,\{companyId:req\.user\.companyId,supplierId:line\.supplierId,supplierCode,productId,barcode:savedBarcode,description:body\.name,userId:req\.user\.id,actor:req\.user,unitCost:pieceCost,unitsPerPackage:packSize,discount1:body\.discount1,discount2:body\.discount2,discount3:body\.discount3,excisePerInvoiceUnit:excise\/quantity,markupPercent:body\.markupPercent\}\)/);
  assert.match(source,/"lastDiscount1"=COALESCE\(EXCLUDED\."lastDiscount1","SupplierProductMapping"\."lastDiscount1"\)/);
  assert.match(source,/"lastExcisePerInvoiceUnit"=COALESCE\(EXCLUDED\."lastExcisePerInvoiceUnit","SupplierProductMapping"\."lastExcisePerInvoiceUnit"\)/);
  assert.match(source,/"lastMarkupPercent"=COALESCE\(EXCLUDED\."lastMarkupPercent","SupplierProductMapping"\."lastMarkupPercent"\)/);
});

test("package conversion is learned and reused for later supplier invoices",()=>{
  const resolution=read("server/src/routes/purchase-order-ocr-resolution.js");
  const intake=read("server/src/routes/commerce-pos-v244-core.js");
  const posting=read("server/src/routes/purchase-order-unresolved-guard.js");
  assert.match(resolution,/"unitsPerPackage"=COALESCE\(EXCLUDED\."unitsPerPackage"/);
  assert.match(intake,/SELECT "supplierItemCode","productId","unitsPerPackage","lastDiscount1","lastDiscount2","lastDiscount3","confirmedByUserId" FROM "SupplierProductMapping"/);
  assert.match(intake,/useLearnedPack\?\{unit:"PACKAGE",unitsPerPackage:learnedPack/);
  assert.match(intake,/invoiceIsPackage=.*PACKAGE\|PACK\|BOX\|CASE\|ΚΙΒ\|ΚΒ\|ΠΑΚ/);
  assert.match(posting,/if\(hasExplicit\)return \{size:selected/);
  assert.match(posting,/stockPackSize\(row\.description,row\.stockUnitsPerInvoiceUnit\)/);
});

test("purchase review displays converted warehouse quantity without changing invoice economics",()=>{
  const source=read("client/src/components/commerce/installPurchaseOrdersSuite.js");
  assert.match(source,/const stockQuantity=line=>Number\(line\?\.quantity\|\|0\)\*Math\.max\(1,Number\(line\?\.stockUnitsPerInvoiceUnit\|\|1\)\)/);
  assert.match(source,/Ποσ\. αποθήκης/);
  assert.match(source,/Ποσότητα τιμολογίου:/);
  assert.match(source,/stockQuantityLabel\(l\)/);
});

test("confirmed edits of matched invoice lines update supplier learning",()=>{
  const source=read("server/src/routes/purchase-orders.js");
  assert.match(source,/async function learnConfirmedLineCorrection/);
  assert.match(source,/ON CONFLICT \("companyId","supplierId","supplierItemCode"\) DO UPDATE SET/);
  assert.match(source,/"lastDiscount1"=COALESCE\(EXCLUDED\."lastDiscount1","SupplierProductMapping"\."lastDiscount1"\)/);
  assert.match(source,/"lastDiscount2"=COALESCE\(EXCLUDED\."lastDiscount2","SupplierProductMapping"\."lastDiscount2"\)/);
  assert.match(source,/"lastDiscount3"=COALESCE\(EXCLUDED\."lastDiscount3","SupplierProductMapping"\."lastDiscount3"\)/);
  assert.match(source,/learnConfirmedLineCorrection\(tx,\{companyId,supplierId:found\.supplierId,line:corrected,actor:req\.user\}\)/);
  assert.match(source,/learnCentralInvoiceCorrection\(tx,\{actor:req\.user,companyId,supplierId:found\.supplierId,line:corrected\}\)/);
  assert.match(source,/return \{ok:true,\.\.\.c,invoiceUnit,stockUnitsPerInvoiceUnit,stockQuantity:c\.quantity\*stockUnitsPerInvoiceUnit,mappingLearned:learned,centralLearning,\.\.\.\(productRenamed\?\{productRenamed\}:\{\}\)\}/);
});

test("matched invoice line editor persists and learns package to pieces conversion",()=>{
  const server=read("server/src/routes/purchase-orders.js");
  const client=read("client/src/components/commerce/installPurchaseOrdersSuite.js");
  assert.match(server,/invoiceUnit:z\.enum\(\["PIECE","PACKAGE"\]\)/);
  assert.match(server,/stockUnitsPerInvoiceUnit:z\.coerce\.number\(\)\.min\(1\)/);
  assert.match(server,/"invoiceUnit"=\$\{invoiceUnit\},"stockUnitsPerInvoiceUnit"=\$\{stockUnitsPerInvoiceUnit\}/);
  assert.match(server,/"unitsPerPackage"=COALESCE\(EXCLUDED\."unitsPerPackage"/);
  assert.match(server,/stockQuantity:c\.quantity\*stockUnitsPerInvoiceUnit/);
  assert.match(client,/name="invoiceUnit"/);
  assert.match(client,/ΚΒ \/ Συσκευασία/);
  assert.match(client,/name="stockUnitsPerInvoiceUnit"/);
  assert.match(client,/invoiceUnit:selectedUnit,stockUnitsPerInvoiceUnit:selectedPack/);
});

test("matched invoice line correction is audited atomically without changing stock",()=>{
  const route=read("server/src/routes/purchase-orders.js");
  const report=read("server/src/routes/kiosk-reports-audit.js");
  assert.match(route,/'INVOICE_LINE_CORRECTED'/);
  assert.match(route,/before:auditLineState\(current\),after:auditLineState\(corrected\)/);
  assert.match(route,/supplierMappingLearned:learned,centralLearning,stockChanged:false/);
  assert.match(route,/INSERT INTO "StoreOperatorAudit"/);
  assert.match(report,/INVOICE_LINE_CORRECTED="Διόρθωση γραμμής τιμολογίου"/);
});

test("manual invoice draft lifecycle is audited in the same database transactions",()=>{
  const route=read("server/src/routes/purchase-orders.js");
  const report=read("server/src/routes/kiosk-reports-audit.js");
  assert.match(route,/async function writePurchaseAudit/);
  for(const event of ["PURCHASE_ORDER_DRAFT_CREATED","PURCHASE_ORDER_DRAFT_UPDATED","PURCHASE_ORDER_LINE_ADDED","PURCHASE_ORDER_LINE_DELETED"]){
    assert.match(route,new RegExp(`eventType:\"${event}\"`));
    assert.match(report,new RegExp(`${event}=`));
  }
  assert.match(route,/JSON\.stringify\(\{\.\.\.details,stockChanged:false\}\)/);
  assert.match(report,/invoiceAuditDescription/);
  assert.match(report,/ΔΗΜΙΟΥΡΓΙΑ ΠΡΟΧΕΙΡΟΥ ΤΙΜΟΛΟΓΙΟΥ/);
  assert.match(report,/ΕΝΗΜΕΡΩΣΗ ΠΡΟΧΕΙΡΟΥ ΤΙΜΟΛΟΓΙΟΥ/);
  assert.match(report,/ΠΡΟΣΘΗΚΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ/);
  assert.match(report,/ΔΙΑΓΡΑΦΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ/);
  assert.match(report,/ΔΙΟΡΘΩΣΗ ΓΡΑΜΜΗΣ ΤΙΜΟΛΟΓΙΟΥ/);
  assert.match(report,/χωρίς κίνηση stock/);
});

test("central audit renders nested invoice financial details and before-after values",()=>{
  const client=read("client/src/components/commerce/invoiceAuditFinancials.js");
  const reports=read("client/src/components/commerce/installKioskReportsAuditV2.js");
  const platform=read("client/src/components/platform/SuperAdminEventsCenter.jsx");
  for(const event of ["PURCHASE_ORDER_DRAFT_CREATED","PURCHASE_ORDER_DRAFT_UPDATED","PURCHASE_ORDER_LINE_ADDED","PURCHASE_ORDER_LINE_DELETED","INVOICE_LINE_CORRECTED"]){
    assert.match(client,new RegExp(`"${event}"`));
  }
  assert.match(client,/export function invoiceAuditFinancialText/);
  assert.match(client,/Χωρίς αλλαγή πεδίων/);
  assert.match(client,/Πριν:.*lineSummary\(details\.before\).*Μετά:.*lineSummary\(details\.after\)/);
  assert.match(client,/Εκπτ\.1\/2\/3/);
  assert.match(client,/Καθαρή:/);
  assert.match(client,/ΦΠΑ:/);
  assert.match(client,/Stock: αμετάβλητο/);
  assert.match(reports,/invoiceAuditFinancialText\(r\)/);
  assert.match(platform,/Οικονομικά στοιχεία/);
  assert.match(platform,/invoiceAuditFinancialText\(item\)/);
});

test("platform invoice audit uses a full-size table with resizable read-only columns",()=>{
  const component=read("client/src/components/platform/SuperAdminEventsCenter.jsx");
  const css=read("client/src/components/platform/platform-admin.css");
  const controls=read("client/src/backoffice-column-filters.js");
  assert.match(component,/platform-events-dialog/);
  assert.match(component,/platform-events-table/);
  assert.match(component,/Σύρε τη δεξιά άκρη κάθε τίτλου/);
  assert.match(css,/\.platform-events-dialog\{width:calc\(100vw - 24px\)/);
  assert.doesNotMatch(css,/\.platform-events-table th\{[^}]*resize:horizontal/);
  assert.match(controls,/mws-col-resizer:after/);
  assert.match(css,/\.platform-events-table-wrap\{[^}]*overflow:auto/);
});
