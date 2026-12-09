import React, {useEffect, useState} from "react";
import {createRoot} from "react-dom/client";
import MobileDocumentPhotosQr from "../store/MobileDocumentPhotosQr.jsx";
import useMobileDocumentPhotos from "../store/useMobileDocumentPhotos.js";

function InvoiceDraftMobilePhotos({store, api, onFiles}){
  const [storeId,setStoreId]=useState(store.value);
  const [message,setMessage]=useState("");
  useEffect(()=>{
    const change=()=>{
      setStoreId(store.value);
      onFiles([]);
      setMessage("");
    };
    store.addEventListener("change",change);
    return ()=>store.removeEventListener("change",change);
  },[store,onFiles]);
  const mobile=useMobileDocumentPhotos({
    api,storeId,count:0,invoiceDraft:true,setMessage,
    onFiles:files=>{
      if(store.value!==storeId)return;
      onFiles(files);
      setMessage(`Παραλήφθηκαν ${files.length} φωτογραφίες από το κινητό.`);
    }
  });
  return <>
    <button type="button" disabled={!storeId||mobile.pending} onClick={()=>{
      setMessage("");
      mobile.createQr();
    }}>QR από κινητό</button>
    <MobileDocumentPhotosQr mobile={mobile}/>
    <div role="status">{message}</div>
  </>;
}

export function mountInvoiceDraftMobilePhotos({host,modal,store,api,onFiles}){
  const root=createRoot(host);
  root.render(<InvoiceDraftMobilePhotos store={store} api={api} onFiles={onFiles}/>);
  const observer=new MutationObserver(()=>{
    if(modal.isConnected)return;
    observer.disconnect();
    root.unmount();
  });
  observer.observe(modal.parentNode,{childList:true});
}
