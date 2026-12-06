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
  if (row.price === null) return null;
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
  const [photoSearch, setPhotoSearch] = useState(null);
  const [saved, setSaved] = useState([]);
  const [catalog, setCatalog] = useState(null);
  const [transfer, setTransfer] = useState(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = useRef(null);
  const running = useRef(null);
  const barcodeInput = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  const endpoint = `/api/price-checker/stores/${encodeURIComponent(store.id)}/fridges`;
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    function refresh() {
      if (pending) return;
      pending = true;
      api(endpoint, {signal: controller.signal}).then(result => {
        if (controller.signal.aborted) return;
        setSaved(current => {
          const merged = new Map(current.map(row => [row.id, row]));
          for (const row of result.fridges) {
            if ((merged.get(row.id)?.revision ?? 0) <= row.revision) merged.set(row.id, row);
          }
          return [...merged.values()];
        });
      }).catch(error => { if (!controller.signal.aborted) setError(error.message); }).finally(() => { pending = false; });
    }
    refresh();
    const timer = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 60_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, [api, endpoint]);
  const lookup = (code, signal) => readStorePriceCheckerQuote(api, store.id, code, signal);
  const ready = title.trim() && rows.length > 0 && rows.every(row => row.price !== null && (row.measure === "exempt" || pricePerUnit(row)));

  async function run(operation, onFinish) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setError("");
    setNote("");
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

  async function searchPhotoText(text, signal) {
    const result = await api(`${endpoint}/product-search`, {
      method: "POST", signal, body: JSON.stringify({text})
    });
    if (!signal.aborted) setPhotoSearch({text, matches: result.matches});
  }

  function readPhoto(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run(async signal => {
      const {readBarcodePhoto} = await import("../../lib/product-barcode-photo.js");
      const codes = await readBarcodePhoto(file, {signal});
      if (codes.length) {
        setPhotoSearch(null);
        await addCodes(codes, signal);
        return;
      }
      setPhotoSearch({text: "", matches: null});
      const {recognizeLocalInvoice} = await import("../../lib/local-invoice-ocr.mjs");
      if (signal.aborted) return;
      const {rawText} = await recognizeLocalInvoice(file, () => []);
      if (signal.aborted) return;
      const text = rawText.replace(/\s+/g, " ").trim().slice(0, 240);
      setPhotoSearch({text, matches: null});
      if (text.length >= 3) await searchPhotoText(text, signal);
    });
  }

  function updateRow(code, change) {
    setRows(current => current.map(row => row.barcode === code ? {...row, ...change} : row));
  }

  function newCatalog() {
    setCatalog(null);
    setPhotoSearch(null);
    setTransfer(null);
    setRows([]);
    setTitle("Ψυγείο");
    setNote("");
    setError("");
  }

  function openCatalog(selected) {
    if (!selected) return;
    run(async signal => {
      const result = await api(endpoint, {signal});
      const current = result.fridges.find(row => row.id === selected);
      if (!current) throw Error("Ο τιμοκατάλογος δεν είναι διαθέσιμος.");
      const quotes = await Promise.allSettled(current.items.map(item => lookup(item.barcode, signal)));
      if (signal.aborted) return;
      setSaved(result.fridges);
      setCatalog(current);
      setTitle(current.title);
      setPhotoSearch(null);
      setTransfer(null);
      setRows(current.items.map((item, index) => {
        const quote = quotes[index];
        return quote.status === "fulfilled" ? {...item, ...quote.value} : {...item, name: item.barcode, price: null};
      }));
    });
  }

  function saveCatalog() {
    run(async signal => {
      const current = await api(catalog ? `${endpoint}/${encodeURIComponent(catalog.id)}` : endpoint, {
        method: catalog ? "PUT" : "POST", signal,
        body: JSON.stringify({title: title.trim(), items: rows.map(({barcode, amount, measure}) => ({barcode, amount, measure})),
          ...(catalog ? {revision: catalog.revision} : {})})
      });
      if (signal.aborted) return;
      setCatalog(current);
      setSaved(prior => [current, ...prior.filter(row => row.id !== current.id)]);
      setNote("Ο τιμοκατάλογος αποθηκεύτηκε.");
    });
  }

  function createTransfer() {
    run(async signal => {
      const [{default: encoder}, data] = await Promise.all([
        import("qrcode"), api(`${endpoint}/transfer`, {method: "POST", body: "{}", signal})
      ]);
      const url = new URL("/price-checker.html", location.origin);
      url.hash = new URLSearchParams({"fridge-scan": data.token}).toString();
      const svg = await encoder.toString(url.toString(), {type: "svg", width: 240, margin: 4, errorCorrectionLevel: "M"});
      const qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      if (!signal.aborted) setTransfer({id: data.transferId, url: url.toString(), qr});
    });
  }

  function receiveTransfer() {
    run(async signal => {
      const {codes} = await api(`${endpoint}/transfer/${encodeURIComponent(transfer.id)}`, {signal});
      if (signal.aborted) return;
      if (!codes) {
        setNote("Περιμένει αποστολή από το κινητό.");
        return;
      }
      await addCodes(codes, signal);
      if (!signal.aborted) setTransfer(null);
    });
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
    <label>Αποθηκευμένοι κατάλογοι <select value={catalog?.id ?? ""} disabled={busy} onChange={event => openCatalog(event.target.value)}>
      <option value="" disabled>Επιλογή ψυγείου</option>
      {saved.map(row => <option key={row.id} value={row.id}>{row.title}{row.needsReprint ? " — Αλλαγή τιμής" : ""}</option>)}
    </select></label>{" "}
    <button type="button" disabled={busy} onClick={newCatalog}>Νέος κατάλογος</button>
    {saved.some(row => row.id === catalog?.id && row.needsReprint) && <p role="status">Η ενεργή τιμή άλλαξε μετά την τελευταία αποθήκευση. Έλεγξε τον κατάλογο που είναι στο ψυγείο.</p>}
    <label>Όνομα ψυγείου <input value={title} maxLength={70} disabled={busy}
      onChange={event => setTitle(event.target.value)}/></label>
    <form onSubmit={submitBarcode}>
      <label>Barcode προϊόντος <input ref={barcodeInput} required inputMode="numeric" pattern="[0-9]{6,18}"
        maxLength={18} value={barcode} onChange={event => setBarcode(event.target.value)} disabled={busy}/></label>{" "}
      <button type="submit" disabled={busy || rows.length >= limit}>Προσθήκη προϊόντος</button>
    </form>
    <label>Φωτογραφία προϊόντων ή ψυγείου <input type="file" accept="image/jpeg,image/png,image/webp"
      disabled={busy || rows.length >= limit} onChange={readPhoto}/></label>
    {photoSearch && <div>
      <form onSubmit={event => {
        event.preventDefault();
        run(signal => searchPhotoText(photoSearch.text.trim(), signal));
      }}>
        <label>Κείμενο συσκευασίας <input value={photoSearch.text} required minLength={3} maxLength={240}
          disabled={busy} onChange={event => setPhotoSearch({text: event.target.value, matches: null})}/></label>{" "}
        <button type="submit" disabled={busy || photoSearch.text.trim().length < 3}>Αναζήτηση στο κατάστημα</button>{" "}
        <button type="button" disabled={busy} onClick={() => setPhotoSearch(null)}>Κλείσιμο</button>
      </form>
      {photoSearch.matches?.length === 0 && <p role="status">Δεν βρέθηκε προϊόν. Δοκίμασε άλλη ονομασία ή το barcode.</p>}
      {photoSearch.matches?.length > 0 && <ul aria-label="Προτεινόμενα προϊόντα">
        {photoSearch.matches.map(item => <li key={JSON.stringify([item.name, item.barcode])}>
          {item.name} · {item.barcode}{" "}
          <button type="button" disabled={busy || rows.length >= limit || rows.some(row => row.barcode === item.barcode)}
            onClick={() => run(signal => addCodes([item.barcode], signal))}>Προσθήκη</button>
        </li>)}
      </ul>}
    </div>}
    <p><button type="button" disabled={busy || rows.length >= limit} onClick={createTransfer}>QR για κινητό</button></p>
    {transfer && <div>
      <img src={transfer.qr} alt="QR μεταφοράς barcode ψυγείου" width="240" height="240"/>
      <p>Σκάναρε το QR και στείλε τα barcode από το κινητό μέσα σε 10 λεπτά.</p>
      <a href={transfer.url} target="_blank" rel="noreferrer">Άνοιγμα σελίδας σάρωσης</a>{" "}
      <button type="button" disabled={busy} onClick={receiveTransfer}>Λήψη barcode</button>
    </div>}
    {note && <p role="status">{note}</p>}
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
              <td className="fridge-price">{row.price === null ? "Τιμή μη διαθέσιμη" : euro.format(row.price)}</td>
              <td className="fridge-unit-price">{pricePerUnit(row) ?? (row.measure === "exempt" ? "" : "Προς έλεγχο")}</td>
            </tr>)}</tbody>
          </table>
          <small>Οι τιμές περιλαμβάνουν ΦΠΑ.</small>
        </section>)}
      </div>
      {!ready && <p>Συμπλήρωσε όνομα ψυγείου και στοιχεία μονάδας ή επιβεβαίωσε την εξαίρεση για κάθε είδος.</p>}
      <button type="button" disabled={!title.trim() || busy} onClick={saveCatalog}>Αποθήκευση καταλόγου</button>{" "}
      <button type="button" disabled={!ready || busy} onClick={preparePrint}>Εκτύπωση ή PDF Α6</button>
    </>}
  </section>;
}
