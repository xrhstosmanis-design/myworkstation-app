import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {observeHandwrittenSections,notebookFieldLabels} from '../src/services/cash-paper-shift-candidates.js';

const line=(kind,label,amountText,cents)=>({kind,label,amountText,amountCents:cents,quantityText:null,timeText:null,uncertain:false,requiresReview:false});
const sheet=dateText=>({dateText,lines:[
  line('OPENING_CASH','Αρχικό ταμείο','2.164,44',216444),line('EXPENSE','Έξοδα','1.008,69',100869),
  line('PREPAID','ΣΥΝΟΛΟ OKTO','40,00',4000),line('CLOSING_CASH','Κλείσιμο','1.446,15',144615)]});

test('POS-declared sheet with a misread month stays visible for review',()=>{
  const sections=observeHandwrittenSections({extraction:sheet('17/2/2026'),storedDate:'2026-02-17',cashDay:'2026-12-17',declaredForDay:true});
  assert.equal(sections.length,1);
  assert.equal(sections[0].dateReview,true);
  assert.equal(sections[0].hasFullPrintedDate,false);
  const short=observeHandwrittenSections({extraction:sheet('16/10/26'),storedDate:null,cashDay:'2026-12-16',declaredForDay:true});
  assert.equal(short.length,1);
  assert.equal(short[0].dateReview,true);
});

test('misread dates are still rejected without a POS declaration or with another day',()=>{
  assert.deepEqual(observeHandwrittenSections({extraction:sheet('17/2/2026'),storedDate:'2026-02-17',cashDay:'2026-12-17',declaredForDay:false}),[]);
  assert.deepEqual(observeHandwrittenSections({extraction:sheet('18/2/2026'),storedDate:'2026-02-18',cashDay:'2026-12-17',declaredForDay:true}),[]);
});

test('a correct date has no review flag and the OKTO total is read',()=>{
  const [section]=observeHandwrittenSections({extraction:sheet('17/12/2026'),storedDate:'2026-12-17',cashDay:'2026-12-17',declaredForDay:true});
  assert.equal(section.dateReview,undefined);
  assert.equal(section.hasFullPrintedDate,true);
  assert.deepEqual(section.values.find(v=>v.field==='okto'),{field:'okto',amountCents:4000});
  assert.equal(notebookFieldLabels.okto,'OKTO');
});

