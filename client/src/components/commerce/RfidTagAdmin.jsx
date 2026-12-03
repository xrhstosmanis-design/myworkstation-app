import {useEffect, useState} from "react";

const readLabels = {
  UNKNOWN_TAG: "Άγνωστη ετικέτα",
  UNPAID_TAG: "Χωρίς αντιστοίχιση πληρωμής",
  REVIEW_SALE: "Έλεγχος πώλησης",
  PAID_TAG: "Εξοφλημένο",
};

export default function RfidTagAdmin({api, storeId, products}) {
  const [enabled, setEnabled] = useState(false);
  const [productId, setProductId] = useState("");
  const [epc, setEpc] = useState("");
  const [reads, setReads] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const path = `/api/rfid-exit/stores/${encodeURIComponent(storeId)}`;

  useEffect(() => {
    let active = true;
    api(`${path}/status`).then(result => {
      if (active) setEnabled(result.enabled && result.canEnroll);
    }).catch(() => {});
    return () => {active = false;};
  }, [api, path]);

  if (!enabled) return null;

  async function enroll(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`${path}/tags`, {method: "POST", body: JSON.stringify({epc, productId})});
      setMessage("Η ετικέτα RFID συνδέθηκε με το προϊόν.");
      setEpc("");
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshReads() {
    setError("");
    try {
      const result = await api(`${path}/reads?history=1`);
      setReads(result.reads);
    } catch (error) {
      setError(error.message);
    }
  }

  return <section className="commerce-box" aria-labelledby="rfid-enrollment-title">
    <h3 id="rfid-enrollment-title">Ετικέτες RFID</h3>
    <form onSubmit={enroll}>
      <label>Προϊόν <select value={productId} onChange={event => setProductId(event.target.value)} required>
        <option value="">Επίλεξε προϊόν</option>
        {products.map(product => <option key={product.id} value={product.productId || product.id}>{product.name} {product.sku && `· ${product.sku}`}</option>)}
      </select></label>
      <label>Κωδικός EPC <input value={epc} onChange={event => setEpc(event.target.value)} required /></label>
      <button type="submit" disabled={busy}>Σύνδεση ετικέτας</button>
    </form>
    <button type="button" onClick={refreshReads}>Πρόσφατες διελεύσεις</button>
    <ul>{reads.map(read => <li key={read.sequence}>{new Date(read.occurredAt).toLocaleString("el-GR")} · {read.exitName} · {read.productName || read.epc} · {readLabels[read.state]}</li>)}</ul>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
