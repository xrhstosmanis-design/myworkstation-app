import React,{useEffect,useState} from 'react';
import './pos-sale-history-controls.css';

// A read-only query form. Applying a filter or order always starts at page 1.
export default function PosSaleHistoryControls({query='',sort='newest',page=1,hasMore=false,busy=false,onSearch,onPage}){
 const [draft,setDraft]=useState(query);
 useEffect(()=>setDraft(query),[query]);
 return <div className="pos-sale-history-controls" aria-label="Αναζήτηση πωλήσεων">
  <form onSubmit={event=>{event.preventDefault();onSearch(draft.trim(),sort)}}>
   <label>Ποσό, ώρα ή αριθμός απόδειξης<input aria-label="Ποσό, ώρα ή αριθμός απόδειξης" value={draft} maxLength={120} placeholder="16,50 ή 15:28" onChange={event=>setDraft(event.target.value)} disabled={busy}/></label>
   <button type="submit" disabled={busy}>Αναζήτηση</button>
   {query&&<button type="button" disabled={busy} onClick={()=>{setDraft('');onSearch('',sort)}}>Καθαρισμός</button>}
  </form>
  <label>Σειρά πωλήσεων<select aria-label="Σειρά πωλήσεων" value={sort} disabled={busy} onChange={event=>onSearch(query,event.target.value)}><option value="newest">Νεότερες πρώτα</option><option value="oldest">Παλαιότερες πρώτα</option></select></label>
  <div className="pos-sale-history-pages"><button type="button" disabled={busy||page<=1} onClick={()=>onPage(page-1)}>Προηγούμενη</button><span aria-live="polite">Σελίδα {page}</span><button type="button" disabled={busy||!hasMore} onClick={()=>onPage(page+1)}>Επόμενη</button></div>
 </div>
}
