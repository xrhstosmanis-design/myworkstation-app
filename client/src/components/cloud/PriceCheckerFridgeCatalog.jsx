import React, {useEffect, useRef, useState} from "react";
import {readStorePriceCheckerQuote} from "./PriceCheckerQuote.jsx";
import "./price-checker-fridge.css";

const limit = 12;
const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
const decimal = new Intl.NumberFormat("el-GR", {maximumFractionDigits: 3});
const measures = {
  g: {factor: 1000, per: "kg"}, kg: {factor: 1, per: "kg"},
  ml: {factor: 1000, per: "L"}, L: {factor: 1, per: "L"},
  "δόσεις": {factor: 1, per: "δόση"}, "τεμ.": {factor: 1, per: "τεμ."}
};

function quantity(value) {
  const trimmed = value.trim();
  if (!/^\d{1,6}(?:[.,]\d{1,3})?$/.test(trimmed)) return null;
  const number = Number(trimmed.replace(",", "."));
  return number > 0 ? number : null;
}

function pricePerUnit(row) {
  const amount = quantity(row.amount);
  const measure = measures[row.measure];
  if (!measure || !amount) return null;
  const cents = Math.round(Math.round(row.price * 100) * measure.factor / amount);
  return Number.isSafeInteger(cents) ? `${euro.format(cents / 100)}/${measure.per}` : null;
}

function showPrintWindow(printWindow, preview) {
  printWindow.opener = null;
  const doc = printWindow.document;
  doc.documentElement.lang = "el";
  doc.title = "Τιμοκατάλογος ψυγείου";
  const style = doc.createElement("style");
  style.textContent = `@page{size:105mm 148mm;margin:7mm}
    body{margin:0;color:#171717;font-family:Arial,sans-serif}
    .fridge-sheet{box-sizing:border-box;max-width:91mm;margin:0 auto 8mm}
    .fridge-sheet h2,.fridge-sheet p{margin:0 0 2mm}.fridge-sheet h2{font-size:15pt}
    table{width:100%;border-collapse:collapse;font-size:9pt}
    th,td{padding:1.75mm 1mm;border-bottom:1px solid #bbb;text-align:left;overflow-wrap:anywhere;vertical-align:top}
    tr{break-inside:avoid} td small{display:block} .fridge-price{font-size:11pt;font-weight:bold}
    .fridge-unit-price{font-size:9pt;font-weight:bold}
    button{display:block;margin:4mm auto}@media print{button{display:none}.fridge-sheet{margin:0;break-after:page}.fridge-sheet:last-child{break-after:auto}}`;
  doc.head.append(style);
  const print = doc.createElement("button");
  print.type = "button";
  print.textContent = "Εκτύπωση ή αποθήκευση PDF";
  print.addEventListener("click", () => printWindow.print());
  const sections = [...preview.querySelectorAll(".fridge-sheet")].map(section => doc.importNode(section, true));
  doc.body.replaceChildren(print, ...sections);
  printWindow.focus();
}

