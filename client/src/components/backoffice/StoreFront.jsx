import React from "react";
import {ArrowLeft} from "lucide-react";
import "./store-front.css";

// One store front for the owner and for BackOffice operators: same title bar,
// store banner and primary choices. It only presents what the caller passes;
// every right stays with the native modules and the server.
export function StoreFrontTitlebar({onBack,locked=false,children}){
  return <div className="cloud-titlebar">
    <button className="cloud-back" disabled={locked} onClick={onBack}><ArrowLeft/>Πίσω στα καταστήματα</button>
    <div className="cloud-titlebar-actions">{children}</div>
  </div>;
}
export function StoreFrontHero({name,children}){
  return <div className="cloud-hero"><div>
    <span className="cloud-kicker">MYWORKSTATION · BACKOFFICE</span>
    <h2>{name}</h2>
    <p>Ενεργή βάρδια, συναλλαγές, έλεγχος ταμείου και πληρωμές Ιδιοκτήτη / Διαχειριστή. Όλα χρησιμοποιούν την υπάρχουσα Εμπορική λειτουργία και την ενιαία βάση.</p>
  </div>{children}</div>;
}
export function StoreFrontPrimaryNav({items,current,locked=false,onChoose}){
  if(!items.length)return null;
  return <nav className="owner-primary-nav" aria-label="Βάρδιες και πληρωμές">
    {items.map(({key,label,Icon})=><button key={key} type="button" aria-pressed={current===key} disabled={locked} onClick={()=>onChoose(key)}><Icon/>{label}</button>)}
  </nav>;
}
