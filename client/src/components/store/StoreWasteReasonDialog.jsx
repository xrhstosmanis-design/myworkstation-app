import React from "react";
import PosDialogFrame from "./PosDialogFrame.jsx";

export const WASTE_REASONS=Object.freeze(["Λήξη","Φθορά","Λάθος παρασκευή"]);

export default function StoreWasteReasonDialog({busy=false,onChoose,onCancel}) {
  return <div className="category-product-overlay"><PosDialogFrame className="pos-standard-modal" label="Αιτία φύρας" closeDisabled={busy} onClose={onCancel}>
    <h2>Αιτία φύρας</h2>
    <p>Επίλεξε την αιτία. Τα είδη θα καταχωριστούν ως φύρα χωρίς εκτύπωση απόδειξης.</p>
    <div className="pos-payment-types">{WASTE_REASONS.map(reason=><button type="button" key={reason} disabled={busy} onClick={()=>onChoose(reason)}>{reason}</button>)}</div>
    <button type="button" disabled={busy} onClick={onCancel}>Επιστροφή στο καλάθι</button>
  </PosDialogFrame></div>;
}
