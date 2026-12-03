import {useEffect, useRef, useState} from "react";

const epcPattern = /^(?:[A-F0-9]{4}){3,16}$/;

export function usePosRfidExit(api, storeId) {
  const [capability, setCapability] = useState(null);
  const [tags, setTags] = useState([]);
  const [notice, setNotice] = useState("");
  const [lastAlert, setLastAlert] = useState(null);
  const captured = useRef(null);
  const path = `/api/rfid-exit/stores/${encodeURIComponent(storeId)}`;
  const enabled = capability?.storeId === storeId && capability.enabled;

  useEffect(() => {
    let active = true;
    api(`${path}/status`).then(result => {
      if (active) setCapability({...result, storeId});
    }).catch(() => {});
    return () => { active = false; };
  }, [api, path, storeId]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let busy = false;
    let cursor = null;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const {reads} = await api(`${path}/reads${cursor === null ? "" : `?after=${cursor}`}`);
        if (!active) return;
        if (cursor === null) {
          cursor = reads[0]?.sequence ?? "0";
        } else if (reads.length) {
          const last = reads.at(-1);
          cursor = last.sequence;
          setLastAlert({storeId, ...last});
        }
      } catch {
        // Retry at the next poll without interrupting checkout.
      } finally {
        busy = false;
      }
    };
    void poll();
    const timer = setInterval(poll, 3_000);
    return () => { active = false; clearInterval(timer); };
  }, [api, enabled, path, storeId]);

  const capture = transactionId => {
    captured.current = enabled && tags.length ? {storeId, transactionId, tags} : null;
  };

  const paymentCompleted = (transactionId, saleId) => {
    const snapshot = captured.current;
    if (!saleId || !snapshot || snapshot.storeId !== storeId || snapshot.transactionId !== transactionId) return;
    captured.current = null;
    api(`${path}/sales/${encodeURIComponent(saleId)}/tags`, {
      method: "POST",
      body: JSON.stringify({clientTransactionId: transactionId, epcs: snapshot.tags}),
    }).then(() => setNotice("Οι ετικέτες RFID συνδέθηκαν με την εξοφλημένη πώληση."))
      .catch(() => setNotice(`Οι ετικέτες RFID δεν συνδέθηκαν. Ελέγξτε την πώληση ${saleId} πριν την έξοδο.`));
  };

  return {
    enabled, tags, setTags, capture, paymentCompleted, notice,
    lastAlert: lastAlert?.storeId === storeId ? lastAlert : null,
    dismissAlert: () => setLastAlert(null),
    clear: () => { captured.current = null; setTags([]); },
  };
}

export default function PosRfidExit({rfid, busy, hasItems}) {
  const [epcInput, setEpcInput] = useState("");
  const [error, setError] = useState("");
  if (!rfid.enabled) return null;

  function addTag(event) {
    event.preventDefault();
    const epc = epcInput.trim().toUpperCase();
    if (!epcPattern.test(epc)) return setError("Σκάναρε έγκυρη ετικέτα RFID.");
    if (rfid.tags.length >= 100) return setError("Έχουν καταχωριστεί ήδη 100 ετικέτες.");
    rfid.setTags(tags => tags.includes(epc) ? tags : [...tags, epc]);
    setEpcInput("");
    setError("");
  }

  return <section aria-label="Έλεγχος RFID">
    {rfid.lastAlert && <div role="alert">
      <strong>Έλεγχος εξόδου RFID</strong> · {rfid.lastAlert.productName} · {rfid.lastAlert.exitName} · {rfid.lastAlert.epc}
      <button type="button" onClick={rfid.dismissAlert}>Κλείσιμο ειδοποίησης</button>
    </div>}
    <details>
      <summary>Ετικέτες RFID καλαθιού ({rfid.tags.length})</summary>
      <form onSubmit={addTag}>
        <label>Κωδικός ετικέτας RFID <input value={epcInput} onChange={event => setEpcInput(event.target.value)} disabled={busy || !hasItems} /></label>
        <button type="submit" disabled={busy || !hasItems}>Προσθήκη</button>
      </form>
      {rfid.tags.map(epc => <button type="button" key={epc} disabled={busy} onClick={() => rfid.setTags(tags => tags.filter(value => value !== epc))}>
        Αφαίρεση {epc}
      </button>)}
      {error && <p role="alert">{error}</p>}
    </details>
    {rfid.notice && <p role="status">{rfid.notice}</p>}
  </section>;
}
