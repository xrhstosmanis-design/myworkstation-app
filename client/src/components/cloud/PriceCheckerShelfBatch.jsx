import React, {useState} from "react";
import {isValidEan13, writeEan13LabelBatch} from "../../utils/ean13-label.js";
import {ShelfLabelMeasurementFields, shelfLabelMeasurement} from "./PriceCheckerShelfLabelActions.jsx";

const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});

export default function PriceCheckerShelfBatch({api, endpoint, checks, onPrepared}) {
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const eligible = checks.filter(row => row.status === "PRINT_REQUIRED" && isValidEan13(row.barcode));
  const chosen = eligible.filter(row => selected[row.barcode]);
  const items = chosen.map(row => ({barcode: row.barcode, expectedCents: row.activeCents,
    measurement: shelfLabelMeasurement(selected[row.barcode].unit, selected[row.barcode].amount)}));
  const ready = items.length > 0 && items.every(item => item.measurement);

  function toggle(code, checked) {
    setSelected(current => {
      const next = {...current};
      if (checked) next[code] = {unit: "", amount: ""};
      else delete next[code];
      return next;
    });
    setNotice("");
  }

  function edit(code, value) {
    setSelected(current => ({...current, [code]: {...current[code], ...value}}));
  }

  async function prepare(event) {
    event.preventDefault();
    if (!ready || busy) return;
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Επίτρεψε τα αναδυόμενα παράθυρα για την προεπισκόπηση ετικετών.");
      return;
    }
    popup.opener = null;
    popup.document.body.textContent = "Επανέλεγχος τιμών…";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api(`${endpoint}/print-batch`, {method: "POST", body: JSON.stringify({items})});
      if (popup.closed) return;
      writeEan13LabelBatch(popup, result.labels, result.settings);
      onPrepared(result.checks);
      setSelected({});
      setNotice("Η προεπισκόπηση άνοιξε. Μετά την εκτύπωση, επιβεβαίωσε την τοποθέτηση κάθε ετικέτας στη λίστα.");
    } catch (failure) {
      popup.close();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  if (!eligible.length) return null;
  return <details>
    <summary>Μαζική εκτύπωση καρτελακίων</summary>
    <form onSubmit={prepare}>
      {eligible.map(row => <fieldset key={row.barcode} disabled={busy}>
        <legend>{row.name ?? row.barcode} · {euro.format(row.activeCents / 100)}</legend>
        <label><input type="checkbox" checked={Boolean(selected[row.barcode])}
          onChange={event => toggle(row.barcode, event.target.checked)}/> Επιλογή {row.barcode}</label>{" "}
        {selected[row.barcode] && <ShelfLabelMeasurementFields
          unit={selected[row.barcode].unit} amount={selected[row.barcode].amount} disabled={busy}
          onUnit={unit => edit(row.barcode, {unit})} onAmount={amount => edit(row.barcode, {amount})}/>}
      </fieldset>)}
      <button type="submit" disabled={busy || !ready}>Προεπισκόπηση επιλεγμένων ({items.length})</button>
    </form>
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
