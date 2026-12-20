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
