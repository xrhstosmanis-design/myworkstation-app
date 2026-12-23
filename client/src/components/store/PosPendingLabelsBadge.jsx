import React, {useEffect, useState} from "react";

// Ένδειξη στο POS: πόσες ετικέτες ραφιού εκκρεμούν (νέα είδη / αλλαγές τιμών). Πατώντας ανοίγει
// το παράθυρο «Ετικέτες προϊόντων», όπου «Πρόσθεσε τις εκκρεμείς» → εκτύπωση → «σημείωσέ τες ως τυπωμένες».
export default function PosPendingLabelsBadge({api, storeId, onOpen, disabled, onCount, refreshKey}) {
  const [count, setCount] = useState(null);
  useEffect(() => {
    let live = true;
    const load = async () => {
      try {
        const state = await api(`/api/shelf-labels/stores/${encodeURIComponent(storeId)}/pending`);
        if (live) setCount(state?.tracking ? Number(state.total || 0) : 0);
      } catch {if (live) setCount(null);}
    };
    void load();
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {live = false; clearInterval(timer);};
  }, [api, storeId, refreshKey]);
  useEffect(() => {onCount?.(count);}, [count, onCount]);
  if (!count) return null;
  return <button type="button" className="pos-pending-labels" disabled={disabled} onClick={onOpen}
    title="Νέα είδη ή αλλαγές τιμών που θέλουν νέα ετικέτα ραφιού">🏷 {count} ετικέτες για εκτύπωση</button>;
}
