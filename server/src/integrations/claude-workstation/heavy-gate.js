import {fail} from './errors.js';

// 31/12/2026: πολλές βαριές αναφορές από συνομιλίες Claude την ίδια στιγμή γέμισαν τη μνήμη του server και έπεσαν όλα
// τα ταμεία για 3,5 λεπτά. Στις 30/12 το ίδιο φόρτωσε τη βάση. Οι βαριές αναγνώσεις τρέχουν πλέον μία μία για όλο τον
// server. Καταχωρήσεις και επιβεβαιώσεις δεν περιμένουν εδώ.
export const HEAVY_TOOLS = new Set(['mws_store_activity', 'mws_cash_shifts', 'mws_cash_reconciliation', 'mws_sales_report', 'mws_sales_analysis',
  'mws_purchase_invoices', 'mws_invoice_readiness', 'mws_invoicepass_compare', 'mws_invoicepass_orders', 'mws_invoicepass_overview', 'mws_mydata_coverage',
  'mws_inventory_report', 'mws_operator_anomalies', 'mws_profit_guard', 'mws_supplier_reconciliation', 'mws_supplier_reports', 'mws_cheaper_suppliers',
  'mws_weekly_order_proposal', 'mws_workforce', 'mws_expenses', 'mws_video_events', 'mws_recipe_costs']);

export function createHeavyGate({waitMs = 50_000, maxWaiting = 30} = {}) {
  const waiting = [];
  let busy = false;
  const next = () => {const first = waiting.shift(); if (first) first.start(); else busy = false;};
  const enter = () => {
    if (!busy) {busy = true; return Promise.resolve();}
    if (waiting.length >= maxWaiting) fail('MWS_BUSY', 503);
    return new Promise((resolve, reject) => {
      const entry = {start: () => {clearTimeout(timer); resolve();}};
      const timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        try {fail('MWS_BUSY', 503);} catch (error) {reject(error);}
      }, waitMs);
      timer.unref?.();
      waiting.push(entry);
    });
  };
  return async run => {await enter(); try {return await run();} finally {next();}};
}
const shared = createHeavyGate();
export const runGated = (name, run, gate = shared) => HEAVY_TOOLS.has(name) ? gate(run) : run();
