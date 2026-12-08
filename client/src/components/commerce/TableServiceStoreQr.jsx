import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

export default function TableServiceStoreQr({ store }) {
  const url = new URL(`/store/${encodeURIComponent(store.id)}`, window.location.origin).href;
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || image || failed) return;
    let active = true;
    QRCode.toDataURL(url, { width: 640, margin: 4, errorCorrectionLevel: "M" })
      .then(data => { if (active) setImage(data); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [open, image, failed, url]);

  return (
    <details className="table-config-panel table-service-store-qr" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>QR παραγγελιοληψίας κινητού</summary>
      {open && <div>
        <strong>{store.name}</strong>
        <p>Σκάναρε με την κάμερα του κινητού. Μπες με το προσωπικό σου PIN και πάτησε «Άνοιγμα παραγγελιοληψίας κινητού».</p>
        {image && <img src={image} alt={`QR Store Mode για το κατάστημα ${store.name}`} width="224" height="224" />}
        {!image && <p role="status">{failed ? "Το QR δεν δημιουργήθηκε. Χρησιμοποίησε τον σύνδεσμο καταστήματος." : "Δημιουργία QR…"}</p>}
        <div className="table-service-store-qr-links">
          <a href={url} target="_blank" rel="noopener noreferrer">Άνοιγμα Store Mode</a>
          {image && <a href={image} download="myworkstation-store-qr.png">Λήψη QR</a>}
        </div>
      </div>}
    </details>
  );
}
