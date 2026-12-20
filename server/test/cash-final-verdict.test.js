import test from 'node:test';
import assert from 'node:assert/strict';
import {cashFinalVerdict,cashFinalVerdictText} from '../src/services/cash-final-verdict.js';

const ok={status:'MATCHED',mismatches:[]};
const shift=(id,name,d,extra={})=>({id,name,differenceCents:d,numericValid:true,nextId:null,handoffCents:0,paper:ok,cardDifferenceCents:0,eftposKnown:true,okto:{paperCents:null,systemCents:null},issues:[],...extra});

test('Διαδόχου 18/12: three shifts, handoffs agree, day +3,86 €, no counting pair',()=>{
  const v=cashFinalVerdict([shift('a','Λεωνίδας',0,{nextId:'b'}),shift('b','Ελένη',-226,{nextId:'c'}),shift('c','Ντίνος',612)]);
  assert.equal(v.dayCents,386);
  assert.equal(v.counting.length,0);
  assert.equal(v.status,'DIFFERENCE');
  const text=cashFinalVerdictText(v).join('\n');
  assert.match(text,/Ημέρα · Πλεόνασμα \+3,86 €/);
  assert.match(text,/Λεωνίδας · 0,00 € · όλα συμφωνούν/);
});

test('+10,00 and −9,90 on any two shifts of the day are one counting mistake',()=>{
  const v=cashFinalVerdict([shift('a','Α',1000),shift('b','Β',50),shift('c','Γ',-990)]);
  assert.equal(v.counting.length,1);
  assert.deepEqual([v.counting[0].firstName,v.counting[0].secondName,v.counting[0].netCents],['Α','Γ',10]);
  assert.equal(v.dayCents,60);
  assert.match(cashFinalVerdictText(v).join('\n'),/Λάθος μέτρημα · Α \+10,00 € \/ Γ −9,90 € · καθαρή διαφορά \+0,10 €/);
});

test('outside 10% is not a counting mistake',()=>{
  assert.equal(cashFinalVerdict([shift('a','Α',1000),shift('b','Β',-880)]).counting.length,0);
  assert.equal(cashFinalVerdict([shift('a','Α',1000),shift('b','Β',-900)]).counting.length,1);
  assert.equal(cashFinalVerdict([shift('a','Α',1000),shift('b','Β',900)]).counting.length,0);
});

test('closing miscount: the next shift wrote the correct opening, difference goes to the closing shift',()=>{
  // Α counted 20 € less at closing (shortage −20), Β opened with the true amount.
  const v=cashFinalVerdict([shift('a','Α',-2000,{nextId:'b',handoffCents:2000}),shift('b','Β',0)]);
  assert.equal(v.handoffs[0].attributedTo,'Α');
  assert.equal(v.shifts[0].resultCents,0);
  assert.equal(v.shifts[1].resultCents,0);
  assert.equal(v.dayCents,0);
});

test('opening miscount: the next shift wrote a wrong opening, difference goes to the next shift',()=>{
  // Β wrote 15 € more as opening, so its own result looks −15.
  const v=cashFinalVerdict([shift('a','Α',0,{nextId:'b',handoffCents:1500}),shift('b','Β',-1500)]);
  assert.equal(v.handoffs[0].attributedTo,'Β');
  assert.equal(v.shifts[1].resultCents,0);
  assert.equal(v.dayCents,0);
});

test('unclear handoff stays for review but the day total still includes it',()=>{
  const v=cashFinalVerdict([shift('a','Α',0,{nextId:'b',handoffCents:500}),shift('b','Β',0)]);
  assert.equal(v.handoffs[0].attributedTo,null);
  assert.equal(v.dayCents,500);
  assert.match(cashFinalVerdictText(v).join('\n'),/Παράδοση Α → Β · διαφορά \+5,00 € · προς έλεγχο/);
});

test('handoff to the next day counts only when this shift clearly miscounted',()=>{
  assert.equal(cashFinalVerdict([shift('a','Α',-700,{nextId:'x',handoffCents:700})]).dayCents,0);
  assert.equal(cashFinalVerdict([shift('a','Α',0,{nextId:'x',handoffCents:700})]).dayCents,0);
});