export default function PriceCheckerFridgeCatalog({api, store}) {
  const [title, setTitle] = useState("Ψυγείο");
  const [barcode, setBarcode] = useState("");
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useRef(null);
  const running = useRef(null);
  const barcodeInput = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  const lookup = (code, signal) => readStorePriceCheckerQuote(api, store.id, code, signal);
  const ready = title.trim() && rows.length > 0 && rows.every(row => row.measure === "exempt" || pricePerUnit(row));

  async function run(operation, onFinish) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setError("");
    setBusy(true);
    try {
      await operation(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      running.current = null;
      if (!controller.signal.aborted) {
        setBusy(false);
        onFinish?.();
      }
    }
  }

  async function addCodes(codes, signal) {
    const existing = new Set(rows.map(row => row.barcode));
    const unique = [...new Set(codes)].filter(code => !existing.has(code));
    if (!unique.length) throw Error("Τα barcode υπάρχουν ήδη στον τιμοκατάλογο.");
    const available = limit - rows.length;
    if (!available) throw Error(`Ο τιμοκατάλογος έχει ήδη ${limit} είδη.`);
    const pending = unique.slice(0, available);
    const results = await Promise.allSettled(pending.map(code => lookup(code, signal)));
    if (signal.aborted) return;
    const found = results.flatMap(result => result.status === "fulfilled" ? [{...result.value, amount: "", measure: ""}] : []);
    const failed = pending.filter((_, index) => results[index].status === "rejected");
    setRows(current => [...current, ...found]);
    const messages = [];
    if (failed.length) messages.push(`Δεν επιβεβαιώθηκε ενεργή τιμή για: ${failed.join(", ")}.`);
    if (unique.length > available) messages.push(`Έως ${limit} είδη ανά τιμοκατάλογο.`);
    setError(messages.join(" "));
  }

  function submitBarcode(event) {
    event.preventDefault();
    const value = barcode.trim();
    run(async signal => {
      await addCodes([value], signal);
      if (!signal.aborted) setBarcode("");
    }, () => barcodeInput.current?.focus());
  }

  function readPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run(async signal => {
      const {readBarcodePhoto} = await import("../../lib/product-barcode-photo.js");
      const codes = await readBarcodePhoto(file, {signal});
      if (!codes.length) throw Error("Δεν διαβάστηκε barcode. Δοκίμασε κοντινή λήψη ή πληκτρολόγησέ το.");
      await addCodes(codes, signal);
    });
  }

  function updateRow(code, change) {
    setRows(current => current.map(row => row.barcode === code ? {...row, ...change} : row));
  }

  function preparePrint() {
    if (!ready || running.current) return;
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setError("Επίτρεψε τα αναδυόμενα παράθυρα για να ανοίξει η εκτύπωση.");
      return;
    }
    printWindow.opener = null;
    printWindow.document.body.textContent = "Επανέλεγχος τιμών καταστήματος…";
    run(async signal => {
      try {
        const latest = await Promise.all(rows.map(row => lookup(row.barcode, signal)));
        if (signal.aborted || printWindow.closed) {
          printWindow.close();
          return;
        }
        if (latest.some((item, index) => item.price !== rows[index].price || item.name !== rows[index].name)) {
          setRows(rows.map((row, index) => ({...row, ...latest[index]})));
          throw Error("Ο κατάλογος ενημερώθηκε με τις τρέχουσες τιμές. Έλεγξε την προεπισκόπηση πριν ξαναπατήσεις εκτύπωση.");
        }
        showPrintWindow(printWindow, preview.current);
      } catch (failure) {
        printWindow.close();
        throw failure;
      }
    });
  }

  const pages = [rows.slice(0, 6), rows.slice(6)].filter(page => page.length);
  return <section className="price-checker-fridge" aria-label="Τιμοκατάλογος ψυγείου">
    <label>Όνομα ψυγείου <input value={title} maxLength={70} disabled={busy}
      onChange={event => setTitle(event.target.value)}/></label>
    <form onSubmit={submitBarcode}>
      <label>Barcode προϊόντος <input ref={barcodeInput} required inputMode="numeric" pattern="[0-9]{6,18}"
        maxLength={18} value={barcode} onChange={event => setBarcode(event.target.value)} disabled={busy}/></label>{" "}
      <button type="submit" disabled={busy || rows.length >= limit}>Προσθήκη προϊόντος</button>
    </form>
    <label>Φωτογραφία με ορατά barcode <input type="file" accept="image/jpeg,image/png,image/webp"
      disabled={busy || rows.length >= limit} onChange={readPhoto}/></label>
    {busy && <p role="status">Γίνεται έλεγχος προϊόντων και τιμών…</p>}
    {error && <p role="alert">{error}</p>}
    {rows.length > 0 && <>
      <ul className="fridge-products">
        {rows.map(row => <li key={row.barcode}>
          <strong>{row.name}</strong> · {row.barcode}{" "}
          <label>Μονάδα συσκευασίας <select value={row.measure} disabled={busy}
            onChange={event => updateRow(row.barcode, {measure: event.target.value})}>
            <option value="">Επιλογή μονάδας</option>
            {Object.keys(measures).map(unit => <option key={unit}>{unit}</option>)}
            <option value="exempt">Έλεγξα ότι εξαιρείται από τιμή μονάδας</option>
          </select></label>{" "}
          {row.measure && row.measure !== "exempt" && <label>Ποσότητα <input value={row.amount} inputMode="decimal" maxLength={10} disabled={busy}
            onChange={event => updateRow(row.barcode, {amount: event.target.value})}/></label>}{" "}
          <button type="button" disabled={busy} onClick={() => setRows(current => current.filter(item => item.barcode !== row.barcode))}
            aria-label={`Αφαίρεση ${row.name}`}>Αφαίρεση</button>
        </li>)}
      </ul>
      <h5>Προεπισκόπηση Α6</h5>
      <div ref={preview}>
        {pages.map(page => <section key={page[0].barcode} className="fridge-sheet">
          <h2>{title.trim() || "Ψυγείο"}</h2>
          <p>{store.name}</p>
          <table><thead><tr><th scope="col">Προϊόν</th><th scope="col">Τιμή</th><th scope="col">Ανά μονάδα</th></tr></thead>
            <tbody>{page.map(row => <tr key={row.barcode}>
              <td>{row.name}{row.measure !== "exempt" && quantity(row.amount) && row.measure && <small>{decimal.format(quantity(row.amount))} {row.measure}</small>}</td>
              <td className="fridge-price">{euro.format(row.price)}</td>
              <td className="fridge-unit-price">{pricePerUnit(row) ?? (row.measure === "exempt" ? "" : "Προς έλεγχο")}</td>
            </tr>)}</tbody>
          </table>
          <small>Οι τιμές περιλαμβάνουν ΦΠΑ.</small>
        </section>)}
      </div>
      {!ready && <p>Συμπλήρωσε όνομα ψυγείου και στοιχεία μονάδας ή επιβεβαίωσε την εξαίρεση για κάθε είδος.</p>}
      <button type="button" disabled={!ready || busy} onClick={preparePrint}>Εκτύπωση ή PDF Α6</button>
    </>}
  </section>;
}
