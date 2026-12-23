import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerAreaActions,ownerAreaHeader} from '../../shared/backoffice-owner-areas.mjs';
const read=path=>readFile(new URL('../../client/src/'+path,import.meta.url),'utf8');

test('every owner area mounts an owner screen bound to its company and area headers',async()=>{
  const source=await read('components/backoffice/CompanyOwnerArea.jsx');
  for(const {key} of ownerAreaActions)assert.ok(source.includes(`'${key}'`),key);
  assert.match(source,/const owner=\(companyId,storeId\)=>storeId\?\{'x-backoffice-store-id':storeId\}:\{'x-backoffice-company-id':companyId\};/);
  assert.match(source,/\.\.\.owner\(companyId,storeId\),\[ownerAreaHeader\]:capability/);
  assert.equal(ownerAreaHeader,'x-backoffice-owner-area');
});
test('invoice archive, draft deletion and photo deletion buttons follow their own rights',async()=>{
  const workspace=await read('components/BackofficeStaffWorkspace.jsx'),purchases=await read('components/commerce/StaffInvoicePurchases.jsx'),suite=await read('components/commerce/installPurchaseOrdersSuite.js'),remove=await read('purchase-order-delete-bootstrap.js');
  assert.ok(workspace.includes("canDeletePhoto={capabilities.includes('invoices.delete-draft')}"));assert.ok(purchases.includes("canArchivePurchaseInvoiceDraft:capabilities.includes('invoices.archive')"));
  assert.ok(suite.includes('root.dataset.staffDeleteDraft=staffCapabilities.includes("invoices.delete-draft")'));
  assert.match(remove,/staffDeleteDraft/);assert.match(remove,/x-backoffice-store-id/);
});
