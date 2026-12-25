import DocumentScanButton from './DocumentScanButton.jsx';
import MobileDocumentPhotosQr from './MobileDocumentPhotosQr.jsx';
import useMobileDocumentPhotos from './useMobileDocumentPhotos.js';
import useCameraAcquisition from './useCameraAcquisition.js';
import {captureCameraFrame} from '../../lib/camera-acquisition.js';
import {photoMimeType} from '../../lib/photo-mime-type.js';
import React,{useEffect,useRef,useState} from 'react';

const maxPhotos=5;
const maxBytes=3*1024*1024;
// Keep originals when they fit. Large phone batches are reduced locally before upload.
async function fitBatch(files){
  if(files.reduce((sum,file)=>sum+file.size,0)<=maxBytes)return files;
  if(typeof createImageBitmap!=='function')throw new Error('Στείλε μικρότερες φωτογραφίες, έως 3 MB ανά αποστολή.');
  const budget=Math.floor(maxBytes/files.length),out=[];
  for(const file of files){
    if(file.size<=budget){out.push(file);continue;}
    const image=await createImageBitmap(file);
    try{
      const canvas=document.createElement('canvas');
      let resized;
      for(const edge of [2800,2250,1800,1500]){
        const scale=Math.min(1,edge/Math.max(image.width,image.height));
        canvas.width=Math.max(1,Math.round(image.width*scale));
        canvas.height=Math.max(1,Math.round(image.height*scale));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        resized=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.86));
        if(resized&&resized.size<=budget)break;
      }
      if(!resized||resized.size>budget)throw new Error('Στείλε λιγότερες φωτογραφίες μαζί και πρόσθεσε τις υπόλοιπες μετά.');
      out.push(new File([resized],file.name.slice(0,170)+'.jpg',{type:'image/jpeg'}));
    }finally{image.close();}
  }
  return out;
}
const readPhoto=async file=>{
  const mimeType=await photoMimeType(file);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('Δεν άνοιξε η φωτογραφία.'));
    reader.onload=()=>resolve({filename:file.name,mimeType,data:String(reader.result).split(',',2)[1]});
    reader.readAsDataURL(file);
  });
};

