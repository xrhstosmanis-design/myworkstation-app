import React,{useState} from 'react';
import {walletMoney} from '../voice/ai-wallet-money.mjs';

export default function CashPaperZeroReview({companyId,entries,busy,api,path,onResolve}){
  const [preview,setPreview]=useState(null),[loading,setLoading]=useState(false);
  const [confirmed,setConfirmed]=useState(false),[error,setError]=useState('');
  const pending=entries.filter(e=>e.feature==='CASH_PAPER_READING'&&e.status==='REVIEW');
  if(!pending.length)return null;
  async function inspect(entry){
    setLoading(true);setPreview(null);setConfirmed(false);setError('');
    try{
      const data=await api(path+'/paper-404/'+encodeURIComponent(entry.id),{cache:'no-store'});
      const p=data.preview;
      if(data.companyId!==companyId||!p||p.id!==entry.id||p.storeId!==entry.storeId||
        String(entry.reservedMicros)!==p.reservedMicros||!/^POS404:[a-f0-9]{64}$/.test(p.resolutionReference))
        throw new Error();
      setPreview(p);
    }catch{setError('Δεν επιβεβαιώθηκε μοναδική αντιστοίχιση με αποτυχία 404. Η δέσμευση παραμένει ως έχει.');}
    finally{setLoading(false);}
  }
  return <section aria-label="Έλεγχος δεσμεύσεων χειρογράφων">
    <h2>Χειρόγραφα POS · Έλεγχος μηδενικού κόστους</h2>
    <p>Το σφάλμα 404 από μόνο του δεν αποδεικνύει μηδενικό κόστος. Έλεγξε τη χρήση και τη χρέωση στον πάροχο.</p>
    {pending.map(entry=><p key={entry.id}>
      <button type="button" disabled={busy||loading} onClick={()=>inspect(entry)}>Έλεγχος κίνησης</button>{' '}
      {entry.storeName} · {new Date(entry.createdAt).toLocaleString('el-GR',{timeZone:'Europe/Athens',hourCycle:'h23'})} · {walletMoney(entry.reservedMicros)}
    </p>)}
    {error&&<p role="alert">{error}</p>}
    {preview&&<fieldset disabled={busy||loading}>
      <legend>{preview.storeName} · Ταμείο {preview.cashDay.split('-').reverse().join('/')}</legend>
      <p>{preview.model} · {new Date(preview.createdAt).toISOString()} · Κίνηση {preview.id}</p>
      <p>Αποδέσμευση {walletMoney(preview.reservedMicros)} · Τελική χρέωση 0,00 €</p>
      <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        Επιβεβαίωσα στον πάροχο μηδενικό κόστος για τη συγκεκριμένη κίνηση.</label>
      <button type="button" disabled={!confirmed||busy} onClick={()=>{
        if(!confirmed||busy)return;
        setPreview(null);setConfirmed(false);onResolve(preview.id,preview.resolutionReference);
      }}>Οριστικοποίηση με 0,00 €</button>
    </fieldset>}
  </section>;
}
