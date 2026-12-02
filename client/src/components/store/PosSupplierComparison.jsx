import React,{useEffect,useRef} from "react";
import SupplierPriceComparisonPanel from "../commerce/SupplierPriceComparisonPanel.jsx";

export default function PosSupplierComparison({api,storeId,onClose}){
  const dialog=useRef(null);
  useEffect(()=>{
    const node=dialog.current;
    node.showModal();
    return ()=>{if(node.open)node.close()};
  },[]);
  return <dialog ref={dialog} className="supplier-comparison-invoice" aria-label="Σύγκριση προμηθευτών στο POS"
    onCancel={event=>{event.preventDefault();onClose()}}>
    <header><button type="button" onClick={onClose}>Επιστροφή στο POS</button></header>
    <SupplierPriceComparisonPanel api={api} storeId={storeId} pos/>
  </dialog>;
}
