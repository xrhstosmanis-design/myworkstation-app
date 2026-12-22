import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEntersoftLines} from '../src/lib/mydata-entersoft-lines.js';

// Token layout of Entersoft originals delivered through e-invoicing.gr
// (ΚΑΠΝΟΠΟΛΙΣ, 12/2026): words of a row are separated by "\n \n", rows by "\n\n".
const tok=s=>s.split(' ').join('\n \n');
const HEADER='ΚΩΔΙΚΟΣ ΠΕΡΙΓΡΑΦΗ Μ/Μ ΠΟΣΟΤΗΤΑ ΤΙΜΗ ΜΟΝ. ΑΞΙΑ ΠΡΟ ΕΚΠΤ.1 ΕΚΠΤ.2 ΕΚΠΤ.€ ΤΕΛΙΚΗ ΑΞΙΑ ΦΠΑ%';
const headerTokens=['ΚΩΔΙΚΟΣ','ΠΕΡΙΓΡΑΦΗ','Μ/Μ','ΠΟΣΟΤΗΤΑ','ΤΙΜΗ ΜΟΝ.','ΑΞΙΑ ΠΡΟ','ΕΚΠΤ.1','ΕΚΠΤ.2','ΕΚΠΤ.€','ΤΕΛΙΚΗ ΑΞΙΑ','ΦΠΑ%'].join('\n \n');
const TOTALS=['ΚΑΘΑΡΗ ΑΞΙΑ','% ΦΠΑ','ΑΞΙΑ ΦΠΑ','ΑΞΙΑ ΠΡΟ','ΕΚΠΤΩΣΗ','ΑΞΙΑ ΜΕΤΑ','ΣΥΝΟΛΟ ΦΠΑ','ΓΕΝΙΚΟ ΣΥΝΟΛΟ','ΤΕΛΙΚΗ ΑΞΙΑ','ΠΡΟΗΓ. ΥΠΟΛΟΙΠΟ','ΝΕΟ ΥΠΟΛΟΙΠΟ'].join('\n \n');
const page=(n,of,rows,number)=>['ΣΤΟΙΧΕΙΑ ΣΥΜΒΑΛΛΟΜΕΝΟΥ','',tok('ΚΩΔΙΚΟΣ 11100419'),'',tok('Α.Φ.Μ. 802462100'),'',headerTokens,'',
  tok('ΚΑΠΝΟΠΟΛΙΣ ΑΦΜ: - 997669345'),'',tok(`Τιμολόγιο Πώλησης - Δελτίο αποστολής ΤΔΑ-${number} 02/12/2026`),'',`${n}/${of}`,'',...rows.flatMap(r=>[tok(r),''])].join('\n');
const doc=(pages,footer,number='1576044')=>[...pages.map((rows,i)=>page(i+1,pages.length,rows,number)),'#______________________________#','',TOTALS,'',
  ...footer.map(line=>tok(line)),'',tok('Πάροχος: ENTERSOFTONE Α.Ε.')].join('\n');

const r1576044=['5403593 VUSE 1 POD CREAMY TOBBACO 20mg (Π.Λ.Τ. 3,00) X1 ΤΕΜ. 6,00 2,13167 12,790 0,00 12,79 24',
  '5402940 VUSE GO 2.0 PEN 1K STRAWBERRY ICE 20mg (Π.Λ.Τ. 8,00) X1 ΤΕΜ. 5,00 4,95200 24,760 0,00 24,76 24'];
const f1576044=['37,55 24,00 9,01 37,55 0,00 37,55 9,01 46,56 46,56 -1.966,42 -1.919,86','0,00 0,00 0,00','0,00 0,00 0,00 ΣΥΝ. ΠΟΣΟΤΗΤΑ 11,00 ΣΥΝ. ΒΑΡΟΣ'];