test('paper, EFTPOS and OKTO mismatches become checks; invalid count blocks the day amount',()=>{
  const v=cashFinalVerdict([
    shift('a','Α',0,{paper:{status:'MATCHED',mismatches:[{label:'Έξοδα',paperCents:10869,systemCents:10069}]},cardDifferenceCents:-500,okto:{paperCents:4000,systemCents:3000}}),
    shift('b','Β',null,{numericValid:false,paper:{status:'MISSING',mismatches:[]},eftposKnown:false})
  ]);
  assert.equal(v.dayCents,null);
  assert.equal(v.status,'REVIEW');
  const text=cashFinalVerdictText(v).join('\n');
  assert.match(text,/Α · Έξοδα: χειρόγραφο 108,69 €, σύστημα 100,69 € \(\+8,00 €\)/);
  assert.match(text,/Α · POS–EFTPOS −5,00 €/);
  assert.match(text,/Α · OKTO: αναλυτική 40,00 €, σύστημα 30,00 €/);
  assert.match(text,/Β · Δεν βρέθηκε αναγνώσιμο χειρόγραφο/);
  assert.match(text,/Ημέρα · Δεν βγαίνει ποσό/);
});

test('a fully agreeing day says so',()=>{
  const v=cashFinalVerdict([shift('a','Α',0,{nextId:'b'}),shift('b','Β',0)]);
  assert.equal(v.status,'AGREES');
  assert.match(cashFinalVerdictText(v)[1],/Το ταμείο συμφωνεί/);
});

test('Διαδόχου 19/12 πρωινή: paper expenses larger but cash agrees is a writing mistake, not a check',()=>{
  const v=cashFinalVerdict([
    shift('a','Πρωινή',173,{nextId:'b',expenseItems:[14759,4894,6000],paper:{status:'MATCHED',mismatches:[{field:'expenses',label:'Έξοδα',paperCents:200933,systemCents:25653}]}}),
    shift('b','Απογευματινή',50,{expenseItems:[11280,17782]})
  ]);
  assert.equal(v.checkCount,0);
  assert.equal(v.shifts[0].paperErrors.length,1);
  const text=cashFinalVerdictText(v).join('\n');
  assert.match(text,/Λάθη γραφής στο χαρτί\nΠρωινή · Έξοδα: χειρόγραφο 2\.009,33 €, σύστημα 256,53 € \(\+1\.752,80 €\) · λάθος γραφής στο χαρτί, τα μετρητά της βάρδιας συμφωνούν/);
  assert.match(text,/Πρωινή · \+1,73 € · μετρητά σωστά, λάθος γραφής στο χαρτί/);
});

test('an expense of another shift written twice is named; an unrecorded cash expense stays a check',()=>{
  const twice=cashFinalVerdict([
    shift('a','Πρωινή',173,{paper:{status:'MATCHED',mismatches:[{field:'expenses',label:'Έξοδα',paperCents:36733,systemCents:25453}]}}),
    shift('b','Απογευματινή',50,{expenseItems:[11280,17782]})
  ]);
  assert.match(cashFinalVerdictText(twice).join('\n'),/τα 112,80 € είναι καταχωρισμένα στη βάρδια Απογευματινή/);
  const missing=cashFinalVerdict([shift('a','Πρωινή',-11280,{paper:{status:'MATCHED',mismatches:[{field:'expenses',label:'Έξοδα',paperCents:36733,systemCents:25453}]}})]);
  assert.equal(missing.checkCount,1);
  assert.equal(missing.shifts[0].paperErrors.length,0);
});

test('operator on paper different from the system shift is a check; short forms of the same name are not',async()=>{
  const {sameOperator}=await import('../src/services/cash-final-verdict.js');
  assert.equal(sameOperator('ΑΝΤΩΝΗΣ Κ','ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ'),false);
  assert.equal(sameOperator('ΝΤΙΝΟΣ','ΝΤΙΝΟΣ ΠΑΝΑΓΙΩΤ'),true);
  assert.equal(sameOperator('Νίκος Αναστασιάδης','ΝΙΚΟΣ ΑΝΑΣΤΑΣΙΑΔΗΣ'),true);
  assert.equal(sameOperator('Κ','ΛΕΩΝΙΔΑΣ'),null);
  const v=cashFinalVerdict([shift('a','ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ',173,{systemOperator:'ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ',paper:{status:'MATCHED',mismatches:[],printedOperator:'ΑΝΤΩΝΗΣ Κ'}})]);
  assert.equal(v.checkCount,1);
  assert.match(cashFinalVerdictText(v).join('\n'),/Όνομα στο χαρτί «ΑΝΤΩΝΗΣ Κ», στη βάρδια του συστήματος ΛΕΩΝΙΔΑΣ ΑΝΑΣΤΑΣΙΟΥ/);
});
