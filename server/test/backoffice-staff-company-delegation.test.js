import assert from 'node:assert/strict';
import test from 'node:test';
import {companyCapabilitiesAfterDelegation,companyReadDelegationOptions,validCompanyReadDelegationCeiling} from '../../shared/backoffice-staff-company-delegation.mjs';

test('authority requires both the active company grant and the Owner ceiling',()=>{
  const actor=['stores.read','categories.read','category-products.read'];
  assert.deepEqual(companyReadDelegationOptions(actor,['categories.read','vat-departments.read']),['categories.read']);
  assert.deepEqual(companyReadDelegationOptions(actor,['categories.read','product-card.rename']),[]);
  assert.deepEqual(companyReadDelegationOptions(actor,[]),[]);
  assert.equal(validCompanyReadDelegationCeiling(['stores.read','stores.read']),false);
});

test('delegation cannot add a writer or bypass a dependency',()=>{
  assert.equal(companyCapabilitiesAfterDelegation([],'product-card.rename',true),null);
  assert.equal(companyCapabilitiesAfterDelegation([],'category-products.read',true),null);
  assert.equal(companyCapabilitiesAfterDelegation(['categories.read','category-products.read'],'categories.read',false),null);
  assert.deepEqual(companyCapabilitiesAfterDelegation(['categories.read','license-status.read'],'category-products.read',true),
    ['categories.read','license-status.read','category-products.read']);
});