test('reads a one-page Entersoft invoice and reconciles to myDATA (ΤΔΑ-1576044)',()=>{
  const parsed=parseEntersoftLines(doc([r1576044],f1576044),1,{netAmount:37.55,vatAmount:9.01,grossAmount:46.56},[{rate:24,net:37.55,vat:9.01}]);
  assert.deepEqual(parsed?.lines.map(l=>[l.itemCode,l.quantity,l.netAmount,l.vatRate,l.vatAmount]),[['5403593',6,12.79,24,3.07],['5402940',5,24.76,24,5.94]]);
  assert.equal(parsed.lines[0].description,'VUSE 1 POD CREAMY TOBBACO 20mg (Π.Λ.Τ. 3,00)');
  assert.equal(parsed.totalGross,46.56);
});

// Two pages, VAT exempt tobacco, with single discounts (ΤΔΑ-1575647, rows abridged).
const p1=['1780 DUNHILL FINE CUT BLUE 20\'s (5.10) *TTT* ΤΕΜ 10,00 4,85700 48,570 0,00 48,57 0',
  '1921 DAVIDOFF GOLD 20\'s (4,60 ) *TTT* ΤΕΜ 20,00 4,36800 87,360 0,00 87,36 0',
  '1321 KARELIA 100\' BLUE (4,00) *TTT* ΤΕΜ 30,00 3,86633 115,990 0,00 115,99 0'];
const p2=['1305 # AL CAPONE FLAME FILTER 18s (7,40) *TTT* X1 ΤΕΜ. 3,00 7,40000 22,200 12,00 2,66 19,54 0',
  '0280163 TOSCANO CLASSICO 5s (12.00) *TTT* ΤΕΜ 2,00 12,00000 24,000 14,50 3,48 20,52 0'];
// 48,57+87,36+115,99+19,54+20,52 = 291,98 ; value 298,12 ; discount 6,14
const fTwo=['291,98 0,00 0,00 298,12 6,14 291,98 0,00 291,98 291,98 -2.391,54 -2.099,56','0,00 0,00 0,00','0,00 0,00 0,00 ΣΥΝ. ΠΟΣΟΤΗΤΑ 65,00 ΣΥΝ. ΒΑΡΟΣ'];
const tTwo={netAmount:291.98,vatAmount:0,grossAmount:291.98}, gTwo=[{rate:0,net:291.98,vat:0}];

test('reads rows over two pages, with discounts and leading-zero codes',()=>{
  const parsed=parseEntersoftLines(doc([p1,p2],fTwo,'1575647'),2,tTwo,gTwo);
  assert.equal(parsed?.lines.length,5);
  assert.deepEqual(parsed.lines.slice(3).map(l=>[l.itemCode,l.quantity,l.netAmount,l.vatAmount]),[['1305',3,19.54,0],['0280163',2,20.52,0]]);
  assert.equal(parsed.lines[3].description,'# AL CAPONE FLAME FILTER 18s (7,40) *TTT*');
});

