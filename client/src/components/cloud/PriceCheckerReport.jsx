import React, {useEffect, useRef, useState} from "react";
import {greeceDateInput, greeceExportValue} from "../../../../shared/greece-time.mjs";
import {buildPriceCheckerDailyEmail, buildPriceCheckerReport, buildPriceCheckerReportCsv, priceCheckerReportCells, priceCheckerReportColumns} from "../../../../shared/price-checker-report.mjs";

export default function PriceCheckerReport({api, store}) {
  const [snapshot, setSnapshot] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function load(daily = false) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    setNote("");
    setSnapshot(null);
    try {
      const path = `/api/price-checker/stores/${encodeURIComponent(store.id)}`;
      const options = {signal: controller.signal};
      if (daily) {
        const result = await api(`${path}/daily-report`, options);
        if (controller.signal.aborted) return;
        if (!result.daily) { setNote("Δεν υπάρχει ακόμη ημερήσιο στιγμιότυπο για το κατάστημα."); return; }
        const {reportDay, capturedAt, snapshot: data} = result.daily;
        setSnapshot({capturedAt, reportDay, report: buildPriceCheckerReport(data)});
        return;
      }
      const [shelf, catalog, fridge] = await Promise.all([
        api(`${path}/shelf-checks`, options), api(`${path}/shelf-checks/catalog-changes`, options), api(`${path}/fridges`, options)
      ]);
      if (!controller.signal.aborted) setSnapshot({capturedAt: new Date().toISOString(),
        report: buildPriceCheckerReport({checks: shelf.checks, catalog, fridges: fridge.fridges})});
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  function download() {
    if (!snapshot) return;
    const csv = buildPriceCheckerReportCsv(snapshot.report, store.name, snapshot.capturedAt);
    const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `price-checker-${greeceDateInput(snapshot.capturedAt)}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const email = snapshot?.reportDay
    ? buildPriceCheckerDailyEmail(snapshot.report, store.name, snapshot.capturedAt)
    : null;

  return <details>
    <summary>Αναφορά εκκρεμοτήτων Price Checker</summary>
    <button type="button" disabled={busy} onClick={() => load()}>{busy ? "Φόρτωση…" : "Ενημέρωση αναφοράς"}</button>{" "}
    <button type="button" disabled={busy} onClick={() => load(true)}>Τελευταίο ημερήσιο στιγμιότυπο</button>{" "}
    <button type="button" disabled={busy || !snapshot} onClick={download}>Λήψη CSV</button>
    {error && <p role="alert">{error}</p>}
    {note && <p role="status">{note}</p>}
    {snapshot && <>
      <p>{snapshot.reportDay ? "Ημερήσιο στιγμιότυπο" : "Τρέχουσα αναφορά"} · {greeceExportValue(snapshot.capturedAt)}</p>
      {email && <details key={snapshot.reportDay}>
        <summary>Προεπισκόπηση ημερήσιου email</summary>
        <p><strong>Θέμα</strong> {email.subject}</p>
        <p style={{whiteSpace: "pre-wrap", overflowWrap: "anywhere"}}>{email.text}</p>
      </details>}
      {snapshot.report.completedAt === null && <p>Ο πρώτος πλήρης κύκλος ελέγχου του καταλόγου εκκρεμεί.</p>}
      {snapshot.report.hasMore && <p>Περιλαμβάνονται οι 50 πιο πρόσφατες αλλαγές καταλόγου.</p>}
      {snapshot.report.rows.length === 0 ? <p>Δεν βρέθηκαν εκκρεμότητες στα διαθέσιμα στοιχεία.</p> :
        <div className="price-checker-owner-table"><table>
          <thead><tr>{priceCheckerReportColumns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
          <tbody>{snapshot.report.rows.map(row => <tr key={row.key}>
            {priceCheckerReportCells(row).map((cell, index) => <td key={priceCheckerReportColumns[index]}>{cell || "—"}</td>)}
          </tr>)}</tbody>
        </table></div>}
    </>}
  </details>;
}
