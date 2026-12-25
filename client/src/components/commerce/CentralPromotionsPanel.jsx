import React, { useEffect, useId, useRef, useState } from "react";
import { greeceDateTimeToIso } from "../../../../shared/greece-time.mjs";

import "./central-promotions.css";

const endpoint = "/api/central-promotions";
const workbookTemplate = "MyWorkStation_Protypo_Kentrikon_Prosforon.xlsx";
const money = new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" });

export default function CentralPromotionsLauncher({ api }) {
  const dialog = useRef(null);
  const titleId = useId();
  const [opened, setOpened] = useState(false);

  function openPromotions() {
    dialog.current.showModal();
    setOpened(true);
  }

  return <>
    <button className="primary" type="button" aria-haspopup="dialog" onClick={openPromotions}>
      Κεντρικές προσφορές
    </button>
    <dialog ref={dialog} className="central-promotions-dialog" aria-labelledby={titleId}>
      <header className="central-promotions-header">
        <h2 id={titleId}>Κεντρικές προσφορές</h2>
        <button type="button" onClick={() => dialog.current.close()}>Κλείσιμο</button>
      </header>
      {opened && <CentralPromotionsPanel api={api} />}
    </dialog>
  </>;
}

function workbookBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Το Excel δεν διαβάστηκε."));
    reader.readAsDataURL(file);
  });
}

