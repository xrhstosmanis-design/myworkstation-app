import {isShelfLabelBarcode} from "../../../../shared/shelf-label-barcode.mjs";
import React, {useEffect, useRef, useState} from "react";
import {barcodeCartProduct} from "../../utils/pos-scanner.js";
import {writeEan13LabelBatch} from "../../utils/ean13-label.js";
import {writePromoTagBatch, promoTagPeriod} from "../../utils/promo-tag.js";

export default function PosShelfLabelBatch({api, storeId, scanCatalog, lookupLabel, loadConfig, audit, onClose}) {
  const dialog = useRef(null);
  const pending = useRef(null);
  const scanQueue = useRef(Promise.resolve());
  const scope = useRef(0);
  const [waiting, setWaiting] = useState(0);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Εκκρεμείς ετικέτες (νέα είδη / αλλαγές τιμών) και επιβεβαίωση εκτύπωσης (21/12/2026).
  const [pendingLabels, setPendingLabels] = useState(null);
  const [printedAsk, setPrintedAsk] = useState(false);
  const [note, setNote] = useState("");
  const pendingUrl = `/api/shelf-labels/stores/${encodeURIComponent(storeId)}`;
  async function loadPending() {
    try {
      const state = await api(`${pendingUrl}/pending`);
      setPendingLabels(state?.tracking ? state : null);
    } catch {setPendingLabels(null);}
  }
  useEffect(() => {void loadPending();}, [storeId]);
  // 27/12/2026: ταμπελάκια προσφορών (ενεργές + όσες ξεκινούν τις επόμενες 14 ημέρες).
  const [promo, setPromo] = useState(null);
  async function loadPromotions() {
    setBusy(true); setError("");
    try {
      const data = await api(`${pendingUrl}/promotions`);
      setPromo({tags: data?.tags || [], settings: data?.settings, chosen: new Set((data?.tags || []).slice(0, 50).map(tag => tag.promotionId))});
      if (!data?.tags?.length) setNote("Δεν υπάρχουν ενεργές ή επόμενες προσφορές σε αυτό το κατάστημα.");
    } catch (err) {setError(err.message);} finally {setBusy(false);}
  }
  function printPromotions() {
    const tags = (promo?.tags || []).filter(tag => promo.chosen.has(tag.promotionId));
    if (!tags.length) return setError("Διάλεξε τουλάχιστον ένα ταμπελάκι.");
    if (tags.length > 50) return setError("Έως 50 ταμπελάκια ανά εκτύπωση.");
    const popup = window.open("", "_blank", "width=620,height=640");
    if (!popup) return setError("Ο browser μπλόκαρε την προεπισκόπηση.");
    try {writePromoTagBatch(popup, tags, promo.settings, {printWhenReady: true});} catch (err) {popup.close(); setError(err.message);}
  }
  function addPending() {
    const room = 50 - rows.length;
    const have = new Set(rows.map(row => row.barcode));
    const extra = (pendingLabels?.pending || []).filter(row => !have.has(row.barcode) && isShelfLabelBarcode(row.barcode)).slice(0, Math.max(0, room))
      .map(row => ({barcode: row.barcode, productId: row.productId, productName: row.productName, sku: row.sku, price: row.price, reason: row.reason}));
    if (!extra.length) return setError(room <= 0 ? "Η λίστα έχει ήδη 50 ετικέτες." : "Δεν υπάρχουν άλλες εκκρεμείς ετικέτες.");
    setError("");
    setRows(current => [...current, ...extra]);
  }
  async function markPrinted() {
    setBusy(true); setError("");
    try {
      const items = rows.map(row => ({barcode: row.barcode, cents: Math.round(Number(row.price) * 100)})).filter(row => row.cents > 0);
      const result = await api(`${pendingUrl}/printed`, {method: "POST", body: JSON.stringify({items, source: "POS"})});
      setNote(`Σημειώθηκαν ${result.marked} ετικέτες ως τυπωμένες.${result.stale?.length ? ` ${result.stale.length} άλλαξαν τιμή στο μεταξύ και μένουν σε εκκρεμότητα.` : ""}`);
      setPrintedAsk(false); setRows([]);
      await loadPending();
    } catch (err) {setError(err.message);} finally {setBusy(false);}
  }

  useEffect(() => {
    dialog.current.showModal();
    return () => {scope.current++; pending.current?.close();};
  }, []);

  function addScan(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.barcode;
    const barcode = input.value.trim();
    input.select();
    if (!barcode || busy) return;
    if (rows.length + waiting >= 50) return setError("Η λίστα έχει ήδη 50 ετικέτες.");
    if (lookupLabel) {
      if (!isShelfLabelBarcode(barcode)) return setError("Σκάναρε έγκυρο EAN-13, EAN-8, UPC-A ή UPC-E.");
      input.value = "";
      setError("");
      setWaiting(count => count + 1);
      const currentScope = scope.current;
      scanQueue.current = scanQueue.current.then(async () => {
        if (scope.current !== currentScope) return;
        try {
          const label = await lookupLabel(barcode);
          if (label?.barcode !== barcode) throw Error("Δεν επιβεβαιώθηκε το είδος της ετικέτας.");
          if (scope.current === currentScope) setRows(current => [...current, label]);
        } catch (err) {
          if (scope.current === currentScope) setError(`${barcode} · ${err.message}`);
        } finally {
          if (scope.current === currentScope) setWaiting(count => count - 1);
        }
      });
      return;
    }
    const product = scanCatalog.exact(barcode, {complete:true});
    if (!product) return setError("Ο κωδικός δεν αντιστοιχεί σε ένα είδος του καταστήματος.");
    if (!isShelfLabelBarcode(barcode)) return setError(`Το «${product.name}» χρειάζεται έγκυρο barcode για αυτή την ετικέτα.`);
    const row = barcodeCartProduct(product, barcode);
    setRows(current => [...current, {
      barcode, productId:product.id, productName:product.name, sku:product.sku,
      price:row.salePrice,
    }]);
    input.value = "";
    setError("");
  }

  async function printBatch() {
    if (!rows.length || waiting || pending.current) return;
    const popup = window.open("", "_blank", "width=620,height=640");
    if (!popup) return setError("Ο browser μπλόκαρε την προεπισκόπηση.");
    pending.current = popup;
    setBusy(true);
    setError("");
    try {
      const config = loadConfig ? await loadConfig() : await api(`/api/store-pos/stores/${encodeURIComponent(storeId)}/label-settings`);
      if (pending.current !== popup || popup.closed) return;
      writeEan13LabelBatch(popup, rows, config.settings, {printWhenReady:true});
      if (pendingLabels) setPrintedAsk(true);
      for (const {barcode, productId, productName, sku} of rows) {
        void audit?.("LABEL_PREVIEW_OPENED", {barcode, productId, productName, sku:sku || null, source:"BATCH"});
      }
    } catch (err) {
      popup.close();
      if (pending.current === popup) setError(err.message);
    } finally {
      if (pending.current === popup) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return <dialog ref={dialog} aria-labelledby="shelf-label-batch-title" aria-modal="true" onCancel={onClose} style={{width:"min(520px, 90vw)"}}>
    <h2 id="shelf-label-batch-title">Ετικέτες προϊόντων</h2>
    <form onSubmit={addScan}>
      <label>Σάρωση barcode <input autoFocus name="barcode" inputMode="numeric" autoComplete="off" disabled={busy}/></label>
      <button type="submit" disabled={busy}>Προσθήκη</button>
    </form>
    {pendingLabels && <p>
      <b>Εκκρεμείς ετικέτες: {pendingLabels.total}</b> (νέα είδη / αλλαγές τιμών){" "}
      <button type="button" disabled={busy || !pendingLabels.total} onClick={addPending}>Πρόσθεσε τις εκκρεμείς</button>
      {pendingLabels.withoutBarcode?.length > 0 && <small> · {pendingLabels.withoutBarcode.length} χωρίς barcode (χρειάζονται barcode)</small>}
      {pendingLabels.invalidBarcode?.length > 0 && <small> · {pendingLabels.invalidBarcode.length} με μη έγκυρο barcode (χρειάζονται EAN/UPC)</small>}
    </p>}
    <p><button type="button" disabled={busy} onClick={loadPromotions}>Ταμπελάκια προσφορών</button></p>
    {promo?.tags?.length > 0 && <fieldset>
      <legend>Ταμπελάκια προσφορών ({promo.chosen.size} / {promo.tags.length})</legend>
      <ol style={{maxHeight:"25vh", overflowY:"auto"}}>
        {promo.tags.map(tag => <li key={tag.promotionId}><label>
          <input type="checkbox" checked={promo.chosen.has(tag.promotionId)} onChange={event => setPromo(current => {const chosen = new Set(current.chosen); event.target.checked ? chosen.add(tag.promotionId) : chosen.delete(tag.promotionId); return {...current, chosen};})}/>{" "}
          {tag.productName} · {tag.badge}{tag.offerPrice != null ? ` · ${Number(tag.offerPrice).toLocaleString("el-GR", {style:"currency", currency:"EUR"})}` : ""} · {promoTagPeriod(tag)}
        </label></li>)}
      </ol>
      <button type="button" disabled={busy || !promo.chosen.size} onClick={printPromotions}>Εκτύπωση ταμπελακιών</button>
    </fieldset>}
    {printedAsk && <p role="status">Τυπώθηκαν σωστά οι ετικέτες;{" "}
      <button type="button" disabled={busy} onClick={markPrinted}>Ναι, σημείωσέ τες ως τυπωμένες</button>{" "}
      <button type="button" disabled={busy} onClick={() => setPrintedAsk(false)}>Όχι</button></p>}
    {note && <p role="status">{note}</p>}
    {error && <p role="alert">{error}</p>}
    <p role="status">{rows.length} / 50 ετικέτες{waiting > 0 && ` · αναζήτηση ${waiting} κωδικών`}</p>
    <ol style={{maxHeight:"35vh", overflowY:"auto"}}>
      {rows.map((row, index) => <li key={index}>
        {row.productName} · {Number(row.price).toLocaleString("el-GR", {style:"currency", currency:"EUR"})}{row.reason ? (row.reason === "NEW_PRODUCT" ? " · νέο" : " · νέα τιμή") : ""}{" "}
        <button type="button" disabled={busy} onClick={() => setRows(current => current.filter((_, position) => position !== index))} aria-label={`Αφαίρεση ετικέτας ${index + 1}`}>Αφαίρεση</button>
      </li>)}
    </ol>
    <button type="button" onClick={onClose}>Κλείσιμο</button>{" "}
    <button type="button" disabled={busy || waiting > 0 || !rows.length} onClick={printBatch}>Εκτύπωση όλων</button>
  </dialog>;
}
