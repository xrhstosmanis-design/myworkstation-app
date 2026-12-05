import {storeReportCapabilities} from './backoffice-staff-reports.mjs';

// Default suggestions only, not an authorization ceiling. Existing accounts
// keep their persisted rights; owners explicitly choose additional store actions.
export const partnerCapabilities=Object.freeze([
  'products.read','products.print','inventory.read','inventory.history.read',
  'inventory.expected.read','inventory.valuation','inventory.export','stock.read',
  'cash.read','payments.read','sales.read','shifts.read','shifts.export','shifts.print',
  'invoices.read','analytics.read','monthly-inventory.read','monthly-invoice-audit.read',
  'sales-journal.read','supplier-price-comparison.read','low-value-products.read',
  'unsold-products.read','stock-transfers.read',
  ...storeReportCapabilities.filter(key=>key!=='store-reports-payroll-expenses.read'),
]);
export const staffFinancialProfile=profile=>['MANAGER','PARTNER'].includes(profile);
