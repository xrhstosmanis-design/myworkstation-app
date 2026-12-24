// A supplier code that always went to one product card and now goes to another
// is learned silently by the next invoices (Kinder Bueno → Kinder Έκπληξη,
// 24/12/2026: 12 invoices). Compare both cards with the printed description and
// flag the line only when the new card fits it clearly worse than the old one,
// so real corrections stay quiet.
const LATIN={Α:'A',Β:'B',Ε:'E',Ζ:'Z',Η:'H',Ι:'I',Κ:'K',Μ:'M',Ν:'N',Ο:'O',Ρ:'P',Τ:'T',Υ:'Y',Χ:'X'};
const SAME_WORD={'MΠΛE':'BLUE',KOKKINO:'RED',KOKKINH:'RED'};
// "0,5LT" and "500ML" are the same size: decimals are read as thousandths.
const word=w=>/\./.test(w)?String(Math.round(Number(w)*1000)):SAME_WORD[w]||w;
const words=text=>[...new Set((String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()
 .replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g,c=>LATIN[c]).replace(/(\d),(?=\d)/g,'$1.').match(/[A-ZΑ-Ω]+|\d+(?:\.\d+)?/g)||[]).map(word))];
const same=(a,b)=>a===b||(!/\d/.test(a+b)&&Math.min(a.length,b.length)>=4&&a.slice(0,4)===b.slice(0,4));
export function cardFit(description,card){
 const d=words(description),c=words(card);
 if(!d.length||!c.length)return 0;
 return 2*c.filter(word=>d.some(other=>same(word,other))).length/(d.length+c.length);
}
export const CARD_FIT_GAP=0.1;
export function supplierCardChange(line,previous){
 if(!line?.productId||!previous?.productId||line.productId===previous.productId)return null;
 const current=cardFit(line.description,line.productName),before=cardFit(line.description,previous.productName);
 if(before-current<CARD_FIT_GAP)return null;
 return {kind:'CARD_CHANGE',lineId:line.id,productId:line.productId,name:line.description||line.productName||line.productId,
  currentCard:line.productName||'',previousProductId:previous.productId,previousCard:previous.productName||'',previousInvoices:Number(previous.invoices)||0};
}