test('each additional directory requires both explicit selections',()=>{
  const keys=['expense-categories.read','customer-categories.read','professions.read','shipping-methods.read'];
  assert.equal(validCompanyReadDelegationCeiling(keys),true);
  assert.deepEqual(companyReadDelegationOptions(keys,keys),keys);
  for(const key of keys){
    assert.deepEqual(companyReadDelegationOptions(keys,[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions(keys.filter(item=>item!==key),[key]),[]);
    assert.deepEqual(companyCapabilitiesAfterDelegation([],key,true),[key]);
  }
});

test('product read delegation preserves catalogue dependencies and excludes product writers',()=>{
  const keys=['product-center.read','product-barcodes.read','product-set.read','product-stock-package.read'];
  assert.deepEqual(companyReadDelegationOptions(keys,keys),keys);
  assert.deepEqual(companyReadDelegationOptions(keys,['product-barcodes.read']),['product-barcodes.read']);
  assert.equal(companyCapabilitiesAfterDelegation([],'product-barcodes.read',true),null);
  assert.deepEqual(companyCapabilitiesAfterDelegation(['product-center.read'],'product-barcodes.read',true),keys.slice(0,2));
  assert.equal(companyCapabilitiesAfterDelegation(keys,'product-center.read',false),null);
  assert.equal(validCompanyReadDelegationCeiling(['product-card.rename']),false);
});

test('company product details require the catalog and do not grant product mutations',()=>{
  const parent='product-center.read';
  const keys=['product-card.read','product-details.read','product-delivery.read','product-price-history.read'];
  assert.deepEqual(companyReadDelegationOptions([parent,...keys],keys),keys);
  assert.deepEqual(companyReadDelegationOptions(keys,keys),[]);
  for(const key of keys){
    assert.equal(companyCapabilitiesAfterDelegation([],key,true),null);
    assert.deepEqual(companyCapabilitiesAfterDelegation([parent],key,true),[parent,key]);
    assert.equal(companyCapabilitiesAfterDelegation([parent,key],parent,false),null);
  }
  assert.equal(validCompanyReadDelegationCeiling(['product-card.edit-description']),false);
});

test('company price and purchase reads keep separate grants and store dependencies',()=>{
  const parents=['stores.read','product-center.read'];
  const keys=['product-audience-discounts.read','price-catalog.read','customer-wholesale-prices.read','product-purchases.read'];
  const actor=[...parents,...keys];
  assert.deepEqual(companyReadDelegationOptions(actor,keys),keys);
  assert.deepEqual(companyReadDelegationOptions(actor,[]),[]);
  assert.deepEqual(companyReadDelegationOptions(parents,keys),[]);
  assert.equal(companyCapabilitiesAfterDelegation([],'product-audience-discounts.read',true),null);
  assert.equal(companyCapabilitiesAfterDelegation(['stores.read'],'product-purchases.read',true),null);
  assert.equal(companyCapabilitiesAfterDelegation(['product-center.read'],'product-purchases.read',true),null);
  assert.deepEqual(companyCapabilitiesAfterDelegation(parents,'product-purchases.read',true),[...parents,'product-purchases.read']);
  for(const key of keys.slice(1,3)){
    assert.deepEqual(companyCapabilitiesAfterDelegation([],key,true),[key]);
  }
});

test('Observer and logistics delegation preserves scope prerequisites',()=>{
  const stores='stores.read';
  const observerStores='connector-store-options.read';
  const observerReads=['observer-status.read','observer-events.read'];
  const keys=[observerStores,...observerReads,'logistics-readiness.read','dispatch-notes.read','provider-outbox.read'];
  assert.deepEqual(companyReadDelegationOptions([stores,...keys],keys),keys);
  assert.deepEqual(companyReadDelegationOptions([stores,...keys],['dispatch-notes.read']),['dispatch-notes.read']);
  assert.deepEqual(companyReadDelegationOptions([stores,observerStores],keys),[observerStores]);
  for(const key of observerReads){
    assert.equal(companyCapabilitiesAfterDelegation([],key,true),null);
    assert.deepEqual(companyCapabilitiesAfterDelegation([observerStores],key,true),[observerStores,key]);
    assert.equal(companyCapabilitiesAfterDelegation([observerStores,key],observerStores,false),null);
  }
  assert.equal(companyCapabilitiesAfterDelegation([],'dispatch-notes.read',true),null);
  assert.deepEqual(companyCapabilitiesAfterDelegation([stores],'dispatch-notes.read',true),[stores,'dispatch-notes.read']);
});

test('wholesale delegation requires explicit permission and preserves dependencies',()=>{
  const keys=['wholesale-customers.read','wholesale-price-lists.read','wholesale-site.read','wholesale-portal-accounts.read',
    'wholesale-publications.read','wholesale-sellers.read','wholesale-seller-assignments.read','wholesale-store-options.read'];
  assert.deepEqual(companyReadDelegationOptions(keys,keys),keys);
  for(const key of keys){
    assert.deepEqual(companyReadDelegationOptions(keys,[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions([], [key]),[]);
  }
  for(const [key,parent] of [['wholesale-publications.read','wholesale-site.read'],['wholesale-seller-assignments.read','wholesale-sellers.read']]){
    const store='wholesale-store-options.read';
    assert.equal(companyCapabilitiesAfterDelegation([parent],key,true),null);
    assert.equal(companyCapabilitiesAfterDelegation([store],key,true),null);
    assert.deepEqual(companyCapabilitiesAfterDelegation([parent,store],key,true),[parent,store,key]);
  }
  assert.equal(validCompanyReadDelegationCeiling(['wholesale-price-lists.edit-tier-price']),false);
});

test('supplier and customer delegation keeps the two company reports independent',()=>{
  const suppliers=['supplier-control-report.read','supplier-balances.read','supplier-card.read','supplier-ledger.read','supplier-sales.read','supplier-catalog.read'];
  const customers=['customer-control-report.read','customer-card.read','customer-ledger.read','customer-receipts.read'];
  const keys=[...suppliers,...customers];
  assert.deepEqual(companyReadDelegationOptions(keys,keys),keys);
  assert.deepEqual(companyReadDelegationOptions(suppliers,customers),[]);
  assert.deepEqual(companyReadDelegationOptions(keys,['customer-ledger.read']),['customer-ledger.read']);
  for(const [same,...children] of [suppliers,customers]){
    const other=same===suppliers[0]?customers[0]:suppliers[0];
    for(const key of children){
      assert.equal(companyCapabilitiesAfterDelegation([other],key,true),null);
      assert.deepEqual(companyCapabilitiesAfterDelegation([same],key,true),[same,key]);
      assert.equal(companyCapabilitiesAfterDelegation([same,key],same,false),null);
    }
  }
  assert.equal(validCompanyReadDelegationCeiling(['supplier-balance.adjust']),false);
});

test('financial report delegation requires the existing report filters',()=>{
  const store='financial-store-options.read';
  const supplier='financial-supplier-options.read';
  const reports=['owner-shifts.read','owner-payments-report.read','business-picture.read'];
  const keys=['dashboard.read','master-catalog.read',store,supplier,...reports,'audit-events.read'];
  assert.deepEqual(companyReadDelegationOptions(keys,keys),keys);
  assert.deepEqual(companyReadDelegationOptions(keys,['audit-events.read']),['audit-events.read']);
  assert.deepEqual(companyReadDelegationOptions([store,supplier],reports),[]);
  for(const key of reports)assert.equal(companyCapabilitiesAfterDelegation([supplier],key,true),null);
  assert.equal(companyCapabilitiesAfterDelegation([store],reports[1],true),null);
  assert.deepEqual(companyCapabilitiesAfterDelegation([store,supplier],reports[1],true),[store,supplier,reports[1]]);
});

test('configuration delegation preserves product, modifier, and store prerequisites',()=>{
  const cases=[
    ['modifier-inventory-prices.read',['modifiers.read','stores.read']],
    ['preparation-product.read',['company-products.read']],
    ['modifier-consumption.read',['modifiers.read','preparation-catalog.read']]
  ];
  for(const [key,parents] of cases){
    assert.deepEqual(companyReadDelegationOptions([...parents,key],[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions(parents,[key]),[]);
    assert.deepEqual(companyCapabilitiesAfterDelegation(parents,key,true),[...parents,key]);
    for(const parent of parents){
      assert.equal(companyCapabilitiesAfterDelegation(parents.filter(value=>value!==parent),key,true),null);
    }
  }
  for(const key of ['parameters-backoffice.read','parameters-shifts.read','parameters-customers.read','parameters-purchases.read']){
    assert.deepEqual(companyReadDelegationOptions([key],[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions([key],[]),[]);
  }
});

test('operational reports require separate permission and preserve store selection',()=>{
  const independent=['reports-price-changes.read','reports-departments.read','reports-delivery.read'];
  const scoped=['reports-stocktakes.read','reports-stock-analysis.read','reports-sales-analysis.read'];
  const stores='stores.read';
  const all=[stores,...independent,...scoped];
  for(const key of [...independent,...scoped]){
    assert.deepEqual(companyReadDelegationOptions(all,[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions([stores],[key]),[]);
  }
  for(const key of scoped){
    assert.equal(companyCapabilitiesAfterDelegation([],key,true),null);
    assert.deepEqual(companyCapabilitiesAfterDelegation([stores],key,true),[stores,key]);
    assert.equal(companyCapabilitiesAfterDelegation([stores,key],stores,false),null);
  }
});

test('inventory reports require explicit grants and retain snapshot store prerequisites',()=>{
  const stores='stores.read';
  const snapshots=['reports-stock-snapshot.read','reports-item-snapshot.read'];
  const keys=['reports-documents.read','reports-deactivations.read','reports-destructions.read','reports-movements.read',...snapshots];
  assert.deepEqual(companyReadDelegationOptions([stores,...keys],keys),keys);
  for(const key of keys){
    assert.deepEqual(companyReadDelegationOptions([stores,...keys],[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions([stores],[key]),[]);
  }
  for(const key of snapshots){
    assert.equal(companyCapabilitiesAfterDelegation([],key,true),null);
    assert.deepEqual(companyCapabilitiesAfterDelegation([stores],key,true),[stores,key]);
    assert.equal(companyCapabilitiesAfterDelegation([stores,key],stores,false),null);
  }
});

test('remaining company reports preserve explicit grants and report prerequisites',()=>{
  const cases=[
    ['reports-logins.read',[]],
    ['reports-sale-deletions.read',[]],
    ['reports-pos-sale-actions.read',[]],
    ['reports-payroll-expenses.read',['stores.read','reports-sales-analysis.read']],
    ['reports-supplier-invoices.read',['suppliers.read']],
    ['reports-supplier-payments.read',['suppliers.read']],
    ['reports-supplier-purchases.read',['suppliers.read']],
    ['reports-customer-turnover.read',['customers.read']]
  ];
  for(const [key,parents] of cases){
    assert.deepEqual(companyReadDelegationOptions([...parents,key],[key]),[key]);
    assert.deepEqual(companyReadDelegationOptions(parents,[key]),[]);
    assert.deepEqual(companyReadDelegationOptions([...parents,key],[]),[]);
    assert.deepEqual(companyCapabilitiesAfterDelegation(parents,key,true),[...parents,key]);
    for(const parent of parents){
      assert.equal(companyCapabilitiesAfterDelegation(parents.filter(value=>value!==parent),key,true),null);
    }
  }
});
