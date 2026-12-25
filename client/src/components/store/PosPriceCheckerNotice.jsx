import React, {useEffect, useId, useRef, useState} from "react";
import "./pos-price-checker-notice.css";

const categories = [
  ["reprint", "Καρτελάκια για επανεκτύπωση"],
  ["placement", "Επιβεβαίωση τοποθέτησης"],
  ["review", "Τιμές ραφιού προς έλεγχο"],
  ["catalog", "Αλλαγές χωρίς καταγραφή ραφιού"],
  ["fridges", "Κατάλογοι ψυγείου για ανανέωση"],
  ["fridgeReview", "Κατάλογοι ψυγείου προς έλεγχο"]
];

// Most stores do not use the Price Checker. After a refusal ask again rarely;
// reopening the POS checks at once.
const DENIED_RETRY_MS = 30 * 60000;

export default function PosPriceCheckerNotice({api, storeId}) {
  const [notice, setNotice] = useState(null);
  const panelId = useId();
  const panel = useRef(null);
  const [open, setOpen] = useState(false);
  const visible = Boolean(notice);

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const sync = () => setOpen(element.matches(":popover-open"));
    element.addEventListener("toggle", sync);
    return () => element.removeEventListener("toggle", sync);
  }, [visible]);

  useEffect(() => {
    let active = true;
    let loading = false;
    let deniedUntil = 0;
    const refresh = async () => {
      if (loading || document.hidden || !navigator.onLine || Date.now() < deniedUntil) return;
      loading = true;
      try {
        const data = await api(`/api/price-checker/stores/${encodeURIComponent(storeId)}/pos-alerts`, {timeoutMs: 10000});
        if (active && navigator.onLine && data.storeId === storeId) setNotice({data});
      } catch (error) {
        if (!active) return;
        if ([401, 403, 404].includes(error.status)) {
          if (error.status !== 401) deniedUntil = Date.now() + DENIED_RETRY_MS;
          setNotice(null);
          setOpen(false);
        } else unavailable();
      } finally {
        loading = false;
      }
    };
    const unavailable = () => setNotice(previous => previous ? {unavailable: true} : null);
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", unavailable);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", unavailable);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [api, storeId]);

  if (!notice) return null;
  const {data} = notice;
  const pending = data ? categories.reduce((sum, [key]) => sum + data[key], 0) : 0;
  const countReady = Boolean(data && (pending > 0 || data.catalogReady));
  const badge = countReady ? `${pending}${data.catalogHasMore ? "+" : ""}` : "—";
  const badgeLabel = countReady ? `${badge} εκκρεμότητες` : data ? "Έλεγχος σε εξέλιξη" : "Μη διαθέσιμο";

  return <div className="pos-price-checker">
    <button type="button" className={pending ? "pos-price-checker-pending" : undefined}
      aria-expanded={open} aria-controls={panelId} onClick={event => {
        const {left, bottom} = event.currentTarget.getBoundingClientRect();
        panel.current.style.setProperty("--pos-price-checker-x", `${left}px`);
        panel.current.style.setProperty("--pos-price-checker-y", `${bottom + 5}px`);
        panel.current.togglePopover();
      }}>
      Price Checker <span aria-label={badgeLabel}>{badge}</span>
    </button>
    <div id={panelId} ref={panel} popover="auto" className="pos-price-checker-panel">
      <b>Έλεγχος τιμών καταστήματος</b>
      {data && pending > 0 && <dl>
        {categories.filter(([key]) => data[key] > 0).map(([key, label]) =>
          <React.Fragment key={key}>
            <dt>{label}</dt>
            <dd>{data[key]}{key === "catalog" && data.catalogHasMore ? "+" : ""}</dd>
          </React.Fragment>
        )}
      </dl>}
      {data && pending === 0 && data.catalogReady && <p>Δεν υπάρχουν εκκρεμότητες.</p>}
      {data && !data.catalogReady && <p>Αναμένεται ο πρώτος πλήρης έλεγχος καταλόγου.</p>}
      {notice.unavailable && <p>Ο έλεγχος τιμών δεν είναι προσωρινά διαθέσιμος.</p>}
    </div>
  </div>;
}
