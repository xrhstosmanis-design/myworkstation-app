import React, {useEffect, useRef, useState} from "react";

export default function PriceCheckerFridgeMobile({token}) {
  const [codes, setCodes] = useState([]);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  function add(next) {
    setCodes(current => [...new Set([...current, ...next])].slice(0, 12));
    setInput("");
  }

  async function run(operation) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      await operation(controller.signal);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function photo(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    run(async signal => {
      const {readBarcodePhoto} = await import("../../lib/product-barcode-photo.js");
      const next = await readBarcodePhoto(file, {signal});
      if (!next.length) throw Error("Δεν διαβάστηκε barcode. Δοκίμασε κοντινή λήψη.");
      if (!signal.aborted) add(next);
    });
  }

  function send() {
    run(async signal => {
      const response = await fetch("/api/price-checker/fridge-transfer", {
        method: "POST", headers: {"Content-Type": "application/json"}, credentials: "omit",
        body: JSON.stringify({token, codes}), signal
      });
      if (response.status === 410) throw Error("Το QR έληξε ή έχει ήδη χρησιμοποιηθεί. Άνοιξε νέο QR στο BackOffice.");
      if (!response.ok) throw Error("Τα barcode δεν στάλθηκαν. Δοκίμασε ξανά.");
      if (!signal.aborted) setSent(true);
    });
  }

  return <main className="price-checker">
    <h1>Barcode ψυγείου</h1>
    {!/^[A-Za-z0-9_-]{43}$/.test(token) ? <p role="alert">Μη έγκυρο QR.</p> : sent ?
      <p role="status">Τα barcode στάλθηκαν. Πάτησε «Λήψη barcode» στο BackOffice.</p> : <>
        <form onSubmit={event => {
          event.preventDefault();
          if (/^\d{6,18}$/.test(input.trim()) && !busy && codes.length < 12) add([input.trim()]);
        }}>
          <label>Barcode προϊόντος <input required inputMode="numeric" pattern="[0-9]{6,18}" maxLength={18}
            value={input} disabled={busy || codes.length >= 12} onChange={event => setInput(event.target.value)}/></label>
          <button type="submit" disabled={busy || codes.length >= 12}>Προσθήκη</button>
        </form>
        <label>Φωτογράφισε barcode <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
          disabled={busy || codes.length >= 12} onChange={photo}/></label>
        {codes.length > 0 && <ul>{codes.map(code => <li key={code}>{code}{" "}<button type="button" disabled={busy}
          aria-label={`Αφαίρεση ${code}`} onClick={() => setCodes(current => current.filter(value => value !== code))}>Αφαίρεση</button></li>)}</ul>}
        <button type="button" disabled={busy || !codes.length} onClick={send}>Αποστολή {codes.length} barcode</button>
      </>}
    {busy && <p role="status">Επεξεργασία…</p>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
