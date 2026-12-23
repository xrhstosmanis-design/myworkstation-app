import React,{useEffect,useState} from 'react';
import './till-binding-warning.css';
// Asked once per sign-in. A failed check shows nothing: it must never stop the till.
export default function TillBindingWarning({api,storeId,inline=false}){
  const [state,setState]=useState(null),[seen,setSeen]=useState(false);
  useEffect(()=>{let live=true;setState(null);setSeen(false);
    api('/api/operators/terminal-binding').then(result=>{if(live)setState(result?.warn===true?result:null)}).catch(()=>{});
    return()=>{live=false};
  },[api,storeId]);
  if(!state||seen)return null;
  return <aside className={`till-binding-warning${inline?' inline':''}`} role="alert">
    <div><b>Αυτός ο υπολογιστής δεν είναι συνδεδεμένος με ταμείο.</b>
      <span>Δουλεύει ως «{state.terminalPos}», ενώ η ταμειακή είναι στο «{state.expected.join('», «')}». {inline?'Μην ανοίξεις βάρδια εδώ.':'Μην κάνεις πωλήσεις. Κλείσε πρώτα τη βάρδια.'} Άνοιξε το ταμείο από το εικονίδιο ή τον browser της εγκατάστασης, ή ζήτησε νέο link εγκατάστασης.</span></div>
    {!inline&&<button type="button" onClick={()=>setSeen(true)}>Το είδα</button>}
  </aside>;
}
