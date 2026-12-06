import React, {useState} from "react";

const euro = new Intl.NumberFormat("el-GR", {style: "currency", currency: "EUR"});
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
  const matches = quote && shelfCents !== null && shelfCents === Math.round(quote.price * 100);

  return <section aria-label="Έλεγχος τιμής και καρτελακίου">
    <h4>Έλεγχος τιμής και καρτελακίου</h4>
    <form onSubmit={checkPrice}>
      <label>Barcode προϊόντος{" "}
        <input required inputMode="numeric" value={barcode} pattern="[0-9]{6,18}" maxLength={18}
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
    {quote && <>
      <p role="status">{quote.name} · Τιμή στο POS <strong>{euro.format(quote.price)}</strong>{" "}
        {quote.onOffer && <span>· Προσφορά (κανονική {euro.format(quote.regularPrice)})</span>}
      </p>
      <label>Τιμή που γράφει το καρτελάκι{" "}
        <input inputMode="decimal" maxLength={9} value={shelfPrice}
          onChange={event => setShelfPrice(event.target.value)}/>
      </label>
      {shelfPrice.trim() && <p role="status">{shelfCents === null ? "Καταχώρισε ποσό σε ευρώ, π.χ. 2,50." :
        matches ? "Η τιμή στο καρτελάκι συμφωνεί με το POS." : "Η τιμή στο καρτελάκι διαφέρει από το POS."}</p>}
    </>}
    <p><a href="https://gge.mindev.gov.gr/tomeas-emporiou/kanones-dieppy/" target="_blank" rel="noreferrer">
      Επίσημος κανονισμός ΔΙ.Ε.Π.Π.Υ.
    </a></p>
  </section>;
}
