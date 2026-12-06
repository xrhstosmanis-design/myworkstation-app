import React, {useState} from "react";
import {isValidEan13, writeEan13Label} from "../../utils/ean13-label.js";

const units = [["g", "g"], ["kg", "kg"], ["ml", "ml"], ["L", "L"], ["piece", "τεμ."], ["wash", "δόσεις"]];

export default function PriceCheckerShelfLabelActions({api, endpoint, row, onChange, onClose}) {
  const [unit, setUnit] = useState("");
  const [amount, setAmount] = useState("");
  const [scan, setScan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const quantity = /^\d{1,6}(?:[.,]\d{1,3})?$/.test(amount.trim()) ? Number(amount.trim().replace(",", ".")) : 0;
  const path = `${endpoint}/${encodeURIComponent(row.barcode)}`;
  const printable = isValidEan13(row.barcode);

  async function prepare(event) {
    event.preventDefault();
    if (busy || !printable || !(unit === "exempt" || (unit && quantity > 0))) return;
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Επίτρεψε τα αναδυόμενα παράθυρα για την προεπισκόπηση ετικέτας.");
      return;
    }
    popup.opener = null;
    popup.document.body.textContent = "Έλεγχος ενεργής τιμής…";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const body = unit === "exempt" ? {exempt: true} : {unit, quantity};
      const result = await api(`${path}/print`, {method: "POST", body: JSON.stringify(body)});
      if (popup.closed) return;
      writeEan13Label(popup, {...result.label, settings: result.settings});
      onChange(result.check);
      setScan("");
      setNotice("Μετά την εκτύπωση και την τοποθέτηση, σκάναρε το νέο καρτελάκι στο ράφι.");
    } catch (failure) {
      popup.close();
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event) {
    event.preventDefault();
    if (busy || !row.printId) return;
    const barcode = scan.trim();
    if (barcode !== row.barcode) {
      setError("Σκάναρε το ίδιο barcode που γράφει το νέο καρτελάκι.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await api(`${path}/placed`, {method: "POST", body: JSON.stringify({barcode, printId: row.printId})});
      onChange(result);
      setScan("");
      setNotice("Η τοποθέτηση του καρτελακίου επιβεβαιώθηκε.");
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <section aria-label={`Ετικέτα ${row.name ?? row.barcode}`}>
    <h5>{row.name ?? row.barcode}</h5>
    <button type="button" onClick={onClose} disabled={busy}>Κλείσιμο ετικέτας</button>
    {row.status === "PRINT_REQUIRED" && printable && <form onSubmit={prepare}>
      <label>Μονάδα συσκευασίας <select required disabled={busy} value={unit} onChange={event => setUnit(event.target.value)}>
        <option value="">Επίλεξε μονάδα</option>
        {units.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        <option value="exempt">Έλεγξα ότι εξαιρείται από τιμή μονάδας</option>
      </select></label>{" "}
      {unit && unit !== "exempt" && <label>Ποσότητα <input required inputMode="decimal" maxLength={10} value={amount}
        disabled={busy} onChange={event => setAmount(event.target.value)}/></label>}{" "}
      <button type="submit" disabled={busy || !(unit === "exempt" || (unit && quantity > 0))}>Προεπισκόπηση ετικέτας</button>
    </form>}
    {!printable && <p>Για αυτή την εκτύπωση χρειάζεται έγκυρο EAN-13.</p>}
    {row.printId && <form onSubmit={confirm}>
      <label>Σάρωση καρτελακίου μετά την τοποθέτηση <input required inputMode="numeric" pattern="[0-9]{6,18}"
        maxLength={18} disabled={busy} value={scan} onChange={event => setScan(event.target.value)}/></label>{" "}
      <button type="submit" disabled={busy}>Επιβεβαίωση τοποθέτησης</button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