export default function PosCashPaperSubmission({api,store,initial,onClose,onSubmitted}){
  const [files,setFiles]=useState([]),[status,setStatus]=useState(initial),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [stream,setStream]=useState(null),[openingCamera,setOpeningCamera]=useState(false);
  const saved=status.submitted?(status.reading?.length||maxPhotos):0;
  const slots=maxPhotos-saved;
  const scopeKey=`${store.id}:${initial.cashDay}:${initial.generation}`;
  const camera=useCameraAcquisition(scopeKey);
  const video=useRef(null);
  const addFiles=added=>{
    if(!active.current||running.current||!added.length)return;
    const next=[...files,...added];
    if(next.length>slots){
      setError(`Απομένουν ${slots-files.length} θέσεις για φωτογραφίες.`);
      return;
    }
    // An unnamed type is allowed here; photoMimeType checks the content before sending.
    if(added.some(file=>!['','application/octet-stream','image/jpeg','image/png','image/webp'].includes(file.type))){
      setError('Επίλεξε φωτογραφίες JPG, PNG ή WebP.');
      return;
    }
    setError('');setFiles(next);
  };
  const mobile=useMobileDocumentPhotos({api,storeId:store.id,count:files.length,onFiles:addFiles,setMessage:setError,maxFiles:slots});
  const stopCamera=()=>{camera.cancel();setStream(null);setOpeningCamera(false);};
  useEffect(()=>{
    if(stream&&video.current)video.current.srcObject=stream;
  },[stream]);
  const startCamera=async()=>{
    setError('');setOpeningCamera(true);
    try{
      const next=await camera.open();
      if(active.current&&next)setStream(next);
    }catch(err){
      if(active.current)setError(err.message||'Η κάμερα δεν άνοιξε.');
    }finally{
      if(active.current)setOpeningCamera(false);
    }
  };
  const capture=async()=>{
    const epoch=camera.checkpoint();
    try{
      const photo=await captureCameraFrame(video.current,{name:`xeirografo-${Date.now()}.jpg`,quality:.88,isCurrent:()=>camera.current(epoch)});
      if(photo){stopCamera();addFiles([photo]);}
    }catch(err){if(active.current)setError(err.message);}
  };
  const dialog=useRef(null),active=useRef(false),running=useRef(false);
  useEffect(()=>{
    active.current=true;
    const element=dialog.current;
    element?.showModal();
    return()=>{active.current=false;element?.close();};
  },[]);
  const submit=async event=>{
    event.preventDefault();
    if(running.current||mobile.pending||openingCamera||stream||!files.length)return;
    if(files.length>slots){
      setError(`Απομένουν ${slots-files.length} θέσεις για φωτογραφίες.`);
      return;
    }
    running.current=true;
    setBusy(true);
    setError('');
    try{
      const photos=await Promise.all((await fitBatch(files)).map(readPhoto));
      if(!active.current)return;
      const result=await api(`/api/store-pos/stores/${encodeURIComponent(store.id)}/cash-papers`,{method:'POST',
        body:JSON.stringify({cashDay:initial.cashDay,generation:initial.generation,photos,...(saved?{appendAfter:saved}:{})})});
      if(!active.current)return;
      if(result?.storeId!==store.id||result.cashDay!==initial.cashDay||result.generation!==initial.generation||!result.submitted){
        throw new Error('Δεν επιβεβαιώθηκε η υποβολή.');
      }
      setFiles([]);setStatus(result);onSubmitted(result);
    }catch(err){
      if(active.current)setError(err.message||'Δεν επιβεβαιώθηκε η υποβολή. Ανανέωσε πριν ξαναδοκιμάσεις.');
    }finally{
      running.current=false;
      if(active.current)setBusy(false);
    }
  };
  return <dialog style={{maxWidth:'min(94vw, 660px)',maxHeight:'90dvh',overflow:'auto',boxSizing:'border-box'}} ref={dialog} aria-labelledby="pos-cash-paper-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <h3 id="pos-cash-paper-title">Χειρόγραφα ημέρας</h3>
    <p>{store.name} · {initial.cashDay}</p>
    {status.submitted&&<p role="status">{status.reading?.every(value=>value==='EXTRACTED_UNVERIFIED')
      ?'Οι φωτογραφίες καταχωρίστηκαν. Ο Έλεγχος Ταμείων εμφανίζει την ανάγνωση προς συμφωνία.'
      :'Οι φωτογραφίες καταχωρίστηκαν. Η ανάγνωση εκκρεμεί ή χρειάζεται έλεγχο στο BackOffice.'}</p>}
    <p><strong>Αποθηκευμένες {saved} / {maxPhotos} · Νέες {files.length}</strong></p>
    {slots>0&&<form onSubmit={submit}>
        <p>Πρόσθεσε το χειρόγραφο, την αναλυτική ημέρας Netlink και τα κλεισίματα EFTPOS μαζί ή ένα ένα.</p>
        <label>Φωτογραφίες από αρχεία <input type="file" accept="image/jpeg,image/png,image/webp" multiple
          disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=slots}
          onChange={event=>{const added=Array.from(event.target.files||[]);event.target.value='';addFiles(added);}}/></label>
        <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=slots}
          onClick={mobile.createQr}>QR για κινητό</button>
        <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=slots}
          onClick={startCamera}>Κάμερα υπολογιστή</button>
        <DocumentScanButton scopeKey={scopeKey} onFiles={addFiles} maxPages={slots-files.length}
          disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=slots}/>
        <MobileDocumentPhotosQr mobile={mobile} label="QR για φωτογραφίες χειρογράφων"
          instructions="Σκάναρε το QR με το κινητό, επίλεξε τις φωτογραφίες και πάτησε «Αποστολή όλων». Ολοκλήρωσε την υποβολή στο POS."/>
        {stream&&<div className="pos-camera-live">
          <video ref={video} autoPlay muted playsInline aria-label="Προεπισκόπηση κάμερας χειρογράφων"/>
          <button type="button" onClick={capture}>Φωτογράφιση</button>
          <button type="button" onClick={stopCamera}>Κλείσιμο κάμερας</button>
        </div>}
        <p>Έως πέντε φωτογραφίες ανά ημέρα. Για νέα λήψη με κινητό πάτησε ξανά «QR για κινητό». Μεγάλες εικόνες προσαρμόζονται πριν την αποστολή.</p>
        {files.length>0&&<ul>{files.map((file,index)=><li key={index}>{file.name}
          <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)}
            onClick={()=>setFiles(current=>current.filter((_,position)=>position!==index))}>Αφαίρεση</button>
        </li>)}</ul>}
        <button type="submit" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||!files.length}>{busy?'Υποβολή…':saved?'Προσθήκη φωτογραφιών':'Ολοκλήρωση υποβολής'}</button>
      </form>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy} onClick={onClose}>Κλείσιμο</button>
  </dialog>;
}
