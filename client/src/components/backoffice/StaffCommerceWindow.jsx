import React from 'react';
import {Boxes,Maximize2,Minimize2,X} from 'lucide-react';
import './staff-commerce-window.css';

// The owner's commerce window for an operator: same title bar, sections and
// function strip, holding only what the owner has granted.
export default function StaffCommerceWindow({tabs,active,onTab,locked,minimized,onMinimize,onRestore,onClose}){
  return <>
    <div className="commerce-window-bar" onDoubleClick={onRestore}><strong>MyWorkStation Κεντρική Διαχείριση</strong><div className="commerce-window-controls">
      <button type="button" title="Ελαχιστοποίηση" disabled={locked} onClick={onMinimize}><Minimize2/></button>
      <button type="button" title="Πλήρης οθόνη / επαναφορά" onClick={onRestore}><Maximize2/></button>
      <button type="button" title="Κλείσιμο" disabled={locked} onClick={onClose}><X/></button></div></div>
    {!minimized&&<>
      <div className="commerce-mode-switch" role="group" aria-label="Ενότητες εμπορικής λειτουργίας">
        {tabs.map(tab=><button key={tab.key} type="button" className={active===tab.key?'active':''} aria-pressed={active===tab.key} disabled={locked} onClick={()=>onTab(tab.key)}>{tab.key==='products'&&<Boxes/>}{tab.label}</button>)}
      </div>
    </>}
  </>;
}

// The function list; an open function leaves only the way back to it.
export function StaffCommerceHome({storeName,items,view,onView,onBack,locked}){
  const current=items.find(item=>item.view===view);
  if(current)return <div className="staff-commerce-home"><button type="button" className="staff-commerce-back" disabled={locked} onClick={onBack}>← Εμπορικές λειτουργίες</button></div>;
  return <section className="staff-commerce-home">
    <h2>Εμπορική λειτουργία</h2><p>Κατάστημα: <strong>{storeName}</strong></p>
    <div className="staff-commerce-strip" role="group" aria-label="Εμπορικές λειτουργίες">
      {items.map(item=><button key={item.key} type="button" disabled={locked} onClick={()=>onView(item.view)}>{item.label}</button>)}
    </div>
  </section>;
}
