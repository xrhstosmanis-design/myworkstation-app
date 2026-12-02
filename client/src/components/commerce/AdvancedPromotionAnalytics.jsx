import React, {useLayoutEffect, useRef, useState} from "react";
import {greeceDateInput} from "../../../../shared/greece-time.mjs";
import "./advanced-promotion-analytics.css";

const quantities = new Intl.NumberFormat("el-GR", {maximumFractionDigits: 3});
const euros = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
const metrics = [
  ["salesCount", "Συναλλαγές", quantities],
  ["soldQuantity", "Πωληθέντα τεμάχια", quantities],
  ["salesAmount", "Αξία πωλήσεων", euros],
  ["discountAmount", "Εκπτώσεις", euros],
  ["returnedQuantity", "Επιστραφέντα τεμάχια", quantities],
  ["returnedAmount", "Αξία επιστροφών", euros],
];
const exportTypes = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
};

function supplierLabel(row) {
  if (row.supplierStatus === "MAPPED" && row.supplierName) return row.supplierName;
  return row.supplierStatus === "AMBIGUOUS" ? "Πολλαπλές αντιστοιχίσεις" : "Χωρίς αντιστοίχιση";
}

function promotionLabel(row) {
  const type = row.promotionType === "GIFT" ? "Δώρο" : "Προσφορά";
  return row.promotionName ? `${row.promotionName} · ${type}` : type;
}

function displayMetric(formatter, value) {
  return typeof value === "number" && Number.isFinite(value) ? formatter.format(value) : "—";
}

function downloadReport(file, format) {
  const mimeType = exportTypes[format];
  if (file?.mimeType !== mimeType || !file.dataUrl?.startsWith(`data:${mimeType};base64,`) ||
      typeof file.filename !== "string" || !file.filename.endsWith(`.${format}`)) {
    throw new Error("Το αρχείο της αναφοράς δεν είναι έγκυρο.");
  }
  const link = document.createElement("a");
  link.href = file.dataUrl;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
}

export default function AdvancedPromotionAnalytics({api, storeId, storeName}) {
  const [to, setTo] = useState(() => greeceDateInput());
  const [from, setFrom] = useState(() => `${to.slice(0, 7)}-01`);
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  useLayoutEffect(() => () => { requestId.current += 1; }, [storeId]);

  function updateDate(setter, value) {
    requestId.current += 1;
    setter(value);
    setBusy(false);
    setReport(null);
    setError("");
  }

  async function run(format) {
    const id = ++requestId.current;
    setBusy(true);
    setError("");
    if (!format) setReport(null);
    const query = new URLSearchParams({from, to});
    if (format) query.set("format", format);
    try {
      const result = await api(`/api/promotion-analytics/stores/${encodeURIComponent(storeId)}?${query}`);
      if (id !== requestId.current) return;
      if (format) {
        downloadReport(result, format);
        return;
      }
      if (result?.storeId !== storeId || result.from !== from || result.to !== to || !Array.isArray(result.items)) {
        throw new Error("Η αναφορά που επέστρεψε δεν αντιστοιχεί στο κατάστημα ή στην περίοδο.");
      }
      setReport(result);
    } catch (problem) {
      if (id !== requestId.current) return;
      setReport(null);
      setError(problem.message || "Η αναφορά δεν μπόρεσε να φορτωθεί.");
    } finally {
      if (id === requestId.current) setBusy(false);
    }
  }

  const items = report ? [...report.items].sort((a, b) =>
    supplierLabel(a).localeCompare(supplierLabel(b), "el") || (a.productName || "").localeCompare(b.productName || "", "el")
  ) : [];

  return <section className="commerce-box advanced-promotion-analytics" aria-busy={busy}>
    <h3>Προηγμένες αναλύσεις προσφορών</h3>
    <p>Κατάστημα <strong>{storeName}</strong></p>
    <form className="advanced-promotion-filters" onSubmit={event => {
      event.preventDefault();
      if (!busy) void run();
    }}>
      <label>Από
        <input type="date" value={from} max={to} required onChange={event => updateDate(setFrom, event.target.value)}/>
      </label>
      <label>Έως
        <input type="date" value={to} min={from} required onChange={event => updateDate(setTo, event.target.value)}/>
      </label>
      <button type="submit" disabled={busy || !from || !to || from > to}>Προβολή</button>
    </form>
    {busy && <p role="status">Προετοιμασία αναφοράς…</p>}
    {error && <p role="alert" className="commerce-error">{error}</p>}
    {report && <>
      {report.note && <p>{report.note}</p>}
      {report.truncated && <p role="status">Η αναφορά υπερβαίνει το όριο εγγραφών. Μείωσε την περίοδο.</p>}
      {!items.length && <p>Δεν βρέθηκαν αποτελέσματα για την περίοδο.</p>}
      {items.length > 0 && <>
        <div className="advanced-promotion-filters">
          <button type="button" disabled={busy || report.truncated} onClick={() => run("xlsx")}>Excel</button>
          <button type="button" disabled={busy || report.truncated} onClick={() => run("pdf")}>PDF</button>
        </div>
        <div className="advanced-promotion-table">
          <table>
            <caption>Αποτελέσματα ανά προσφορά και προμηθευτή</caption>
            <thead>
              <tr>
                <th scope="col">Προμηθευτής</th>
                <th scope="col">Προϊόν</th>
                <th scope="col">Προσφορά</th>
                {metrics.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}
              </tr>
            </thead>
            <tbody>{items.map(row => <tr key={row.id}>
              <td>{supplierLabel(row)}</td>
              <td>{row.productName || "—"}</td>
              <td>{promotionLabel(row)}</td>
              {metrics.map(([key, , formatter]) => <td key={key}>{displayMetric(formatter, row[key])}</td>)}
            </tr>)}</tbody>
            {!report.truncated && <tfoot><tr>
              <th scope="row" colSpan={3}>Σύνολο</th>
              {metrics.map(([key, , formatter]) => <td key={key}>{displayMetric(formatter, report.totals?.[key])}</td>)}
            </tr></tfoot>}
          </table>
        </div>
      </>}
    </>}
  </section>;
}
