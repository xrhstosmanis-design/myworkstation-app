import {storeReportCapabilities} from './backoffice-staff-reports.mjs';

// Store grants only. No account management, financial posting or company scope.
export const partnerCapabilities=Object.freeze([
  'products.read','products.print','inventory.read','inventory.history.read',
  'inventory.expected.read','inventory.valuation','inventory.export','stock.read',
  'cash.read','payments.read','sales.read','shifts.read','shifts.export','shifts.print',
  'invoices.read','analytics.read','monthly-inventory.read','monthly-invoice-audit.read',
  'sales-journal.read','supplier-price-comparison.read','low-value-products.read',
  'unsold-products.read','stock-transfers.read',
  ...storeReportCapabilities.filter(key=>key!=='store-reports-payroll-expenses.read'),
]);
export function validPartnerCapabilities(values) {
  return Array.isArray(values)&&values.every(value=>partnerCapabilities.includes(value));
}

export function validPartnerGrant(grant) {
  const empty=value=>value==null||Array.isArray(value)&&value.length===0;
  return validPartnerCapabilities(grant?.capabilities)&&empty(grant.posPermissionCeiling)&&empty(grant.backofficeReadDelegationCeiling);
}
