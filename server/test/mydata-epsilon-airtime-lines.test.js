import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEpsilonAirtimeLines} from '../src/lib/mydata-epsilon-airtime-lines.js';

// Token layout as extracted from Epsilon Digital ΤΠΥ originals of ΜΟΥΧΑΛΗΣ
// (00 62218 Διαδόχου, 00 62178 ΔΡΑΚΟΥ, 17/12/2026).
const row=(code,qty,description,price,initial,net,discount,ref)=>[code,' ','0,00',qty,' ',description,' ',price,' ',initial,'ΤΕΜ',' ',net,discount,ref,''].join('\n');
const doc=(rows,footer)=>['9:09','','Δελτίο Αποστολής - Τ.Π.Υ.','','17/12/2026','062218','','ΠΕΡΙΠΤΕΡΟ','',
  'Έκπτωση','Epsilon Net AE',footer,'Δελτίο Αποστολής - Τ.Π.Υ.','','17/12/2026','',...rows,'Κιβώτια:','MOYXAAHZ OCR LAYER 400016414421066'].join('\n');

const r62218=[
  row('514109','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ COSMOTE (20,00)','20,000000','20,00','19,89','0,11','02000-00'),
  row('514114','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (50,00)','50,000000','50,00','49,10','0,90','05000-00'),
  row('514106','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (','10,000000','10,00','9,82','0,18','01000-00'),
  row('514121','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ Q TELECOM (15,00)','15,000000','15,00','14,97','0,03','01500-00'),
];
const t62218=doc(r62218,'93,78 0,00 0,00 93,78 95,00 1,22 0,00 93,78 93,78 0,00 93,78');
const totals={netAmount:93.78,vatAmount:0,grossAmount:93.78};

test('reads every airtime card of an Epsilon ΤΠΥ and reconciles to the myDATA total',()=>{
  const parsed=parseEpsilonAirtimeLines(t62218,1,totals);
  assert.deepEqual(parsed?.lines.map(l=>[l.itemCode,l.quantity,l.netAmount,l.vatAmount]),[
    ['514109',1,19.89,0],['514114',1,49.1,0],['514106',1,9.82,0],['514121',1,14.97,0]]);
  assert.equal(parsed.lines[2].description,'ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (');
  assert.equal(parsed.totalGross,93.78);
});

test('reads multi-quantity rows (00 62178)',()=>{
  const rows=[
    row('514119','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ COSMOTE (15,00)','15,000000','15,00','14,92','0,08','01500-00'),
    row('514112','5','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (25,00)','25,000000','125,00','122,75','2,25','02500-00'),
    row('514114','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (50,00)','50,000000','50,00','49,10','0,90','05000-00'),
    row('514106','2','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (','10,000000','20,00','19,64','0,36','01000-00'),
    row('514167','2','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (','5,000000','10,00','9,82','0,18','00500-00'),
    row('514229','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ VODAFONE (16,00)','16,000000','16,00','15,91','0,09','01600-00'),
  ];
  const parsed=parseEpsilonAirtimeLines(doc(rows,'236,00 3,86 232,14'),1,{netAmount:232.14,vatAmount:0,grossAmount:232.14});
  assert.deepEqual(parsed?.lines.map(l=>[l.quantity,l.netAmount]),[[1,14.92],[5,122.75],[1,49.1],[2,19.64],[2,9.82],[1,15.91]]);
});

test('rejects mismatched totals, arithmetic, VAT or missing pages',()=>{
  assert.equal(parseEpsilonAirtimeLines(t62218,1,{...totals,netAmount:93.79,grossAmount:93.79}),null);
  assert.equal(parseEpsilonAirtimeLines(t62218,1,{netAmount:93.78,vatAmount:1,grossAmount:94.78}),null);
  assert.equal(parseEpsilonAirtimeLines(t62218.replace('19,89\n0,11','19,88\n0,12'),1,totals),null);
  assert.equal(parseEpsilonAirtimeLines(t62218.replace('95,00 1,22','95,00 1,23'),1,totals),null);
  assert.equal(parseEpsilonAirtimeLines(t62218,2,totals),null);
  assert.equal(parseEpsilonAirtimeLines(t62218.replace('Κιβώτια:',''),1,totals),null);
});