function WorkbookPreview({ preview, published = false }) {
  return <section aria-label="Αποτέλεσμα ελέγχου Excel">
    <p role="status">{published ? "Δημοσιεύτηκαν" : "Έτοιμες για δημοσίευση"} {preview.ready} προσφορές. Ήδη καταχωρισμένες {preview.items.filter(item => ["EXISTING", "KEPT"].includes(item.status)).length}. Χωρίς ενεργό είδος {preview.items.filter(item => item.status === "MISSING").length}.</p>
    {preview.problems.length > 0 && <ul role="alert">
      {preview.problems.map(problem => <li key={problem}>{problem}</li>)}
    </ul>}
    <div className="central-promotions-preview">
      <table>
        <thead><tr><th>Γραμμή / Barcode</th><th>Κατάστημα</th><th>Είδος</th><th>Προσφορά</th><th>Κατάσταση</th></tr></thead>
        <tbody>
          {preview.items.map(item => <tr key={`${item.line}:${item.storeId}`}>
            <td>{item.line} · {item.barcode}</td>
            <td>{item.storeName}</td>
            <td>{item.productName || "Δεν βρέθηκε ενεργό είδος"}</td>
            <td>{item.status === "READY" && item.price !== null
              ? `${item.offer} · ${money.format(item.retail)} → ${money.format(item.price)}`
              : item.offer}</td>
            <td>{{ READY: published ? "Δημοσιεύτηκε" : "Έτοιμη", EXISTING: "Υπάρχει ήδη", KEPT: "Διατηρείται το αρχικό διάστημα", CONFLICT: "Διαφορετική προσφορά", MISSING: "Παράλειψη" }[item.status]}
              {item.status === "KEPT" && <div>
                {new Date(item.validFrom).toLocaleString("el-GR", { timeZone: "Europe/Athens", hourCycle: "h23" })} έως {item.validUntil
                  ? new Date(item.validUntil).toLocaleString("el-GR", { timeZone: "Europe/Athens", hourCycle: "h23" })
                  : "χωρίς λήξη"}
              </div>}
            </td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </section>;
}

function CentralPromotionsPanel({ api }) {
  const [stores, setStores] = useState([]);
  const [excel, setExcel] = useState(false);
  const [preview, setPreview] = useState(null);
  const [excelReceipt, setExcelReceipt] = useState(null);
  const [source, setSource] = useState("");
  const [selectedStores, setSelectedStores] = useState([]);
  const [allStores, setAllStores] = useState(true);
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState([]);
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const searchVersion = useRef(0);
  const publishing = useRef(false);

  useEffect(() => {
    let live = true;
    api(`${endpoint}/stores`).then(({ stores: rows }) => {
      if (!live) return;
      setStores(rows);
      setSource(rows[0]?.id || "");
    }).catch(err => { if (live) setError(err.message); });
    return () => { live = false; searchVersion.current++; };
  }, [api]);

  function selectSource(id) {
    searchVersion.current++;
    setSource(id);
    setProducts([]);
    setSelectedProducts([]);
    setResult(null);
  }

  async function search() {
    const version = ++searchVersion.current;
    setError("");
    try {
      const { products: rows } = await api(`${endpoint}/products?${new URLSearchParams({ sourceStoreId: source, q: query.trim() })}`);
      if (version === searchVersion.current) setProducts(rows);
    } catch (err) {
      if (version === searchVersion.current) setError(err.message);
    }
  }

  async function submitWorkbook(event) {
    event.preventDefault();
    if (publishing.current) return;
    const commit = event.nativeEvent.submitter?.value === "publish";
    const form = new FormData(event.currentTarget);
    const file = form.get("workbook");
    setError("");
    setExcelReceipt(null);
    if (!file?.size || file.size > 1024 * 1024) {
      setError("Επίλεξε αρχείο Excel έως 1 MB.");
      return;
    }
    publishing.current = true;
    setBusy(true);
    try {
      const result = await api(`${endpoint}/workbook/${commit ? "publish" : "preview"}`, {
        method: "POST",
        body: JSON.stringify({
          ...promotionTargets(form),
          keepOverlaps: form.has("keepOverlaps"),
          base64: await workbookBase64(file),
          ...(commit ? { snapshot: preview?.snapshot } : {}),
        }),
      });
      if (commit) {
        setExcelReceipt({ ...result, preview });
        setPreview(null);
      } else {
        setPreview(result);
      }
    } catch (err) {
      setPreview(null);
      setError(err.message);
    } finally { publishing.current = false; setBusy(false); }
  }

  function promotionTargets(form) {
    return {
      allStores,
      storeIds: allStores ? [] : selectedStores,
      generations: Object.fromEntries(stores.map(store => [store.id, store.generation])),
      validFrom: greeceDateTimeToIso(form.get("from")),
      validUntil: greeceDateTimeToIso(form.get("until")),
    };
  }

  async function publish(event) {
    event.preventDefault();
    if (publishing.current) return;
    const form = new FormData(event.currentTarget);
    const offerMode = form.get("mode");
    setError("");
    setResult(null);
    publishing.current = true;
    setBusy(true);
    try {
      const receipt = await api(endpoint, {
        method: "POST",
        body: JSON.stringify({
          sourceStoreId: source,
          productIds: selectedProducts.map(product => product.id),
          ...promotionTargets(form),
          offerMode,
          [offerMode === "DISCOUNT_PERCENT" ? "discountPercent" : "discountAmount"]: Number(form.get("discount")),
        }),
      });
      setResult(receipt);
      setSelectedProducts([]);
    } catch (err) { setError(err.message); }
    finally { publishing.current = false; setBusy(false); }
  }

  const targetCount = allStores ? stores.length : selectedStores.length;

  return <section className="central-promotions-content">
    {error && <p role="alert">{error}</p>}
    {stores.length > 0 && <>
      <div className="central-promotions-modes" aria-label="Τρόπος καταχώρισης">
        <button type="button" disabled={busy} aria-pressed={!excel} onClick={() => { setExcel(false); setPreview(null); setError(""); }}>Μεμονωμένη καταχώριση</button>
        <button type="button" disabled={busy} aria-pressed={excel} onClick={() => { setExcel(true); setPreview(null); setError(""); }}>Εισαγωγή Excel</button>
      </div>
      {!excel && <>
        <form className="op-form" onSubmit={event => { event.preventDefault(); void search(); }}>
          <label>Κατάστημα επιλογής προϊόντων
            <select value={source} disabled={busy} onChange={event => selectSource(event.target.value)}>
              {stores.map(store => <option key={store.id} value={store.id}>{store.name} · {store.companyName}</option>)}
            </select>
          </label>
          <label>Προϊόν ή barcode
            <input value={query} minLength={2} maxLength={120} required onChange={event => setQuery(event.target.value)} />
          </label>
          <button disabled={busy}>Αναζήτηση</button>
        </form>
        {products.length > 0 && <fieldset disabled={busy}>
          <legend>Προϊόντα προσφοράς</legend>
          {products.map(product => <label className="check" key={product.id}>
            <input type="checkbox" checked={selectedProducts.some(row => row.id === product.id)}
              onChange={event => {
                const checked = event.target.checked;
                setSelectedProducts(rows => checked ? [...rows, product] : rows.filter(row => row.id !== product.id));
              }} />
            {product.name}{product.sku ? ` · ${product.sku}` : ""}
          </label>)}
        </fieldset>}
        {selectedProducts.length > 0 && <ul>
          {selectedProducts.map(product => <li key={product.id}>{product.name}{" "}
            <button type="button" disabled={busy} onClick={() => setSelectedProducts(rows => rows.filter(row => row.id !== product.id))}>Αφαίρεση</button>
          </li>)}
        </ul>}
      </>}
      <form className="op-form" onChange={() => { if (excel) setPreview(null); }} onSubmit={excel ? submitWorkbook : publish}>
        {excel && <>
          <a href={`/downloads/${workbookTemplate}`} download={workbookTemplate}>Λήψη προτύπου Excel</a>
          <label>Αρχείο Excel για εισαγωγή
            <input name="workbook" type="file" accept=".xlsx,.xls" disabled={busy} required />
          </label>
          <p>Στο πρώτο φύλλο βάλε τις στήλες <b>Barcode</b> και <b>Προσφορά</b>. Παραδείγματα προσφοράς: <b>−0,50</b>, <b>−30%</b>, <b>1+1</b>, <b>2+1</b>. Βάλε το barcode ως κείμενο για να διατηρούνται τα αρχικά μηδενικά.</p>
        </>}
        <fieldset disabled={busy}>
          <legend>Καταστήματα προσφοράς</legend>
          <label className="check"><input type="radio" name="targets" checked={allStores} onChange={() => setAllStores(true)} /> Όλα τα διαθέσιμα</label>
          <label className="check"><input type="radio" name="targets" checked={!allStores} onChange={() => setAllStores(false)} /> Επιλεγμένα καταστήματα</label>
          {stores.map(store => <label className="check" key={store.id}>
            <input type="checkbox" checked={allStores || selectedStores.includes(store.id)} disabled={allStores}
              onChange={event => {
                const checked = event.target.checked;
                setSelectedStores(rows => checked ? [...rows, store.id] : rows.filter(id => id !== store.id));
              }} />
            {store.name} · {store.companyName}
          </label>)}
        </fieldset>
        {!excel && <>
          <label>Τύπος έκπτωσης
            <select name="mode">
              <option value="DISCOUNT_PERCENT">Ποσοστό (%)</option>
              <option value="DISCOUNT_AMOUNT">Ποσό (€)</option>
            </select>
          </label>
          <label>Έκπτωση <input name="discount" type="number" min="0.01" step="0.01" required /></label>
        </>}
        <label>Από <input name="from" type="datetime-local" required disabled={busy} /></label>
        <label>Έως <input name="until" type="datetime-local" required disabled={busy} /></label>
        <p>Η τιμή υπολογίζεται από τη λιανική κάθε καταστήματος και στρογγυλοποιείται στο πλησιέστερο 0,10 €.</p>
        {excel ? <>
          <label className="check"><input type="checkbox" name="keepOverlaps" disabled={busy} />
            Διατήρηση της ίδιας προσφοράς με διαφορετικές ώρες ή ημερομηνίες που επικαλύπτονται, χωρίς αλλαγή της διάρκειάς της
          </label>
          <button type="submit" value="preview" disabled={busy || !targetCount}>Προεπισκόπηση Excel</button>
          {preview && <WorkbookPreview preview={preview} />}
          {preview && <button className="primary" type="submit" value="publish"
            disabled={busy || !preview.ready || preview.problems.length > 0}>Δημοσίευση προσφορών Excel</button>}
        </> : <button className="primary" disabled={busy || !selectedProducts.length || !targetCount}>
          {busy ? "Δημοσίευση…" : `Δημοσίευση σε ${targetCount} καταστήματα`}
        </button>}
      </form>
    </>}
    {excel && excelReceipt && <><p role="status">Δημοσιεύτηκαν {excelReceipt.published} προσφορές σε {excelReceipt.storeCount} καταστήματα.</p><WorkbookPreview preview={excelReceipt.preview} published /></>}
    {!excel && result && <div role="status">
      <p>Δημοσιεύτηκαν {result.productCount} προϊόντα σε {result.storeIds.length} καταστήματα.</p>
      {result.productCount === 1 && <ul>
        {result.prices.map(row => <li key={row.storeId}>{stores.find(store => store.id === row.storeId)?.name}
          {" · "}{money.format(row.retail)} → {money.format(row.price)}</li>)}
      </ul>}
    </div>}
  </section>;
}
