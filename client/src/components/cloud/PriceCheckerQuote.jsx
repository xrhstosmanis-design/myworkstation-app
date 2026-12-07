import React, {useCallback, useEffect, useRef, useState} from "react";
import {greeceExportValue} from "../../../../shared/greece-time.mjs";
import PriceCheckerShelfBatch from "./PriceCheckerShelfBatch.jsx";
import PriceCheckerShelfLabelActions from "./PriceCheckerShelfLabelActions.jsx";

const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
const shelfStatuses = {MATCH: "Συμφωνεί", PRINT_REQUIRED: "Χρειάζεται επανεκτύπωση", REVIEW: "Τιμή προς έλεγχο"};
const amountPattern = /^\d{1,6}(?:[,.]\d{1,2})?$/;

function shelfPriceInCents(value) {
  const trimmed = value.trim();
  return amountPattern.test(trimmed) ? Math.round(Number(trimmed.replace(",", ".")) * 100) : null;
}

export function readStorePriceCheckerQuote(api, storeId, barcode, signal) {
  const endpoint = `/api/price-checker/stores/${encodeURIComponent(storeId)}/quote`;
  return api(endpoint, {method: "POST", body: JSON.stringify({barcode}), signal});
}

export default function PriceCheckerQuote({api, storeId}) {
  const [barcode, setBarcode] = useState("");
  const [shelfPrice, setShelfPrice] = useState("");
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shelfError, setShelfError] = useState("");
  const [shelfNotice, setShelfNotice] = useState("");
  const [checks, setChecks] = useState([]);
  const [catalogChanges, setCatalogChanges] = useState(null);
  const [catalogError, setCatalogError] = useState("");
  const barcodeField = useRef(null);
  const [labelCode, setLabelCode] = useState(null);
  const [mutating, setMutating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(null);
  const editing = useRef(false);
  const shelfEndpoint = `/api/price-checker/stores/${encodeURIComponent(storeId)}/shelf-checks`;

  const refreshShelf = useCallback(async () => {
    if (request.current || editing.current) return;
    const controller = new AbortController();
    request.current = controller;
    setRefreshing(true);
    try {
      const [result, catalog] = await Promise.allSettled([
        api(shelfEndpoint, {signal: controller.signal}),
        api(`${shelfEndpoint}/catalog-changes`, {signal: controller.signal})
      ]);
      if (controller.signal.aborted) return;
      if (catalog.status === "fulfilled") {
        setCatalogChanges(catalog.value);
        setCatalogError("");
      } else setCatalogError(catalog.reason.message);
      if (result.status === "rejected") throw result.reason;
      setChecks(result.value.checks);
      setShelfError("");
    } catch (failure) {
      if (!controller.signal.aborted) setShelfError(failure.message);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setRefreshing(false);
      }
    }
  }, [api, shelfEndpoint]);

  useEffect(() => {
    refreshShelf();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refreshShelf();
    }, 60_000);
    return () => {
      clearInterval(timer);
      request.current?.abort();
      request.current = null;
    };
  }, [refreshShelf]);

  async function mutateShelf(operation) {
    if (editing.current) return;
    editing.current = true;
    request.current?.abort();
    setMutating(true);
    setShelfError("");
    setShelfNotice("");
    try {
      await operation();
    } catch (failure) {
      setShelfError(failure.message);
    } finally {
      editing.current = false;
      setMutating(false);
    }
  }

  function recordShelfPrice() {
    if (!quote || shelfCents === null) return;
    mutateShelf(async () => {
      const row = await api(shelfEndpoint, {method: "PUT", body: JSON.stringify({barcode: quote.barcode, cents: shelfCents})});
      setChecks(current => [row, ...current.filter(item => item.barcode !== row.barcode)]);
      setCatalogChanges(current => current && ({...current, changes: current.changes.filter(item => item.barcode !== row.barcode)}));
      setShelfNotice("Η τιμή που διαβάστηκε στο ράφι καταγράφηκε.");
    });
  }

  function removeShelfPrice(code) {
    mutateShelf(async () => {
      await api(`${shelfEndpoint}/${encodeURIComponent(code)}`, {method: "DELETE"});
      setChecks(current => current.filter(item => item.barcode !== code));
    });
  }

  function pickCatalogChange(code) {
    setBarcode(code);
    setShelfPrice("");
    setQuote(null);
    setError("");
    barcodeField.current?.focus();
  }

  async function checkPrice(event) {
    event.preventDefault();
    if (busy) return;
    setQuote(null);
    setError("");
    setBusy(true);
    try {
      setQuote(await readStorePriceCheckerQuote(api, storeId, barcode.trim()));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  const shelfCents = shelfPriceInCents(shelfPrice);
  const labelRow = checks.find(row => row.barcode === labelCode);
  const matches = quote && shelfCents !== null && shelfCents === Math.round(quote.price * 100);

  return <section className="price-checker-owner-quote" aria-label="Έλεγχος τιμής και καρτελακίου">
    <h4>Έλεγχος τιμής και καρτελακίου</h4>
    <form className="price-checker-owner-scan" onSubmit={checkPrice}>
      <label>Barcode προϊόντος{" "}
        <input ref={barcodeField} required inputMode="numeric" value={barcode} pattern="[0-9]{6,18}" maxLength={18}
          disabled={busy} onChange={event => {
            setBarcode(event.target.value);
            setShelfPrice("");
            setQuote(null);
            setError("");
          }}/>
      </label>{" "}
      <button type="submit" disabled={busy}>{busy ? "Έλεγχος…" : "Έλεγχος τιμής"}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    {quote && <div className="price-checker-owner-result">
      <p role="status">{quote.name} · Τιμή στο POS <strong>{euro.format(quote.price)}</strong>{" "}
        {quote.onOffer && <span>· Προσφορά (κανονική {euro.format(quote.regularPrice)})</span>}
      </p>
      <label>Τιμή που γράφει το καρτελάκι{" "}
        <input inputMode="decimal" maxLength={9} value={shelfPrice}
          onChange={event => setShelfPrice(event.target.value)}/>
      </label>
      <button type="button" disabled={mutating || shelfCents === null} onClick={recordShelfPrice}>Καταγραφή τιμής που είδα στο ράφι</button>
      {shelfPrice.trim() && <p role="status">{shelfCents === null ? "Καταχώρισε ποσό σε ευρώ, π.χ. 2,50." :
        matches ? "Η τιμή στο καρτελάκι συμφωνεί με το POS." : "Η τιμή στο καρτελάκι διαφέρει από το POS."}</p>}
    </div>}
    <details>
      <summary>Παρακολούθηση καρτελακίων ({checks.filter(row => row.status === "PRINT_REQUIRED").length} για επανεκτύπωση)</summary>
      <button type="button" disabled={mutating || refreshing} onClick={refreshShelf}>Ανανέωση τιμών</button>
      {!checks.length && <p>Καταχώρισε την τιμή που βλέπεις στο ράφι για να παρακολουθείται το καρτελάκι.</p>}
      {checks.length > 0 && <div className="price-checker-owner-table"><table>
        <thead><tr><th>Προϊόν</th><th>Τιμή στο ράφι</th><th>Ενεργή τιμή</th><th>Κατάσταση</th><th>Ενέργεια</th></tr></thead>
        <tbody>{checks.map(row => <tr key={row.barcode}>
          <td>{row.name ?? row.barcode}</td><td>{euro.format(row.observedCents / 100)}</td>
          <td>{row.activeCents === null ? "—" : euro.format(row.activeCents / 100)}</td>
          <td>{shelfStatuses[row.status]}</td>
          <td>{(row.status === "PRINT_REQUIRED" || row.printId) && <button type="button" disabled={mutating}
            onClick={() => setLabelCode(row.barcode)}>Εκτύπωση / τοποθέτηση</button>}{" "}
          <button type="button" disabled={mutating} onClick={() => removeShelfPrice(row.barcode)}
            aria-label={`Αφαίρεση ${row.name ?? row.barcode} από την παρακολούθηση`}>Αφαίρεση</button></td>
        </tr>)}</tbody>
      </table></div>}
      <PriceCheckerShelfBatch api={api} endpoint={shelfEndpoint} checks={checks} onPrepared={updated => {
        const byBarcode = new Map(updated.map(row => [row.barcode, row]));
        setChecks(current => current.map(row => byBarcode.get(row.barcode) ?? row));
      }}/>
      {labelRow && <PriceCheckerShelfLabelActions key={labelCode} api={api} endpoint={shelfEndpoint} row={labelRow}
        onChange={updated => setChecks(current => current.map(item => item.barcode === updated.barcode ? updated : item))}
        onClose={() => setLabelCode(null)}/>}
    </details>
    <details>
      <summary>Αλλαγές τιμής χωρίς καταγραφή ραφιού ({catalogChanges?.changes.length ?? 0}{catalogChanges?.hasMore ? "+" : ""})</summary>
      {catalogError && <p role="alert">{catalogError}</p>}
      {catalogChanges && <>
        <p>{catalogChanges.completedAt ? `Τελευταίος πλήρης κύκλος: ${greeceExportValue(catalogChanges.completedAt)}` : "Ο πρώτος κύκλος ελέγχου του καταλόγου εκκρεμεί."}</p>
        {catalogChanges.changes.length > 0 && <div className="price-checker-owner-table"><table>
          <thead><tr><th>Προϊόν</th><th>Προηγούμενη τιμή POS</th><th>Τελευταία τιμή ελέγχου</th><th>Ενέργεια</th></tr></thead>
          <tbody>{catalogChanges.changes.map(row => <tr key={row.barcode}>
            <td>{row.name} · {row.barcode}</td><td>{euro.format(row.previousCents / 100)}</td>
            <td>{euro.format(row.currentCents / 100)}</td>
            <td><button type="button" disabled={busy || mutating} onClick={() => pickCatalogChange(row.barcode)}>Έλεγχος στο ράφι</button></td>
          </tr>)}</tbody>
        </table></div>}
      </>}
    </details>
    {shelfNotice && <p role="status">{shelfNotice}</p>}
    {shelfError && <p role="alert">{shelfError}</p>}
    <p><a href="https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/" target="_blank" rel="noreferrer">
      Επίσημος κανονισμός ΔΙ.Ε.Π.Π.Υ.
    </a></p>
  </section>;
}