test('two VAT groups (ΤΔΑ-1580875): per-line VAT adds up to each printed group',()=>{
  const rows=['5403455 FLORINA ICE TEA 500ml ΡΟΔΑΚΙΝΟ & ΦΡΟΥΤΑ ΤΟΥ ΠΑΘΟΥΣ ΠΡΑΣΙΝΟ X1 ΤΕΜ. 12,00 0,70000 8,400 0,00 8,40 13',
    '5403454 FLORINA ICE TEA 500ml. ΛΑΙΜ & ΜΕΝΤΑ X1 ΤΕΜ. 12,00 0,70000 8,400 0,00 8,40 13',
    '2537 SWAN FILTER TIPS 120T. EXTRA SLIM X1 ΤΕΜ. 20,00 0,43000 8,600 0,00 8,60 24',
    '2141 OLD HOLBORN FILTER TIPS X1 ΤΕΜ. 40,00 0,26550 10,620 0,00 10,62 24',
    '071206 EVANS ΠΙΠΑΚΙΑ SUPER SLIMS ΤΕΜ 30,00 0,29000 8,700 0,00 8,70 24',
    '5403107 BLU BAR 20mg/ml/1000 PUFFS BLUEBERRY SOUR RAZZ X1 ΤΕΜ. 5,00 5,05000 25,250 0,00 25,25 24',
    '5402879 BLU BAR 20mg/ml/1000 PUFFS STRAWBERRY ICE X1 ΤΕΜ. 3,00 5,05000 15,150 0,00 15,15 24',
    '5402881 BLU BAR 20mg/ml/1000 PUFFS KIWI PASSIONFRUIT X1 ΤΕΜ. 3,00 5,05000 15,150 0,00 15,15 24',
    '5403422 BLU BAR ZERO 0mg/ml/1000 PUFFS STRAWBERRY ICE X1 ΤΕΜ. 3,00 5,05000 15,150 0,00 15,15 24',
    '2114 RIZLA+ ROLLING PAPERS SILVER 50\' X1 ΤΕΜ. 100,00 0,17580 17,580 0,00 17,58 24'];
  const footer=['16,80 13,00 2,18 133,00 0,00 133,00 30,08 163,08 163,08 2.011,43 2.174,51','116,20 24,00 27,90','0,00 0,00 0,00 ΣΥΝ. ΠΟΣΟΤΗΤΑ 228,00 ΣΥΝ. ΒΑΡΟΣ'];
  const parsed=parseEntersoftLines(doc([rows],footer,'1580875'),1,{netAmount:133,vatAmount:30.08,grossAmount:163.08},
    [{rate:13,net:16.8,vat:2.18},{rate:24,net:116.2,vat:27.9}]);
  assert.equal(parsed?.lines.length,10);
  const sum=(rate,key)=>Math.round(parsed.lines.filter(l=>l.vatRate===rate).reduce((s,l)=>s+l[key]*100,0));
  assert.deepEqual([sum(13,'netAmount'),sum(13,'vatAmount'),sum(24,'netAmount'),sum(24,'vatAmount')],[1680,218,11620,2790]);
  assert.equal(parsed.lines[9].description,'RIZLA+ ROLLING PAPERS SILVER 50\'');
});

test('double discount columns (ΕΚΠΤ.1 and ΕΚΠΤ.2)',()=>{
  const rows=['5400001 ΠΡΟΪΟΝ Α X1 ΤΕΜ. 10,00 1,40700 14,070 16,49 15,00 4,08 9,99 13',
    '5400002 ΠΡΟΪΟΝ Β X1 ΤΕΜ. 4,00 1,93750 7,750 17,94 99,00 7,69 0,06 13',
    '5400003 ΠΡΟΪΟΝ Γ X1 ΤΕΜ. 17,00 0,92882 15,790 10,64 15,00 3,80 11,99 13'];
  const footer=['22,04 13,00 2,87 37,61 15,57 22,04 2,87 24,91 24,91 0,00 24,91','0,00 0,00 0,00','0,00 0,00 0,00 ΣΥΝ. ΠΟΣΟΤΗΤΑ 31,00 ΣΥΝ. ΒΑΡΟΣ'];
  const parsed=parseEntersoftLines(doc([rows],footer,'1577848'),1,{netAmount:22.04,vatAmount:2.87,grossAmount:24.91},[{rate:13,net:22.04,vat:2.87}]);
  assert.deepEqual(parsed?.lines.map(l=>[l.netAmount,l.vatAmount]),[[9.99,1.3],[0.06,0.01],[11.99,1.56]]);
});

test('fails closed on any mismatch',()=>{
  const ok=[doc([r1576044],f1576044),1,{netAmount:37.55,vatAmount:9.01,grossAmount:46.56},[{rate:24,net:37.55,vat:9.01}]];
  assert.ok(parseEntersoftLines(...ok));
  const bad=(text,...rest)=>parseEntersoftLines(text,...(rest.length?rest:ok.slice(1)));
  assert.equal(bad(ok[0].replace('12,790','12,800')),null,'qty × price ≠ value');
  assert.equal(bad(ok[0].replace('\n12,79\n','\n12,78\n')),null,'value − discount ≠ final');
  assert.equal(bad(ok[0],1,ok[2],[{rate:24,net:37.56,vat:9.01}]),null,'myDATA group net differs');
  assert.equal(bad(ok[0],1,ok[2],[{rate:13,net:37.55,vat:9.01}]),null,'wrong VAT category');
  assert.equal(bad(ok[0],1,ok[2],[{rate:24,net:37.55,vat:9.02}]),null,'myDATA group VAT differs from printed');
  assert.equal(bad(ok[0],2),null,'page count');
  assert.equal(bad(ok[0].replace('46,56\n \n46,56','46,57\n \n46,56')),null,'printed gross');
  assert.equal(bad(ok[0].replace('#______________________________#','ΑΓΝΩΣΤΟ\n\n#______________________________#')),null,'unused token in item area');
  // Missing a whole page row must fail through the totals.
  assert.equal(parseEntersoftLines(doc([p1,p2.slice(0,1)],fTwo,'1575647'),2,tTwo,gTwo),null);
  assert.ok(parseEntersoftLines(doc([p1,p2],fTwo,'1575647'),2,tTwo,gTwo));
});