import {readFileSync} from 'node:fs';
test('the airtime reader is wired into central prefill, preview and the one-shot sync re-run',()=>{
  const original=readFileSync(new URL('../src/mydata-original.js',import.meta.url),'utf8');
  const preview=readFileSync(new URL('../src/lib/mydata-draft-source-lines.js',import.meta.url),'utf8');
  const sync=readFileSync(new URL('../src/routes/commerce-mydata-inbox.js',import.meta.url),'utf8');
  assert.match(original,/const pdf=await readEpsilonAirtimeOriginal\(source,original\);/);
  // The caller must not keep a stricter single-line XML gate than the reader.
  const branch=original.slice(original.lastIndexOf("String(source.invoiceType)==='2.1'",original.indexOf('const pdf=await readEpsilonAirtimeOriginal(source,original);')),original.indexOf('const pdf=await readEpsilonAirtimeOriginal(source,original);'));
  assert.match(branch,/isAirtimeAggregateXml\(xmlLines,source\.totalNet\)/);
  assert.doesNotMatch(branch,/xmlLines\.length===1/);
  assert.match(original,/provider\.hostname!=='epsilondigital\.epsilonnet\.gr'/);
  assert.match(original,/'providerLinesPrefillV3',true,'providerLinesPrefillV6',true[,)]/);
  assert.match(preview,/\?\?await readEpsilonAirtimeOriginal\(source,/);
  assert.match(sync,/providerLinesPrefillV3' IS DISTINCT FROM 'true' AND m\."invoiceType" IN \('5\.1','5\.2'\)/);
  assert.match(sync,/providerLinesPrefillV6' IS DISTINCT FROM 'true' AND m\."invoiceType"='2\.1'/);
});

import {verifyAirtimeOriginalIdentity,isAirtimeAggregateXml} from '../src/mydata-original.js';
test('issuer VAT printed only as image is accepted only when the download proved it by header OCR',()=>{
  const row={mark:'400016414421066',issuerVat:'999211633',counterpartVat:'802387132',series:'00',documentNumber:'62218'};
  const layer='Δελτίο Αποστολής 062218 802387132 400016414421066';
  assert.throws(()=>verifyAirtimeOriginalIdentity(layer,row));
  assert.throws(()=>verifyAirtimeOriginalIdentity(layer,{...row,rawPayload:{originalIdentityVerified:true,originalIdentityWarning:'x'}}));
  assert.doesNotThrow(()=>verifyAirtimeOriginalIdentity(layer,{...row,rawPayload:{originalIdentityVerified:true}}));
  assert.doesNotThrow(()=>verifyAirtimeOriginalIdentity(layer,{...row,identityVerified:true}));
  assert.throws(()=>verifyAirtimeOriginalIdentity(layer.replace('400016414421066','400016414421067'),{...row,identityVerified:true}));
  assert.throws(()=>verifyAirtimeOriginalIdentity(layer.replace('802387132','802387133'),{...row,identityVerified:true}));
  assert.doesNotThrow(()=>verifyAirtimeOriginalIdentity(layer+' 999211633',row));
});

test('airtime XML: one or several bare category-7 aggregates must add up to the myDATA net',()=>{
  const line=(n,net,extra={})=>({lineNumber:n,itemCode:'',description:'',netValue:net,vatCategory:7,vatAmount:0,...extra});
  // 62178 (ΔΡΑΚΟΥ): exemption 6 + exemption 21.
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91)],232.14),true);
  assert.equal(isAirtimeAggregateXml([line(1,93.78)],93.78),true);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91)],232.15),false);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(3,15.91)],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91,{vatCategory:1})],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91,{vatAmount:0.5})],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91,{description:'ΚΑΡΤΑ'})],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,216.23),line(2,15.91,{itemCode:'123'})],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,232.14),line(2,0)],232.14),false);
  assert.equal(isAirtimeAggregateXml([line(1,null)],0),false);
  assert.equal(isAirtimeAggregateXml([],0),false);
});

test('reads the truncated 9-character unit price of a 100 € card (00 59835 ΔΡΑΚΟΥ)',()=>{
  const rows=[
    row('514119','2','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ COSMOTE (15,00)','15,000000','30,00','29,84','0,16','01500-00'),
    row('514124','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ F2G 15 (15,00)','15,000000','15,00','14,97','0,03','01500-00'),
    row('514116','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (100,00)','100,00000','100,00','98,20','1,80','10000-00'),
    row('514112','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (25,00)','25,000000','25,00','24,55','0,45','02500-00'),
    row('514114','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE (50,00)','50,000000','50,00','49,10','0,90','05000-00'),
    row('514106','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (','10,000000','10,00','9,82','0,18','01000-00'),
    row('514167','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ PAYSAFE CLASSIC (','5,000000','5,00','4,91','0,09','00500-00'),
    row('514229','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ VODAFONE (16,00)','16,000000','16,00','15,91','0,09','01600-00'),
    row('514113','1','ΧΡΟΝΟΣ ΟΜΙΛΙΑΣ VODAFONE (20,00)','20,000000','20,00','19,89','0,11','02000-00'),
  ];
  const text=doc(rows,'267,19 0,00 0,00 267,19 271,00 3,81 0,00 267,19 267,19 444,15 711,34');
  const parsed=parseEpsilonAirtimeLines(text,1,{netAmount:267.19,vatAmount:0,grossAmount:267.19});
  assert.equal(parsed?.lines.length,9);
  assert.deepEqual(parsed.lines[2].itemCode,'514116');
  assert.equal(parsed.lines[2].netAmount,98.2);
  assert.equal(parsed.totalGross,267.19);
  // A truncated price that does not fill the column, or does not reconcile, is rejected.
  assert.equal(parseEpsilonAirtimeLines(text.replace('100,00000','100,0000'),1,{netAmount:267.19,vatAmount:0,grossAmount:267.19}),null);
  assert.equal(parseEpsilonAirtimeLines(text.replace('100,00000','101,00000'),1,{netAmount:267.19,vatAmount:0,grossAmount:267.19}),null);
});
