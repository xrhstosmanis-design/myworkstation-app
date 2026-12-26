// 26/12/2026 (Διαδόχου): HEINEKEN 0,5LT στην καρτέλα της ΑΛΦΑ, SPECIAL SANDWICH σε νερό με γεύση. Μόνο προειδοποίηση,
// μόνο όταν η τυπωμένη περιγραφή και η καρτέλα διαφωνούν καθαρά: άλλο μέγεθος, ή καμία ουσιαστική κοινή λέξη ενώ
// άλλη ενεργή καρτέλα ταιριάζει. Δοκιμασμένο σε 8.229 αντιστοιχίσεις όλων των καταστημάτων (Οκτ–Δεκ 2026).
import {cardFit} from './supplier-card-change.mjs';
const LATIN={Α:'A',Β:'B',Ε:'E',Ζ:'Z',Η:'H',Ι:'I',Κ:'K',Μ:'M',Ν:'N',Ο:'O',Ρ:'P',Τ:'T',Υ:'Y',Χ:'X'};
const norm=text=>String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g,c=>LATIN[c]);
// Λέξεις συσκευασίας που υπάρχουν σε χιλιάδες είδη και δεν δείχνουν ποιο είδος είναι.
const GENERIC=new Set(['KOYTI','KOYTA','KIB','KIBΩTIO','TEM','TEMAXIA','TMX','PACK','MULTIPACK','ΦIAΛH','ΦIAΛEΣ','PET','CAN','OW','NRB','NRGB','BOX','KINGS','SIZE','NEW','THE','AND','ME','MEΓAΛO','MIKPO','ΔΩPO','ΠPOΣΦOPA']);
const specific=text=>[...new Set((norm(text).match(/[A-ZΑ-Ω]+/g)||[]).filter(w=>w.length>=3&&!GENERIC.has(w)&&!GENERIC.has(w.replace(/Ρ/g,'P'))))];
const alike=(a,b)=>a===b||Math.min(a.length,b.length)>=4&&a.slice(0,4)===b.slice(0,4);
const shares=(a,b)=>a.some(x=>b.some(y=>alike(x,y)));
const joined=(a,b)=>{const x=norm(a).replace(/[^A-ZΑ-Ω]/g,''),words=specific(b).filter(w=>w.length>=4);return words.some(w=>x.includes(w))};
// Καθαρός όγκος σε ml· δύο διαφορετικοί όγκοι στο ίδιο κείμενο = αβέβαιο.
export function volumeMl(text){
 const u=norm(text),found=new Set();
 for(const m of u.matchAll(/(\d+(?:[.,]\d+)?)\s*(ML|MΛ|LT|L|Λ)(?![A-ZΑ-Ω])/g)){
  const n=Number(m[1].replace(',','.')),ml=m[2].startsWith('M')&&n>=3?n:n*1000;
  if(ml>=20&&ml<=6000)found.add(Math.round(ml));
 }
 if(!found.size)for(const m of u.matchAll(/\d{1,2}\s*[X*]\s*(0[.,]\d{1,3})(?![\d.,])/g))found.add(Math.round(Number(m[1].replace(',','.'))*1000));
 return found.size===1?[...found][0]:null;
}
export function sizeMismatch(description,card){
 const a=volumeMl(description),b=volumeMl(card);
 if(!a||!b)return null;
 const ratio=Math.max(a,b)/Math.min(a,b);
 // ×10 είναι πάντα τυπογραφικό στο όνομα (33ML / 330ML), όχι άλλο είδος.
 return ratio>=1.4&&!(ratio>=9&&ratio<=11)?{invoice:a,card:b}:null;
}
// Καρτέλα χωρίς κανένα κοινό ουσιαστικό. Ονόματα που είναι μόνο barcode δεν κρίνονται.
export function unrelatedCard(description,card){
 const d=specific(description),c=specific(card);
 return Boolean(d.length&&c.length&&!shares(d,c)&&!joined(description,card)&&!joined(card,description));
}
export const searchWords=description=>specific(description).filter(w=>w.length>=4).slice(0,6);
export const BETTER_FIT_MIN=0.5,BETTER_FIT_GAP=0.2;
export function betterCard(description,current,candidates){
 const now=cardFit(description,current.name),d=specific(description);let best=null;
 for(const card of candidates){
  if(card.id===current.id||!shares(d,specific(card.name)))continue;
  const fit=cardFit(description,card.name);
  if(fit>=BETTER_FIT_MIN&&fit-now>=BETTER_FIT_GAP&&(!best||fit>best.fit))best={id:card.id,name:card.name,fit};
 }
 return best;
}
const OFFER=/(?:^|[^\d])\d{1,2}\s*\+\s*\d{1,2}\s*Δ?(?!\d)|ΔΩΡΟ|ΠΡΟΣΦΟΡ/u;
export const isOfferLine=description=>OFFER.test(String(description||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase());