test('BackOffice final result is store-authorized, read-only and shares the email calculation',()=>{
  const route=fs.readFileSync(new URL('../src/routes/cash-reconciliation.js',import.meta.url),'utf8');
  const settings=fs.readFileSync(new URL('../src/services/automatic-report-settings.js',import.meta.url),'utf8');
  const source=fs.readFileSync(new URL('../src/services/automatic-report-source.js',import.meta.url),'utf8');
  assert.match(route,/router\.get\('\/stores\/:storeId\/final-result'/);
  assert.match(route,/readOwnerFinalCashResult\(db,req\.user,req\.params\.storeId,req\.query\.date,\{authorize\}\)/);
  const fn=settings.slice(settings.indexOf('export async function readOwnerFinalCashResult'));
  assert.match(fn,/await admission\(db,user,storeId\)/);
  assert.match(fn,/SET TRANSACTION READ ONLY/);
  assert.match(fn,/ownerFinalResult\(cash\.report,evidence\)/);
  assert.doesNotMatch(fn,/readCashPaper|createCashPaperReader|provider/);
  assert.match(source,/actor\?\.role!=="SUPER_ADMIN"&&!\(cashOwnerAuthorized===true&&actor\?\.id===actorId\)/);
  const panel=fs.readFileSync(new URL('../../client/src/components/cloud/CashFinalResultPanel.jsx',import.meta.url),'utf8');
  assert.match(panel,/\/final-result\?/);
  assert.doesNotMatch(panel,/method:"POST"/);
});

test('abbreviated operator name on paper is kept for the name check',()=>{
  const extraction={dateText:'19/12/2026',lines:[{kind:'OTHER',label:'Χειριστής: ΑΝΤΩΝΗΣ Κ.',amountText:null,amountCents:null,quantityText:null,timeText:null,uncertain:false,requiresReview:false},...sheet('19/12/2026').lines]};
  const [section]=observeHandwrittenSections({extraction,storedDate:'2026-12-19',cashDay:'2026-12-19',declaredForDay:true});
  assert.equal(section.printedOperator,'ΑΝΤΩΝΗΣ Κ');
});

test('TORA/OKTO detailed report rows are read with their time, split by shift and matched by card name',async()=>{
  const {prepaidAnalyticRows,assignPrepaidRows,matchPrepaidRows,cardNameMatches}=await import('../src/services/cash-prepaid-analytic.js');
  const L=(kind,label,amountText,timeText)=>({kind,label,amountText,timeText,uncertain:false});
  const ex={documentDate:'2026-12-20',operatorText:null,notes:[],lines:[L('OTHER','TORA ΑΝΑΦΟΡΑ ΑΝΑΛΥΤΙΚΕΣ ΣΥΝΑΛΛΑΓΕΣ',null,null),
    L('PREPAID','F2G','15,00','19/12 01:13'),L('PREPAID','Cosmokarta','15,00','19/12 06:44'),L('PREPAID','F2G','15,00','19/12 12:50'),
    L('PREPAID','F2G','15,00','19/12 20:07'),L('PREPAID','ΣΥΝΟΛΑ','60,00',null),L('PREPAID','ΜΕΤΡΗΤΑ','60,00',null)]};
  const rows=prepaidAnalyticRows(ex,'2026');
  assert.equal(rows.length,4);
  const spans=[{sessionId:'night',from:{day:'2026-12-18',minute:'22:01'},to:{day:'2026-12-19',minute:'05:50'}},
    {sessionId:'morning',from:{day:'2026-12-19',minute:'05:51'},to:{day:'2026-12-19',minute:'13:57'}},
    {sessionId:'evening',from:{day:'2026-12-19',minute:'13:57'},to:{day:'2026-12-19',minute:'21:57'}}];
  const assigned=assignPrepaidRows([...rows,...rows],spans);
  assert.deepEqual(assigned.map(r=>r.sessionId),['night','morning','morning','evening']);
  const morning=matchPrepaidRows(assigned.filter(r=>r.sessionId==='morning'),[{name:'COSMOTE 15€ TORA',unitCents:1500,quantity:1},{name:'KΑΡΤΑ F2G ΗΛΕΚΤΡΟΝΙΚΗ 8 ΕΥΡΩ',unitCents:800,quantity:3}]);
  assert.deepEqual(morning.map(r=>r.matched),[true,false]);
  assert.equal(cardNameMatches('paysafe 50','PAYSAFECARD 50€'),true);
  assert.equal(cardNameMatches('F2G','COSMOTE 15€ TORA'),false);
  assert.deepEqual(prepaidAnalyticRows({...ex,lines:ex.lines.slice(1)},'2026'),[]); // no TORA/OKTO header: not an analytic
});

test('custody + coins + drawer give the counted closing; the safe is not counted',()=>{
  const L=(kind,label,text,cents,uncertain=false)=>({...line(kind,label,text,cents),uncertain});
  const extraction={dateText:'20/12/2026',lines:[L('OPENING_CASH','Βρήκα','4961,50',496150),L('CASHBOX','Απογευματινή βάρδια — Φύλαξη','4500',450000),
    L('CASHBOX','Κέρματα','603',60300),L('CASHBOX','Συρτάρι','756',75600),L('CASHBOX','Χρηματοκιβώτιο','96',9600),L('CLOSING_CASH','Άφησα','5574',557400)]};
  const [section]=observeHandwrittenSections({extraction,storedDate:'2026-12-20',cashDay:'2026-12-20',declaredForDay:true});
  assert.deepEqual(section.values.find(v=>v.field==='countedOperational'),{field:'countedOperational',amountCents:585900});
  const uncertain={...extraction,lines:extraction.lines.map((l,i)=>i===3?{...l,uncertain:true}:l)};
  assert.equal(observeHandwrittenSections({extraction:uncertain,storedDate:'2026-12-20',cashDay:'2026-12-20',declaredForDay:true})[0].values.some(v=>v.field==='countedOperational'),false);
});