import {readFileSync} from 'node:fs';
import {entersoftAggregateGroups} from '../src/mydata-original.js';

// Handwritten series ΤΔΑ-ΕΧ3 (ΤΔΑ-ΕΧ3-05392, ΠΑΝΟΡΜΟΥ): real stored text, abridged header.
const handwritten="ΣΤΟΙΧΕΙΑ ΣΥΜΒΑΛΛΟΜΕΝΟΥ\n\nΚΩΔΙΚΟΣ\n \n11301903\n\nΚΩΔΙΚΟΣ\n \nΠΕΡΙΓΡΑΦΗ\n \nΜ/Μ\n \nΠΟΣΟΤΗΤΑ\n \nΤΙΜΗ ΜΟΝ.\n \nΑΞΙΑ ΠΡΟ\n \nΕΚΠΤ.1\n \nΕΚΠΤ.2\n \nΕΚΠΤ.€\n \nΤΕΛΙΚΗ ΑΞΙΑ\n \nΦΠΑ%\n\nΕΙΔΟΣ ΠΑΡΑΣΤΑΤΙΚΟΥ\n\nΤΔΑ-ΕΧ3-05392\n \n23/11/2026\n\n1/1\n\n5403455\n \nFLORINA\n \nICE\n \nTEA\n \n500ml\n \nΡΟΔΑΚΙΝΟ\n \n&\n \nΦΡΟΥΤΑ\n \nΤΟΥ\n \nΠΑΘΟΥΣ\n \nΠΡΑΣΙΝΟ\n \nX1\n \nΤΕΜ.\n \n12,00\n \n0,70000\n \n8,400\n \n0,00\n \n8,40\n \n13\n\n5403456\n \nFLORINA\n \nICE\n \nTEA\n \n500ml.\n \nΦΡΟΥΤΑ\n \nΤΟΥ\n \nΔΑΣΟΥΣ\n \nΜΩΒ\n \nX1\n \nΤΕΜ.\n \n12,00\n \n0,70000\n \n8,400\n \n0,00\n \n8,40\n \n13\n\nΧΕΙΡΟΓΡΑΦΟ\n\nΗμ/νία:\n \n23/11/2026\n \n10:53\n\nΗμ/νία\nέκδοσης:\n\n23/11/2026\n21:21:01\n\n#______________________________#\n\nΚΑΘΑΡΗ ΑΞΙΑ\n \n% ΦΠΑ\n \nΑΞΙΑ ΦΠΑ\n \nΑΞΙΑ ΠΡΟ\n \nΕΚΠΤΩΣΗ\n \nΑΞΙΑ ΜΕΤΑ\n \nΣΥΝΟΛΟ ΦΠΑ\n \nΓΕΝΙΚΟ ΣΥΝΟΛΟ\n \nΤΕΛΙΚΗ ΑΞΙΑ\n \nΠΡΟΗΓ. ΥΠΟΛΟΙΠΟ\n \nΝΕΟ ΥΠΟΛΟΙΠΟ\n\n16,80\n \n13,00\n \n2,18\n \n16,80\n \n0,00\n \n16,80\n \n2,18\n \n18,98\n \n18,98\n \n0,00\n \n0,00\n\n0,00\n \n0,00\n \n0,00\n\n0,00\n \n0,00\n \n0,00\n \nΣΥΝ.\n \nΠΟΣΟΤΗΤΑ\n \n24,00\n \nΣΥΝ.\n \nΒΑΡΟΣ\n\nΕΙΣΠΡΑΧΘΗΚΕ ΣΕ ΜΕΤΡΗΤΑ ΤΟ ΠΟΣΟ €\n\nΠάροχος:\n \nENTERSOFTONE Α.Ε.";
const hwArgs=[1,{netAmount:16.8,vatAmount:2.18,grossAmount:18.98},[{rate:13,net:16.8,vat:2.18,category:2}]];
test('handwritten ΤΔΑ-ΕΧ invoice: the ΧΕΙΡΟΓΡΑΦΟ stamp before the end of items is accepted',()=>{
  const parsed=parseEntersoftLines(handwritten,...hwArgs);
  assert.ok(parsed);
  assert.deepEqual(parsed.lines.map(line=>[line.itemCode,line.quantity,line.netAmount,line.vatAmount]),[['5403455',12,8.4,1.09],['5403456',12,8.4,1.09]]);
  assert.equal(parsed.lines.reduce((sum,line)=>sum+line.grossAmount,0).toFixed(2),'18.98');
  // Only the exact stamp, only right before the end marker.
  assert.equal(parseEntersoftLines(handwritten.replace('Ημ/νία:','Ημ/νία'),...hwArgs),null);
  assert.equal(parseEntersoftLines(handwritten.replace('10:53','10:53\nΧ'),...hwArgs),null);
  assert.equal(parseEntersoftLines(handwritten.replace('\n\n#______________________________#','\n\nΑ\n\n#______________________________#'),...hwArgs),null);
});

