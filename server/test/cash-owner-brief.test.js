import test from 'node:test';
import assert from 'node:assert/strict';
import {ownerBrief,shiftFigures,briefHtml} from '../src/services/cash-owner-brief.js';

function example(diff=140){
  const session={companyId:'c',storeId:'s',id:'a',terminalPos:'1',closedAt:'2026-01-03T03:49Z',nextSession:{id:'b'}};
  const source={session,automaticSnapshot:{openingOperational:10000,actualOperational:10000+diff,cashSales:6000,cardSales:1200,expenses:6000,eftposTotal:1200},
    automaticTransactions:['SALE_CASH','SALE_CARD','OTHER_EXPENSE','OTHER_EXPENSE','SALE_CARD'].map((type,i)=>({
      type,id:String(i),companyId:'c',storeId:'s',sessionId:'a',amount:[6000,1200,5000,1000,900][i],description:'PaySafe 10 Cash',subtractFromShift:true,reversedAt:i===4?'yes':null
    }))};
  const figures=shiftFigures(source,new Map([['b',{session:{...session,id:'b',previousSession:{id:'a'},openedAt:'2026-01-03T03:50Z',openingOperational:10000+diff}}]]),v=>v??null);
  const report={storeName:'A & B',rows:[{sessionId:'a',operatorName:'Νίκος <img>',initialCents:diff,cardCents:0,openedAt:'2026-01-02T20:00Z',closedAt:session.closedAt,status:'AWAITING_NEXT_SHIFT',expenseFindings:[{transactionId:'2',code:'EXPENSE_WITHOUT_DOCUMENT',amountCents:5000}]}]};
  const evidence={shifts:[{sessionId:'a',figures,comparisons:[]}],notebookSections:[{sessionId:'a',matched:true,values:[{field:'openingOperational',amountCents:9970}]}]};
  return ownerBrief(report,evidence,{period:{fromDay:'2026-01-02'},disclosures:['Disclosure']});
}
test('daily owner email shows ledger, handoff, notebook and PaySafe once',()=>{
  const text=example();
  for(const s of ['22:00–05:49','72,00 €','Καθαρά πλεονάσματα','+1,40 €','Διαφορά 0,00 €','η αυτόματη ανάγνωση έδειξε 99,70 €','−0,30 €','50,00 € + 10,00 €','αναλυτική ημέρας Netlink','Disclosure'])assert.ok(text.includes(s),s);
  assert.doesNotMatch(text,/επόμενη βάρδια|Χωρίς παραστατικό|ΑΝΑΛΥΤΙΚΟΣ ΕΛΕΓΧΟΣ/);
});
test('absolute threshold is strict and unknown never becomes surplus',()=>{
  for(const diff of [500,-500,0,null])assert.doesNotMatch(example(diff),/επόμενη βάρδια/);
  for(const diff of [501,-501])assert.match(example(diff),/επόμενη βάρδια/);
  assert.doesNotMatch(example(null),/Καθαρά πλεονάσματα/);
});
test('HTML is escaped and only generated for the daily owner template',()=>{
  const html=briefHtml(example());
  assert.equal(html.match(/<table/g).length,2);
  assert.match(html,/&lt;img&gt;/);
  assert.match(html,/A &amp; B/);
  assert.doesNotMatch(html,/<img>/);
  assert.equal(briefHtml('weekly'),null);
});

function withSections(sections){
  const session={companyId:'c',storeId:'s',id:'a',terminalPos:'1',closedAt:'2026-01-03T03:49Z'};
  const source={session,automaticSnapshot:{openingOperational:10000,actualOperational:10140,cashSales:6000,cardSales:1200,expenses:6000,eftposTotal:1200},automaticTransactions:[]};
  const figures=shiftFigures(source,new Map(),v=>v??null);
  const report={storeName:'A',rows:[{sessionId:'a',operatorName:'Νίκος',initialCents:140,cardCents:0,openedAt:'2026-01-02T20:00Z',closedAt:session.closedAt,status:'AWAITING_NEXT_SHIFT'}]};
  return ownerBrief(report,{shifts:[{sessionId:'a',figures,comparisons:[]}],notebookSections:sections},{period:{fromDay:'2026-01-02'},disclosures:[]});
}
const section=values=>({sessionId:null,matched:false,hasFullPrintedDate:true,printedOperator:null,values:Object.entries(values).map(([field,amountCents])=>({field,amountCents}))});
test('uncertain closing still compares by opening plus expenses',()=>{
  const text=withSections([section({openingOperational:10000,actualOperational:null,expenses:6000,cardSales:1100})]);
  assert.match(text,/Νίκος \(ενδεικτική σύγκριση\)/);
  assert.doesNotMatch(text,/Έλεγξε ποιο χειρόγραφο|Χωρίς βέβαιη αντιστοίχιση/);
  const opening=withSections([section({openingOperational:10000,actualOperational:null,expenses:null,cardSales:null})]);
  assert.match(opening,/Έλεγξε ποιο χειρόγραφο/);
});
test('the same page uploaded twice is compared by its latest reading',()=>{
  const text=withSections([section({openingOperational:10000,actualOperational:10140,cardSales:4200}),section({openingOperational:10000,actualOperational:10140,cardSales:1200})]);
  assert.match(text,/διαβάστηκε 2 φορές/);
  assert.doesNotMatch(text,/Έλεγξε ποιο χειρόγραφο|η αυτόματη ανάγνωση έδειξε 42,00/);
});
test('a misread «Άφησα» is matched and explained by the counted parts',()=>{
  const text=withSections([section({openingOperational:9000,actualOperational:9999,countedOperational:10140,cardSales:1200})]);
  assert.match(text,/Νίκος \(ενδεικτική σύγκριση\)/);
  assert.match(text,/φύλαξη \+ κέρματα \+ συρτάρι = 101,40 €, όσο και το σύστημα· το «Άφησα» διαβάστηκε 99,99 €/);
  assert.doesNotMatch(text,/Κλείσιμο · η αυτόματη ανάγνωση/);
});
