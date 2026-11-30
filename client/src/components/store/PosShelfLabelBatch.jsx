import React, {useEffect, useRef, useState} from "react";
import {barcodeCartProduct} from "../../utils/pos-scanner.js";
import {isValidEan13, writeEan13LabelBatch} from "../../utils/ean13-label.js";

export default function PosShelfLabelBatch({api, storeId, scanCatalog, audit, onClose}) {
  const dialog = useRef(null);
  const pending = useRef(null);
  const [rows, setRows] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current.showModal();
    return () => pending.current?.close();
  }, []);

  function addScan(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.barcode;
    const barcode = input.value.trim();
    input.select();
    if (!barcode || busy) return;
    if (rows.length >= 50) return setError("Η λίστα έχει ήδη 50 ετικέτες.");
    const product = scanCatalog.exact(barcode, {complete:true});
    if (!product) return setError("Ο κωδικός δεν αντιστοιχεί σε ένα είδος του καταστήματος.");
    if (!isValidEan13(barcode)) return setError(`Το «${product.name}» χρειάζεται έγκυρο EAN-13 για αυτή την ετικέτα.`);
    const row = barcodeCartProduct(product, barcode);
    setRows(current => [...current, {
      barcode, productId:product.id, productName:product.name, sku:product.sku,
      price:row.salePrice,
    }]);
    input.value = "";
    setError("");
  }

  async function printBatch() {
    if (!rows.length || pending.current) return;
    const popup = window.open("", "_blank", "width=620,height=640");
    if (!popup) return setError("Ο browser μπλόκαρε την προεπισκόπηση.");
    pending.current = popup;
    setBusy(true);
    setError("");
    try {
      const config = await api(`/api/store-pos/stores/${encodeURIComponent(storeId)}/label-settings`);
      if (pending.current !== popup || popup.closed) return;
      writeEan13LabelBatch(popup, rows, config.settings, {printWhenReady:true});
      for (const {barcode, productId, productName, sku} of rows) {
        void audit("LABEL_PREVIEW_OPENED", {barcode, productId, productName, sku:sku || null, source:"BATCH"});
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
    {error && <p role="alert">{error}</p>}
    <p role="status">{rows.length} / 50 ετικέτες</p>
    <ol style={{maxHeight:"35vh", overflowY:"auto"}}>
      {rows.map((row, index) => <li key={index}>
        {row.productName} · {Number(row.price).toLocaleString("el-GR", {style:"currency", currency:"EUR"})}{" "}
        <button type="button" disabled={busy} onClick={() => setRows(current => current.filter((_, position) => position !== index))} aria-label={`Αφαίρεση ετικέτας ${index + 1}`}>Αφαίρεση</button>
      </li>)}
    </ol>
    <button type="button" onClick={onClose}>Κλείσιμο</button>{" "}
    <button type="button" disabled={busy || !rows.length} onClick={printBatch}>Εκτύπωση όλων</button>
  </dialog>;
}
