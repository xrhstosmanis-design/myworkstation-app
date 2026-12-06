import DocumentScanButton from './DocumentScanButton.jsx';
import MobileDocumentPhotosQr from './MobileDocumentPhotosQr.jsx';
import useMobileDocumentPhotos from './useMobileDocumentPhotos.js';
import useCameraAcquisition from './useCameraAcquisition.js';
import {captureCameraFrame} from '../../lib/camera-acquisition.js';
import React,{useEffect,useRef,useState} from 'react';

const maxPhotos=5;
const maxBytes=3*1024*1024;
const readPhoto=async file=>{
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const startsWith=(signature,offset=0)=>signature.every((byte,index)=>header[offset+index]===byte);
  let mimeType;
  if(startsWith([0xff,0xd8]))mimeType='image/jpeg';
  else if(startsWith([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))mimeType='image/png';
  else if(startsWith([0x52,0x49,0x46,0x46])&&startsWith([0x57,0x45,0x42,0x50],8))mimeType='image/webp';
  else throw new Error('Επίλεξε φωτογραφίες JPG, PNG ή WebP.');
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
  const scopeKey=`${store.id}:${initial.cashDay}:${initial.generation}`;
  const camera=useCameraAcquisition(scopeKey);
  const video=useRef(null);
  const addFiles=added=>{
    if(!active.current||running.current||!added.length)return;
    const next=[...files,...added];
    if(next.length>maxPhotos||next.reduce((total,file)=>total+file.size,0)>maxBytes){
      setError('Επίλεξε έως πέντε φωτογραφίες, συνολικά έως 3 MB.');
      return;
    }
    if(added.some(file=>!['image/jpeg','image/png','image/webp'].includes(file.type))){
      setError('Επίλεξε φωτογραφίες JPG, PNG ή WebP.');
      return;
    }
    setError('');setFiles(next);
  };
  const mobile=useMobileDocumentPhotos({api,storeId:store.id,count:files.length,onFiles:addFiles,setMessage:setError,maxFiles:maxPhotos});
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
    if(running.current||status.submitted||mobile.pending||openingCamera||stream||!files.length)return;
    if(files.length>maxPhotos||files.reduce((total,file)=>total+file.size,0)>maxBytes){
      setError('Επίλεξε έως πέντε φωτογραφίες, συνολικά έως 3 MB.');
      return;
    }
    running.current=true;
    setBusy(true);
    setError('');
    try{
      const photos=await Promise.all(files.map(readPhoto));
      if(!active.current)return;
      const result=await api(`/api/store-pos/stores/${encodeURIComponent(store.id)}/cash-papers`,{method:'POST',
        body:JSON.stringify({cashDay:initial.cashDay,generation:initial.generation,photos})});
      if(!active.current)return;
      if(result?.storeId!==store.id||result.cashDay!==initial.cashDay||result.generation!==initial.generation||!result.submitted){
        throw new Error('Δεν επιβεβαιώθηκε η υποβολή.');
      }
      setStatus(result);onSubmitted(result);
    }catch(err){
      if(active.current)setError(err.message||'Δεν επιβεβαιώθηκε η υποβολή. Ανανέωσε πριν ξαναδοκιμάσεις.');
    }finally{
      running.current=false;
      if(active.current)setBusy(false);
    }
  };
  return <dialog ref={dialog} aria-labelledby="pos-cash-paper-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <h3 id="pos-cash-paper-title">Χειρόγραφα ημέρας</h3>
    <p>{store.name} · {initial.cashDay}</p>
    {status.submitted?<p role="status">{status.reading?.every(value=>value==='EXTRACTED_UNVERIFIED')
      ?'Οι φωτογραφίες καταχωρίστηκαν. Ο Έλεγχος Ταμείων εμφανίζει την ανάγνωση προς συμφωνία.'
      :'Οι φωτογραφίες καταχωρίστηκαν. Η ανάγνωση εκκρεμεί ή χρειάζεται έλεγχο στο BackOffice.'}</p>:
      <form onSubmit={submit}>
        <label>Φωτογραφίες από αρχεία <input type="file" accept="image/jpeg,image/png,image/webp" multiple
          disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=maxPhotos}
          onChange={event=>{const added=Array.from(event.target.files||[]);event.target.value='';addFiles(added);}}/></label>
        <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=maxPhotos}
          onClick={mobile.createQr}>QR για κινητό</button>
        <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=maxPhotos}
          onClick={startCamera}>Κάμερα υπολογιστή</button>
        <DocumentScanButton scopeKey={scopeKey} onFiles={addFiles} maxPages={maxPhotos-files.length}
          disabled={busy||mobile.pending||openingCamera||Boolean(stream)||files.length>=maxPhotos}/>
        <MobileDocumentPhotosQr mobile={mobile} label="QR για φωτογραφίες χειρογράφων"
          instructions="Σκάναρε το QR με το κινητό, επίλεξε τις φωτογραφίες και πάτησε «Αποστολή όλων». Ολοκλήρωσε την υποβολή στο POS."/>
        {stream&&<div className="pos-camera-live">
          <video ref={video} autoPlay muted playsInline aria-label="Προεπισκόπηση κάμερας χειρογράφων"/>
          <button type="button" onClick={capture}>Φωτογράφιση</button>
          <button type="button" onClick={stopCamera}>Κλείσιμο κάμερας</button>
        </div>}
        <p>Έως πέντε φωτογραφίες, συνολικά έως 3 MB.</p>
        {files.length>0&&<ul>{files.map((file,index)=><li key={index}>{file.name}
          <button type="button" disabled={busy||mobile.pending||openingCamera||Boolean(stream)}
            onClick={()=>setFiles(current=>current.filter((_,position)=>position!==index))}>Αφαίρεση</button>
        </li>)}</ul>}
        <button type="submit" disabled={busy||mobile.pending||openingCamera||Boolean(stream)||!files.length}>{busy?'Υποβολή…':'Ολοκλήρωση υποβολής'}</button>
      </form>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy} onClick={onClose}>Κλείσιμο</button>
  </dialog>;
}
