import {validStaffCompanyCapabilities} from './backoffice-staff-company.mjs';

export const delegatableCompanyReadKeys=Object.freeze([
  'stores.read','categories.read','category-products.read','vat-departments.read','product-companies.read',
  'expense-categories.read','customer-categories.read','professions.read','shipping-methods.read',
  'product-center.read','product-barcodes.read','product-set.read','product-stock-package.read',
  'product-card.read','product-details.read','product-delivery.read','product-price-history.read',
  'product-audience-discounts.read','price-catalog.read','customer-wholesale-prices.read','product-purchases.read',
  'connector-store-options.read','observer-status.read','observer-events.read',
  'logistics-readiness.read','dispatch-notes.read','provider-outbox.read',
  'wholesale-customers.read','wholesale-price-lists.read','wholesale-site.read','wholesale-portal-accounts.read',
  'wholesale-publications.read','wholesale-sellers.read','wholesale-seller-assignments.read','wholesale-store-options.read',
  'supplier-control-report.read','supplier-balances.read','supplier-card.read','supplier-ledger.read',
  'supplier-sales.read','supplier-catalog.read','customer-control-report.read','customer-card.read',
  'customer-ledger.read','customer-receipts.read',
  'dashboard.read','master-catalog.read','financial-store-options.read','financial-supplier-options.read',
  'owner-shifts.read','owner-payments-report.read','business-picture.read','audit-events.read',
  'company-products.read','modifiers.read','preparation-catalog.read','modifier-inventory-prices.read',
  'preparation-product.read','modifier-consumption.read','parameters-backoffice.read',
  'parameters-shifts.read','parameters-customers.read','parameters-purchases.read',
  'reports-price-changes.read','reports-departments.read','reports-delivery.read',
  'reports-stocktakes.read','reports-stock-analysis.read','reports-sales-analysis.read',
  'reports-documents.read','reports-deactivations.read','reports-destructions.read','reports-movements.read',
  'reports-stock-snapshot.read','reports-item-snapshot.read',
  'suppliers.read','customers.read','reports-logins.read','reports-sale-deletions.read',
  'reports-pos-sale-actions.read','reports-payroll-expenses.read','reports-supplier-invoices.read',
  'reports-supplier-payments.read','reports-supplier-purchases.read','reports-customer-turnover.read'
]);

export function validCompanyReadDelegationCeiling(keys){
  return Array.isArray(keys)&&new Set(keys).size===keys.length&&keys.every(key=>delegatableCompanyReadKeys.includes(key));
}

export function companyReadDelegationOptions(actorCapabilities,ownerCeiling){
  if(!validStaffCompanyCapabilities(actorCapabilities)||!validCompanyReadDelegationCeiling(ownerCeiling))return [];
  return delegatableCompanyReadKeys.filter(key=>actorCapabilities.includes(key)&&ownerCeiling.includes(key));
}

export function companyCapabilitiesAfterDelegation(targetCapabilities,key,enabled){
  if(!validStaffCompanyCapabilities(targetCapabilities)||!delegatableCompanyReadKeys.includes(key)||typeof enabled!=='boolean')return null;
  const next=enabled?[...new Set([...targetCapabilities,key])]:targetCapabilities.filter(value=>value!==key);
  return validStaffCompanyCapabilities(next)?next:null;
}
