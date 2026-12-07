import React, {useState} from "react";

const addressFields = [
  ["street", "Οδός", 150], ["number", "Αριθμός", 20],
  ["postalCode", "Ταχυδρομικός κώδικας", 5], ["city", "Πόλη", 150]
];

function AddressFields({prefix, title}) {
  return <fieldset>
    <legend>{title}</legend>
    <div className="dispatch-fields">
      {addressFields.map(([name, label, maxLength]) =>
        <label key={name}>{label}
          <input name={`${prefix}.${name}`} maxLength={maxLength} required
            inputMode={name === "postalCode" ? "numeric" : undefined}
            pattern={name === "postalCode" ? "[0-9]{5}" : undefined}/>
        </label>
      )}
    </div>
  </fieldset>;
}

export default function MyDataDispatchDraftPreview({api, storeId, noteId}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);

  async function submit(event) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const address = prefix => Object.fromEntries(addressFields.map(([name]) =>
      [name, data.get(`${prefix}.${name}`)]
    ));
    const dispatchTime = data.get("dispatchTime");
    setPreview(null);
    setError("");
    setBusy(true);
    try {
      setPreview(await api(`/api/logistics/dispatch-notes/${encodeURIComponent(noteId)}/mydata-preview`, {
        method: "POST",
        body: JSON.stringify({
          storeId,
          supplierReturn: data.get("supplierReturn") === "on",
          series: data.get("series"),
          aa: data.get("aa"),
          issuerBranch: Number(data.get("issuerBranch")),
          recipientBranch: Number(data.get("recipientBranch")),
          issueDate: data.get("issueDate"),
          dispatchDate: data.get("dispatchDate"),
          dispatchTime: dispatchTime.length === 5 ? `${dispatchTime}:00` : dispatchTime,
          vehicleNumber: data.get("vehicleNumber"),
          loadingAddress: address("loading"),
          deliveryAddress: address("delivery")
        })
      }));
    } catch (reason) {
      setError(reason.message);
    } finally {
      setBusy(false);
    }
  }

  return <details>
    <summary>Προεπισκόπηση επιστροφής για myDATA (9.3)</summary>
    <form className="dispatch-form" onSubmit={submit}
      onChange={() => {setError(""); setPreview(null);}}>
      <fieldset disabled={busy}>
        <legend>Στοιχεία διακίνησης</legend>
        <div className="dispatch-fields">
          <label>Σειρά<input name="series" maxLength={50} required/></label>
          <label>Αύξων αριθμός<input name="aa" inputMode="numeric" pattern="[0-9]{1,50}" required/></label>
          <label>Εγκατάσταση εκδότη<input type="number" name="issuerBranch" min="0" max="2147483647" required/></label>
          <label>Εγκατάσταση παραλήπτη<input type="number" name="recipientBranch" min="0" max="2147483647" required/></label>
          <label>Ημερομηνία έκδοσης<input type="date" name="issueDate" required/></label>
          <label>Ημερομηνία διακίνησης<input type="date" name="dispatchDate" required/></label>
          <label>Ώρα διακίνησης<input type="time" name="dispatchTime" step="1" required/></label>
          <label>Μεταφορικό μέσο<input name="vehicleNumber" maxLength={150} required/></label>
        </div>
        <AddressFields prefix="loading" title="Διεύθυνση φόρτωσης"/>
        <AddressFields prefix="delivery" title="Διεύθυνση παράδοσης"/>
        <label><input type="checkbox" name="supplierReturn" required/> Επιβεβαιώνω ότι πρόκειται για επιστροφή σε προμηθευτή.</label>
        <button type="submit">{busy ? "Έλεγχος στοιχείων…" : "Έλεγχος πρόχειρου"}</button>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {preview?.status === "DRAFT_PREVIEW" && <div role="status">
        <p>Πρόχειρο προς έλεγχο · {preview.prepared.series} / {preview.prepared.aa} · {preview.prepared.lines.length} γραμμές.</p>
        <p>Τα στοιχεία δεν αποθηκεύτηκαν. Δεν έγινε διαβίβαση στην ΑΑΔΕ.</p>
      </div>}
    </form>
  </details>;
}
