// 27/12/2026: srv2.parochos.gr (e.g. ZAGKAS FOOD GROUP). Invoices issued with «Απώλεια Διασύνδεσης
// Οντότητας - Παρόχου» (transmissionFailure=1) reach myDATA with one aggregate row per VAT category;
// the viewer is a Blazor page without a PDF. The provider serves the same invoice as a detailed myDATA
// XML (InvoicesDoc, one <invoiceDetails> per printed row with itemDescr). It is accepted only when it is
// exactly the stored myDATA invoice: same MARK, ΑΦΜ εκδότη/λήπτη, σειρά/αριθμός, ημερομηνία, τύπος and
// totals, with rows summing to those totals per VAT category of the stored XML.
import {invoiceDetailLines, invoiceNodes, invoiceSummary} from '../mydata-xml.js';

const cents = value => Math.round(Number(value) * 100);
const LINK = /<(?:\w+:)?downloadingInvoiceUrl\b[^>]*>\s*https:\/\/srv2\.parochos\.gr\/fd\/([a-f0-9]{32}):[0-9]\s*<\/(?:\w+:)?downloadingInvoiceUrl>/i;

export function parochosDetailUrl(xml) {
  const key = LINK.exec(String(xml || ''))?.[1]?.toLowerCase();
  if (!key) return null;
  const guid = [key.slice(0, 8), key.slice(8, 12), key.slice(12, 16), key.slice(16, 20), key.slice(20)].join('-');
  return `https://srv2.parochos.gr/filedocument/GetInvoiceDocDetailed/${guid}`;
}

const byCategory = lines => {
  const groups = new Map();
  for (const line of lines) {
    const group = groups.get(line.vatCategory) || {net: 0, vat: 0};
    group.net += cents(line.netValue); group.vat += cents(line.vatAmount);
    groups.set(line.vatCategory, group);
  }
  return groups;
};

export function parseParochosDetailXml(text, row) {
  const xml = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!xml || xml.length > 1000000 || !/^(?:<\?xml[^?]*\?>\s*)?<(?:\w+:)?InvoicesDoc[\s>]/.test(xml)) return null;
  const nodes = invoiceNodes(xml);
  if (nodes.length !== 1) return null;
  const summary = invoiceSummary(nodes[0], {requireExplicitTotals: true});
  const issueDate = row.issueDate ? new Date(row.issueDate).toISOString().slice(0, 10) : null;
  if (!summary || summary.mark !== String(row.mark) || summary.issuerVat !== String(row.issuerVat)
    || summary.counterpartVat !== String(row.counterpartVat) || summary.series !== String(row.series ?? '')
    || summary.documentNumber !== String(row.documentNumber) || String(summary.invoiceType) !== String(row.invoiceType)
    || summary.issueDate !== issueDate || cents(summary.totalNet) !== cents(row.totalNet)
    || cents(summary.totalVat) !== cents(row.totalVat) || cents(summary.totalGross) !== cents(row.totalGross)) return null;
  const lines = invoiceDetailLines(nodes[0]);
  if (!lines.length || lines.length > 300) return null;
  for (const line of lines) {
    // Only pieces: kg/litre rows need the measured-unit review that this path does not run.
    if (!line.description || line.description.length > 250 || !(line.quantity > 0) || line.measurementUnit !== 1
      || line.netValue === null || line.netValue < 0 || line.vatAmount === null || line.vatAmount < 0 || line.vatCategory === null) return null;
  }
  if (lines.reduce((sum, line) => sum + cents(line.netValue), 0) !== cents(row.totalNet)
    || lines.reduce((sum, line) => sum + cents(line.vatAmount), 0) !== cents(row.totalVat)) return null;
  // Every VAT category of the stored (aggregate) myDATA XML must carry the same net and VAT.
  const stored = byCategory(invoiceDetailLines(row.rawPayload?.xml)), detailed = byCategory(lines);
  if (!stored.size || stored.size !== detailed.size) return null;
  for (const [category, group] of stored) {
    const own = detailed.get(category);
    if (!own || own.net !== group.net || own.vat !== group.vat) return null;
  }
  return lines.map(line => ({...line, itemCode: null, measurementUnitTitle: null}));
}
