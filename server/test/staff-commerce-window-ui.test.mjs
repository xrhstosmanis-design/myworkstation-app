import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ownerAreaActions,ownerAreaAllows} from '../../shared/backoffice-owner-areas.mjs';
const read=path=>readFile(new URL('../../client/src/'+path,import.meta.url),'utf8');

test('the operator commerce window opens the owner sections only from granted rights',async()=>{
  const workspace=await read('components/BackofficeStaffWorkspace.jsx');
  assert.match(workspace,/const areaGranted=prefix=>ownerAreaActions\.some\(\(\{key\}\)=>key\.startsWith\(prefix\)&&companyCapabilities\.includes\(key\)\)/);
  for(const label of ['Προϊόντα, Τιμές, Προσφορές & Απογραφή','Χονδρική B2B','Λοιπές εμπορικές λειτουργίες'])assert.ok(workspace.includes(`label:'${label}'`),label);
  assert.match(workspace,/granted=\{companyCapabilities\} store=\{selected\} onLock=\{setCommerceLocked\}/);
  assert.match(workspace,/const locked=busy\|\|productBusy\|\|commerceLocked\|\|/,'an unresolved wholesale submission keeps the window');
});
test('the window never hosts the owner hub, whose installers would add ungranted owner buttons',async()=>{
  assert.doesNotMatch(await read('components/backoffice/StaffCommerceWindow.jsx'),/commerce-hub|commerce-module-strip/);
});
test('every section area exists and each shared request resolves to an area that admits it',async()=>{
  const source=await read('components/backoffice/CompanyOwnerArea.jsx'),known=new Set(ownerAreaActions.map(row=>row.key));
  for(const [,key] of source.matchAll(/'(owner-area\.[a-z-]+)'/g))assert.ok(known.has(key),key);
  assert.match(source,/allowed\.find\(item=>ownerAreaAllows\(item,method,plain\)\)\|\|allowed\[0\]/);
  assert.equal(ownerAreaAllows('owner-area.promotions','GET','/api/owner-products/catalog'),true);
  assert.equal(ownerAreaAllows('owner-area.promotions','POST','/api/owner-products/activate'),false);
});
test('owner history is an owner menu page and reads the owner-only endpoint',async()=>{
  const main=await read('main.jsx');assert.match(main,/page==="operator-history"&&<OperatorActivityPage api=\{scopedApi\}\/>/);
  assert.match(await read('components/backoffice/OperatorActivityPage.jsx'),/\/api\/backoffice-staff\/admin\/activity\?/);
});