test('XML groups: one bare aggregate per VAT category, adding up to the totals',()=>{
  const line=(n,net,vat,vatCategory,extra={})=>({lineNumber:n,itemCode:'',description:'',netValue:net,vatAmount:vat,vatCategory,...extra});
  const row={totalNet:133,totalVat:30.08};
  assert.deepEqual(entersoftAggregateGroups([line(1,16.8,2.18,2),line(2,116.2,27.9,1)],row)?.map(g=>[g.rate,g.net,g.vat,g.category]),[[13,16.8,2.18,2],[24,116.2,27.9,1]]);
  assert.equal(entersoftAggregateGroups([line(1,16.8,2.18,2),line(2,116.2,27.9,2)],row),null,'duplicate category');
  assert.equal(entersoftAggregateGroups([line(1,16.8,2.18,2),line(3,116.2,27.9,1)],row),null,'numbering');
  assert.equal(entersoftAggregateGroups([line(1,16.8,2.18,2),line(2,116.2,27.9,1,{description:'Χ'})],row),null,'described line');
  assert.equal(entersoftAggregateGroups([line(1,16.8,2.18,2),line(2,116.2,27.89,1)],row),null,'VAT total');
  assert.equal(entersoftAggregateGroups([line(1,2133.91,0,7)],{totalNet:2133.91,totalVat:0})?.[0].rate,0);
});

test('Entersoft reader is wired into prefill, preview and one scoped sync re-run',()=>{
  const original=readFileSync(new URL('../src/mydata-original.js',import.meta.url),'utf8');
  const preview=readFileSync(new URL('../src/lib/mydata-draft-source-lines.js',import.meta.url),'utf8');
  const sync=readFileSync(new URL('../src/routes/commerce-mydata-inbox.js',import.meta.url),'utf8');
  assert.match(original,/const pdf=await readEntersoftOriginal\(source,original\);/);
  assert.match(original,/String\(source\.invoiceType\)==='1\.1'&&!aggregatePdf/);
  assert.match(original,/'entersoftLinesPrefillV1',true\)/);
  assert.match(preview,/\?\?await readEntersoftOriginal\(source,/);
  assert.match(preview,/m\."invoiceType"='1\.1' AND m\."rawPayload"->>'xml' LIKE '%:\/\/e-invoicing\.gr\/%'/);
  assert.match(sync,/entersoftLinesPrefillV1' IS DISTINCT FROM 'true' AND m\."invoiceType"='1\.1'/);
});
