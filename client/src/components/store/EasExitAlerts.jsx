import React, {useEffect, useState} from "react";
import "./eas-exit-alarms.css";

const resolutions = {
  PAID_TAG_ACTIVE: "Ενεργή ετικέτα σε πληρωμένο προϊόν",
  CHECKED_NO_FINDING: "Ελέγχθηκε χωρίς εύρημα",
  NEEDS_REVIEW: "Χρειάζεται έλεγχο",
};

const alarmTime = value => new Intl.DateTimeFormat("el-GR", {
  dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Athens", hourCycle: "h23",
}).format(new Date(value));

const endpoint = storeId => `/api/eas/stores/${encodeURIComponent(storeId)}`;

export function EasExitAlerts({api, storeId}) {
  const [alarms, setAlarms] = useState([]);
  const [pendingId, setPendingId] = useState("");
  const [failure, setFailure] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let timer;
    let active = true;
    const controller = new AbortController();
    async function poll() {
      let delay = 30_000;
      try {
        const data = await api(`${endpoint(storeId)}/recent`, {signal: controller.signal});
        if (!active) return;
        delay = data.configured ? 5_000 : 30_000;
        setAlarms(data.alarms);
      } catch {
        // The hardware alarm operates independently of the POS connection.
      } finally {
        if (active) timer = window.setTimeout(poll, delay);
      }
    }
    poll();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [api, refresh, storeId]);

  async function resolve(id, resolution) {
    setPendingId(id);
    setFailure("");
    try {
      await api(`${endpoint(storeId)}/alarms/${encodeURIComponent(id)}/resolve`, {
        method: "POST", body: JSON.stringify({resolution}),
      });
      setAlarms(current => current.filter(alarm => alarm.id !== id));
    } catch (error) {
      setFailure(error.message);
    } finally {
      setPendingId("");
      setRefresh(current => current + 1);
    }
  }

  if (!alarms.length && !failure) return null;
  return <aside className="eas-exit-alarms" aria-label="Αντικλεπτική πύλη">
    {failure && <p role="status">{failure}</p>}
    {alarms.map(alarm => <div key={alarm.id}>
      <strong role="status">Συναγερμός εξόδου · {alarm.gateName} · {alarmTime(alarm.occurredAt)}</strong>
      <label>
        Αποτέλεσμα ελέγχου
        <select value="" disabled={Boolean(pendingId)} onChange={event => resolve(alarm.id, event.target.value)}>
          <option value="" disabled>Επιλέξτε</option>
          {Object.entries(resolutions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
    </div>)}
  </aside>;
}

export default function EasExitHistory({api, storeId}) {
  const [alarms, setAlarms] = useState(null);
  const [failure, setFailure] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    api(`${endpoint(storeId)}/history`, {signal: controller.signal}).then(data => {
      if (active) setAlarms(data.alarms);
    }).catch(error => {
      if (active) setFailure(error.message);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [api, revision, storeId]);

  return <section className="commerce-card" aria-label="Συναγερμοί εξόδου">
    <h2>Συναγερμοί εξόδου</h2>
    <button type="button" onClick={() => {setFailure(""); setRevision(value => value + 1);}}>Ανανέωση</button>
    {failure ? <p role="alert">{failure}</p> : !alarms ? <p role="status">Φόρτωση</p> : alarms.length === 0 ?
      <p>Δεν υπάρχουν καταγεγραμμένοι συναγερμοί.</p> :
      <table>
        <caption>Έως 100 πρόσφατα συμβάντα του επιλεγμένου καταστήματος</caption>
        <thead><tr><th>Ώρα Ελλάδας</th><th>Πύλη</th><th>Βάρδια</th><th>Αποτέλεσμα</th></tr></thead>
        <tbody>{alarms.map(alarm => <tr key={alarm.id}>
          <td>{alarmTime(alarm.occurredAt)}</td><td>{alarm.gateName}</td>
          <td>{alarm.shiftLabel || "—"}</td><td>{resolutions[alarm.resolution] || "Εκκρεμεί"}</td>
        </tr>)}</tbody>
      </table>}
  </section>;
}
