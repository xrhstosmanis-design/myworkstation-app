import React, {useEffect, useState} from "react";

export default function LabCameraAlerts({api, storeId}) {
  const [alerts, setAlerts] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    let timer;
    async function poll() {
      let delay = 15_000;
      try {
        const data = await api(`/api/store-pos/stores/${encodeURIComponent(storeId)}/lab-camera-alerts`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        delay = data.enabled ? 2500 : 30_000;
        setAlerts(data.alerts);
      } catch {
        if (!controller.signal.aborted) setAlerts([]);
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, delay);
      }
    }
    poll();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [api, storeId]);

  if (!alerts.length) return null;
  return <aside role="status" aria-label="Ειδοποιήσεις κάμερας" style={{
    position:"fixed", top:"4rem", right:"1rem", zIndex:1000, pointerEvents:"none",
    maxWidth:"calc(100vw - 2rem)", padding:".75rem", borderRadius:".5rem",
    background:"#123750", color:"white",
  }}>
    {alerts.map(alert => <div key={alert.id}>{alert.label} · Jumbo</div>)}
  </aside>;
}
