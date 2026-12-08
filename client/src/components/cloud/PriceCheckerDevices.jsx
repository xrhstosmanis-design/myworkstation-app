import React, {useEffect, useRef, useState} from "react";
import {ScanBarcode, Tablet, X} from "lucide-react";

import PriceCheckerFridgeCatalog from "./PriceCheckerFridgeCatalog.jsx";
import PriceCheckerReport from "./PriceCheckerReport.jsx";
import PriceCheckerQuote from "./PriceCheckerQuote.jsx";
import "./price-checker-owner.css";

const statusNames = {ONLINE: "Συνδεδεμένο", OFFLINE: "Εκτός σύνδεσης", PAIRING: "Περιμένει σύνδεση"};

export default function PriceCheckerDevices({api, store, onClose}) {
  const [devices, setDevices] = useState([]);
  const [maximum, setMaximum] = useState(4);
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [pairingQr, setPairingQr] = useState(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const revision = useRef(0);
  const mounted = useRef(true);
  const endpoint = "/api/price-checker/stores/" + encodeURIComponent(store.id) + "/devices";

  async function load() {
    const current = ++revision.current;
    try {
      const result = await api(endpoint);
      if (current !== revision.current) return;
      setDevices(result.devices);
      setMaximum(result.maximumDevices);
      setLoaded(true);
    } catch (failure) {
      if (current === revision.current) setError(failure.message);
    }
  }

  useEffect(() => {
    mounted.current = true;
    load();
    const timer = setInterval(load, 25000);
    return () => {
      revision.current++;
      mounted.current = false;
      clearInterval(timer);
    };
  }, [endpoint]);

  useEffect(() => {
    if (!link) return;
    let active = true;
    import("qrcode")
      .then(({default: encoder}) => encoder.toDataURL(link, {width: 256, margin: 4, errorCorrectionLevel: "M"}))
      .then(image => {
        if (active) setPairingQr({link, image});
      })
      .catch(() => {
        if (active) setPairingQr({link, image: null});
      });
    return () => { active = false; };
  }, [link]);

  async function addDevice(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNote("");
    setLink("");
    try {
      const device = await api(endpoint, {method: "POST", body: JSON.stringify({name})});
      if (!mounted.current) return;
      const target = new URL("/price-checker.html", location.origin);
      target.hash = new URLSearchParams({"σύνδεση": device.pairing}).toString();
      setLink(target.toString());
      setName("");
      await load();
    } catch (failure) {
      if (mounted.current) setError(failure.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function removeDevice(device) {
    if (!window.confirm("Να αποσυνδεθεί το tablet «" + device.name + "»;")) return;
    setBusy(true);
    setError("");
    setLink("");
    try {
      await api(endpoint + "/" + encodeURIComponent(device.id), {method: "DELETE"});
      if (mounted.current) await load();
    } catch (failure) {
      if (mounted.current) setError(failure.message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setNote("Ο σύνδεσμος αντιγράφηκε.");
    } catch {
      setNote("Επίλεξε και αντέγραψε τον σύνδεσμο από το πεδίο.");
    }
  }

  return <section className="price-checker-owner" aria-label="Price Checker">
    <header className="price-checker-owner-header">
      <div className="price-checker-owner-title">
        <ScanBarcode aria-hidden="true"/>
        <div><h3>Price Checker</h3><p>{store.name}</p></div>
      </div>
      <button type="button" onClick={onClose} aria-label="Κλείσιμο Price Checker"><X aria-hidden="true"/><span>Κλείσιμο</span></button>
    </header>
    {!loaded && (error ? <p role="alert">{error}</p> : <p role="status">Φόρτωση Price Checker…</p>)}
    {loaded && <div className="price-checker-owner-layout">
      <div className="price-checker-owner-main">
        <PriceCheckerQuote key={store.id} api={api} storeId={store.id}/>
        <details className="price-checker-fridge-toggle">
          <summary>Τιμοκατάλογος ψυγείου</summary>
          <PriceCheckerFridgeCatalog key={`fridge-${store.id}`} api={api} store={store}/>
        </details>
        <PriceCheckerReport key={`report-${store.id}`} api={api} store={store}/>
      </div>
      <section className="price-checker-owner-devices" aria-label="Συνδεδεμένες συσκευές">
        <h4><Tablet aria-hidden="true"/>Συνδεδεμένες συσκευές</h4>
        <p>{devices.length} από {maximum} tablet</p>
        {error && <p role="alert">{error}</p>}
        {devices.length > 0 && <ul>
          {devices.map(device => <li key={device.id}>
            <div>
              <strong>{device.name}</strong>
              <span className="price-checker-device-status" data-status={device.status}>{statusNames[device.status]}</span>
            </div>
            <button type="button" disabled={busy} onClick={() => removeDevice(device)}>Αποσύνδεση</button>
          </li>)}
        </ul>}
        <form onSubmit={addDevice}>
          <label>Όνομα tablet
            <input required maxLength={64} value={name} onChange={event => setName(event.target.value)} placeholder="π.χ. Ψυγεία"/>
          </label>
          <button type="submit" disabled={busy || devices.length >= maximum || !name.trim()}>Σύνδεση νέου tablet</button>
        </form>
        {link && <div className="price-checker-owner-pairing">
          <p>Σκάναρε το QR μέσα σε 15 λεπτά. Άνοιξε τη σελίδα στη συσκευή και επίτρεψε τη χρήση της κάμερας.</p>
          {pairingQr?.link === link && (pairingQr.image
            ? <img src={pairingQr.image} alt="QR ζεύξης Price Checker" width={256} height={256}/>
            : <p role="status">Το QR δεν δημιουργήθηκε. Μπορείς να αντιγράψεις τον σύνδεσμο.</p>)}
          <input aria-label="Σύνδεσμος μίας χρήσης" readOnly value={link}/>
          <button type="button" onClick={copyLink}>Αντιγραφή συνδέσμου</button>
          {note && <p role="status">{note}</p>}
        </div>}
      </section>
    </div>}
  </section>;
}
