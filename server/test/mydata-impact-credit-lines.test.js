import test from 'node:test';
import assert from 'node:assert/strict';
import {parseImpactCreditLines} from '../src/lib/mydata-impact-credit-lines.js';

const header='Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 M.M (2) Μονάδα μέτρησης EN Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Εκπτ . 2 % Εκπτ . 2 Εκπτ . 3 % Εκπτ . 3 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
const line='101 Προϊόν δοκιμής 1,00 Τεμάχια 1,00 Τεμάχια H87 1,00 -100,00 -1,00 0,00 0,00 0,00 0,00 2,00 -1,00 13 0,26 2,26';
const footer='Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 4,00 Σύνολο Φ . Π . Α 0,52 Συνολική Αξία 4,52';
const text=[header,line,header,line.replace('101','102'),footer].join('\n');
const totals={netAmount:4,vatAmount:0.52,grossAmount:4.52};

test('reads two Impact credit pages and preserves positive net from signed printed discounts',()=>{
  const parsed=parseImpactCreditLines(text,2,totals);
  assert.deepEqual(parsed?.lines.map(x=>[x.itemCode,x.quantity,x.netAmount,x.vatAmount,x.grossAmount]),[
    ['101',1,2,0.26,2.26],['102',1,2,0.26,2.26]
  ]);
});

test('rejects missing pages, inconsistent identities of columns and unmatched summary totals',()=>{
  assert.equal(parseImpactCreditLines(text,1,totals),null);
  assert.equal(parseImpactCreditLines(text.replace('2,00 -1,00 13','2,00 1,00 13'),2,totals),null);
  assert.equal(parseImpactCreditLines(text.replace('0,26 2,26','0,26 2,56'),2,totals),null);
  assert.equal(parseImpactCreditLines(text,2,{...totals,grossAmount:4.62}),null);
});

// ΠΤΠ1 8592 (MARK 400016405754365): alphanumeric item codes, positive printed
// discounts, cartons as secondary unit; one page, five rows.
test('reads Impact credit rows with letter-prefixed item codes and positive discounts',()=>{
  const rows=[
    'AR20101486 STARBUCKS CHOCOLATE 220ML 3,00 Τεμάχια 0,30 Κιβώτια H87 2,08 20,00 1,25 0,00 0,00 0,00 0,00 4,99 1,25 13 0,65 5,64',
    'AR338089 STARBUCKS PISTACHIO SUMMER ESCAPE 220ML 4,00 Τεμάχια 0,40 Κιβώτια H87 2,08 20,00 1,66 0,00 0,00 0,00 0,00 6,66 1,66 13 0,87 7,53',
    'AR20101342 ARLA PROTEIN SHAKE ΣΟΚΟΛΑΤΑ BCAA 250ML 1,00 Τεμάχια 0,13 Κιβώτια H87 1,78 15,00 0,27 0,00 0,00 0,00 0,00 1,51 0,27 13 0,20 1,71',
    'AR338363 STARBUCKS PROTEIN LATTE 330ML 2,00 Τεμάχια 0,25 Κιβώτια H87 2,03 20,00 0,81 0,00 0,00 0,00 0,00 3,25 0,81 13 0,42 3,67',
    'AR338362 STARBUCKS PROTEIN CARAMEL HAZEL. 330ML 2,00 Τεμάχια 0,25 Κιβώτια H87 2,03 20,00 0,81 0,00 0,00 0,00 0,00 3,25 0,81 13 0,42 3,67'
  ];
  const credit=[header,...rows,'Εκπτώσεις / Χρεώσεις Ποσοστό 0,00 Σύνολο Εκπτώσεων 4,80 Σύνολο Καθαρού Ποσού 19,66 Σύνολο Φ . Π . Α 2,56 Συνολική Αξία 22,22'].join('\n');
  const sums={netAmount:19.66,vatAmount:2.56,grossAmount:22.22};
  const parsed=parseImpactCreditLines(credit,1,sums);
  assert.deepEqual(parsed?.lines.map(x=>[x.itemCode,x.quantity,x.netAmount,x.vatAmount,x.grossAmount]),[
    ['AR20101486',3,4.99,0.65,5.64],['AR338089',4,6.66,0.87,7.53],['AR20101342',1,1.51,0.2,1.71],
    ['AR338363',2,3.25,0.42,3.67],['AR338362',2,3.25,0.42,3.67]
  ]);
  assert.equal(parsed.lines[2].description,'ARLA PROTEIN SHAKE ΣΟΚΟΛΑΤΑ BCAA 250ML');
  assert.equal(parseImpactCreditLines(credit.replace('AR20101486','STARBUCKS'),1,sums),null);
  assert.equal(parseImpactCreditLines(credit.replace('4,99 1,25 13','4,98 1,25 13'),1,sums),null);
});

// 27/12/2026: Greek-prefixed code split by pdf.js («Κ -4055934»), positive 50% discount (synthetic row).
test('reads Impact credit rows whose Greek-prefixed item code is split in two tokens',()=>{
  const row='Κ -1000001 ΚΑΦΕΣ ΔΟΚΙΜΗΣ 250GR 10,00 Τεμάχια 1,00 Κιβώτια H87 5,00 50,00 25,00 0,00 0,00 0,00 0,00 25,00 25,00 13 3,25 28,25';
  const credit=[header,row,'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 25,00 Σύνολο Φ . Π . Α 3,25 Συνολική Αξία 28,25'].join('\n');
  const parsed=parseImpactCreditLines(credit,1,{netAmount:25,vatAmount:3.25,grossAmount:28.25});
  assert.deepEqual(parsed?.lines.map(x=>[x.itemCode,x.description,x.quantity,x.netAmount]),[['Κ-1000001','ΚΑΦΕΣ ΔΟΚΙΜΗΣ 250GR',10,25]]);
  assert.equal(parseImpactCreditLines(credit.replace('Κ -1000001','ΚΑ -1000001'),1,{netAmount:25,vatAmount:3.25,grossAmount:28.25}),null);
});

// 27/12/2026: template without the second unit «M.M (2)» column and dotted codes (synthetic rows).
test('reads Impact credit template without the second unit column',()=>{
  const short=header.replace('Ποσότητα 2 M.M (2) Μονάδα','Ποσότητα 2 Μονάδα');
  const rows=['600.001 ΜΠΙΣΚΟΤΟ ΔΟΚΙΜΗΣ 150g 2,00 Τεμάχια 0,00 H87 1,00 0,00 0,00 0,00 0,00 0,00 0,00 2,00 0,00 13 0,26 2,26',
    '600.002 2 CRACK ΔΟΚΙΜΗΣ 190g 3,00 Τεμάχια 0,00 H87 1,00 0,00 0,00 0,00 0,00 0,00 0,00 3,00 0,00 13 0,39 3,39'];
  const sums={netAmount:5,vatAmount:0.65,grossAmount:5.65};
  const credit=[short,...rows,'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 5,00 Σύνολο Φ . Π . Α 0,65 Συνολική Αξία 5,65'].join('\n');
  assert.deepEqual(parseImpactCreditLines(credit,1,sums)?.lines.map(x=>[x.itemCode,x.description,x.quantity,x.netAmount,x.grossAmount]),
    [['600.001','ΜΠΙΣΚΟΤΟ ΔΟΚΙΜΗΣ 150g',2,2,2.26],['600.002','2 CRACK ΔΟΚΙΜΗΣ 190g',3,3,3.39]]);
  // A second unit name in the short template, or a mix of both templates, is refused.
  assert.equal(parseImpactCreditLines(credit.replace('2,00 Τεμάχια 0,00 H87','2,00 Τεμάχια 0,00 Κιβώτια H87'),1,sums),null);
  assert.equal(parseImpactCreditLines([header,short].join('\n')+'\n'+credit,2,sums),null);
});

// 27/12/2026: Impact 1.1 invoice template (e.g. ΤΙΜ 1261): no unit-code column, units «Πακέτο» /
// «Τεμάχιο» with a «Κούτα» second unit, rounded unit price and a totals-only last page (synthetic rows).
test('reads Impact invoice rows in packs and pieces with a totals-only last page',()=>{
  const invoiceHeader=header.replace('M.M (2) Μονάδα μέτρησης EN Τιμή','M.M (2) Τιμή');
  const rows=['2001 ΣΤΙΚ ΔΟΚΙΜΗΣ MINT 20mg (6) 3,00 Πακέτο 3,00 Πακέτο 6,06 0,00 0,00 0,00 0,00 0,00 0,00 18,17 0,00 24 4,36 22,53',
    '2002 ΦΙΛΤΡΑ ΔΟΚΙΜΗΣ 48\'s 20,00 Τεμάχιο 1,00 Κούτα 0,27 0,00 0,00 0,00 0,00 0,00 0,00 5,32 0,00 24 1,28 6,60'];
  const sums={netAmount:23.49,vatAmount:5.64,grossAmount:29.13};
  const invoice=[invoiceHeader,...rows,'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 23,49 Σύνολο Φ . Π . Α 5,64 Συνολική Αξία 29,13'].join('\n');
  assert.deepEqual(parseImpactCreditLines(invoice,2,sums)?.lines.map(x=>[x.itemCode,x.description,x.quantity,x.netAmount,x.vatAmount]),
    [['2001','ΣΤΙΚ ΔΟΚΙΜΗΣ MINT 20mg (6)',3,18.17,4.36],['2002',"ΦΙΛΤΡΑ ΔΟΚΙΜΗΣ 48's",20,5.32,1.28]]);
  assert.ok(parseImpactCreditLines(invoice,1,sums));
  // Two pages without a header, an unknown unit, or a price error beyond half a cent per unit are refused.
  assert.equal(parseImpactCreditLines(invoice,3,sums),null);
  assert.equal(parseImpactCreditLines(invoice.replace('20,00 Τεμάχιο 1,00 Κούτα','20,00 Λίτρο 1,00 Κούτα'),1,sums),null);
  assert.equal(parseImpactCreditLines(invoice.replace('20,00 Τεμάχιο 1,00 Κούτα 0,27','20,00 Τεμάχιο 1,00 Κούτα 0,28'),1,sums),null);
});

// 28/12/2026: template without the second quantity and unit code (GLYKAKI 5ΠΤΔ), two-item codes
// «ΓΛ 015» (synthetic rows).
test('reads Impact credit template without the second quantity column',()=>{
  const short=header.replace('Ποσότητα M.M. Ποσότητα 2 M.M (2) Μονάδα μέτρησης EN Τιμή','Ποσότητα M.M. M.M (2) Τιμή');
  const rows=['ΓΛ 901 ΠΑΣΤΑ ΔΟΚΙΜΗΣ 150 ΓΡ 1,00 Τεμάχια Τεμάχια 1,99 0,00 0,00 0,00 0,00 0,00 0,00 1,99 0,00 13 0,26 2,25',
    'ΓΛ 902 ΚΕΪΚ ΔΟΚΙΜΗΣ 200 ΓΡ 2,00 Τεμάχια Τεμάχια 1,85 0,00 0,00 0,00 0,00 0,00 0,00 3,70 0,00 13 0,48 4,18'];
  const sums={netAmount:5.69,vatAmount:0.74,grossAmount:6.43};
  const credit=[short,...rows,'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 5,69 Σύνολο Φ . Π . Α 0,74 Συνολική Αξία 6,43'].join('\n');
  assert.deepEqual(parseImpactCreditLines(credit,1,sums)?.lines.map(x=>[x.itemCode,x.description,x.quantity,x.netAmount,x.vatAmount]),
    [['ΓΛ 901','ΠΑΣΤΑ ΔΟΚΙΜΗΣ 150 ΓΡ',1,1.99,0.26],['ΓΛ 902','ΚΕΪΚ ΔΟΚΙΜΗΣ 200 ΓΡ',2,3.7,0.48]]);
  assert.equal(parseImpactCreditLines(credit.replace('2,00 Τεμάχια Τεμάχια 1,85','2,00 Τεμάχια Τεμάχια 1,95'),1,sums),null);
});

// 28/12/2026: ΠΡΑΤΤΕΙΝ / ΛΕΥΚΑΔΙΤΗΣ / ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ units: container quantities (fractional box,
// «6 ΤΕΜΑΧΙΑ») are stored as the printed whole pieces; «Display Box» and split codes (synthetic rows).
test('reads Impact container rows as printed pieces and multi-word units',()=>{
  const rows=['99-19- 901-0 ΜΠΙΣΚΟΤΟ ΔΟΚΙΜΗΣ 64G X14T 0,642857 ΚΙΒΩΤΙΟ 9,00 ΤΕΜΑΧΙΟ XIB 12,32 30,00 2,38 0,00 0,00 0,00 0,00 5,54 2,38 13 0,72 6,26',
    '20-21- 902-0 ΤΣΑΪ ΔΟΚΙΜΗΣ 500ML 2*6PACK 5,00 6 ΤΕΜΑΧΙΑ 30,00 ΤΕΜΑΧΙΟ H87 8,70 35,00 15,22 0,00 0,00 0,00 0,00 28,28 15,22 13 3,68 31,96',
    '10000903 Τσίχλα δοκιμής (12 τεμ .) 2,00 Display Box 0,12 Κιβώτια H87 0,35 0,00 0,00 0,00 0,00 0,00 0,00 0,69 0,00 13 0,09 0,78',
    '904 Σοκοφρέτα δοκιμής 38g. 3,00 ST 0,30 Κυτίο H87 4,07 14,99 1,83 15,03 1,56 0,00 0,00 8,82 3,39 13 1,15 9,97'];
  const sums={netAmount:43.33,vatAmount:5.64,grossAmount:48.97};
  const credit=[header,...rows,'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 43,33 Σύνολο Φ . Π . Α 5,64 Συνολική Αξία 48,97'].join('\n');
  assert.deepEqual(parseImpactCreditLines(credit,1,sums)?.lines.map(x=>[x.itemCode,x.quantity,x.netAmount,x.vatAmount]),
    [['99-19-901-0',9,5.54,0.72],['20-21-902-0',30,28.28,3.68],['10000903',2,0.69,0.09],['904',3,8.82,1.15]]);
  // A container without whole printed pieces, or more decimals without a container, is refused.
  assert.equal(parseImpactCreditLines(credit.replace('9,00 ΤΕΜΑΧΙΟ XIB','9,50 ΤΕΜΑΧΙΟ XIB'),1,sums),null);
  assert.equal(parseImpactCreditLines(credit.replace('3,00 ST 0,30','3,001 ST 0,30'),1,sums),null);
});

// 29/12/2026: Softone templates without the second unit and without the unit code (FLINT ΠΤ 732),
// a «ΔΕΜΑ» second unit (ΠΤ 2431), a zero second quantity (ΠΡΟΤΥΠΟ ΚΕΝΤΡΟ ΛΧ 7190), item codes with
// two dots (21.537.1) and «ΓΛ 015» codes in the full template (5ΠΤΔ 1225). Synthetic rows.
test('reads Impact templates without second unit and unit code, ΔΕΜΑ, zero second quantity and dotted codes',()=>{
  const plainHeader='Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Εκπτ . 2 % Εκπτ . 2 Εκπτ . 3 % Εκπτ . 3 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
  const plain=[plainHeader,'ABC084 ΠΑΞΙΜΑΔΙ ΔΟΚΙΜΗΣ 90g 6,00 Τεμάχια 0,00 1,48 23,00 2,04 0,00 0,00 0,00 0,00 6,84 2,04 13 0,89 7,73',
    'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 6,84 Σύνολο Φ . Π . Α 0,89 Συνολική Αξία 7,73'].join('\n');
  assert.deepEqual(parseImpactCreditLines(plain,1,{netAmount:6.84,vatAmount:0.89,grossAmount:7.73})?.lines.map(x=>[x.itemCode,x.quantity,x.netAmount]),[['ABC084',6,6.84]]);
  const mixed=[header,
    '21.537.1 ΚΡΟΥΑΣΑΝ ΔΟΚΙΜΗΣ 36,00 Τεμάχια 1,00 Κιβώτια H87 1,40 15,00 7,56 0,00 0,00 0,00 0,00 42,84 7,56 13 5,57 48,41',
    'ΓΛ 015 ΠΑΣΤΑ ΔΟΚΙΜΗΣ 2,00 Τεμάχια 2,00 Τεμάχια H87 1,99 0,00 0,00 0,00 0,00 0,00 0,00 3,98 0,00 13 0,52 4,50',
    'ANXA00026 ΧΑΡΤΙ ΔΟΚΙΜΗΣ 4,00 Τεμάχια 2,00 ΔΕΜΑ H87 8,60 0,00 0,00 0,00 0,00 0,00 0,00 34,40 0,00 24 8,26 42,66',
    '1227 ΚΡΑΚΕΡ ΔΟΚΙΜΗΣ 3,00 ST 0,00 Κυτίο H87 3,87 10,59 1,23 15,03 1,56 9,98 0,88 7,94 3,67 13 1,03 8,97',
    'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 89,16 Σύνολο Φ . Π . Α 15,38 Συνολική Αξία 104,54'].join('\n');
  assert.deepEqual(parseImpactCreditLines(mixed,1,{netAmount:89.16,vatAmount:15.38,grossAmount:104.54})?.lines.map(x=>[x.itemCode,x.quantity,x.netAmount,x.vatRate]),[
    ['21.537.1',36,42.84,13],['ΓΛ 015',2,3.98,13],['ANXA00026',4,34.4,24],['1227',3,7.94,13],
  ]);
  // A wrong net is refused in the new template too.
  assert.equal(parseImpactCreditLines(plain.replace('6,84 2,04 13','6,94 2,04 13'),1,{netAmount:6.84,vatAmount:0.89,grossAmount:7.73}),null);
});

// 29/12/2026: rows in «Κιλά» (ΦΕΛΛΑΧΙΔΗΣ ΠΤ 31, VF PLUS ΠΤ 2458, 801910289 ΤΔΑ 129) keep the kilograms and
// are marked KG; the draft keeps them unmatched until a compatible item is confirmed. Synthetic rows.
test('reads Impact rows in kilograms and marks them KG',()=>{
  const sums={netAmount:60.10,vatAmount:7.81,grossAmount:67.91};
  const credit=[header,
    '21.537.1 ΚΡΟΥΑΣΑΝ ΔΟΚΙΜΗΣ 36,00 Τεμάχια 1,00 Κιβώτια H87 1,40 15,00 7,56 0,00 0,00 0,00 0,00 42,84 7,56 13 5,57 48,41',
    '15.008.0 ΚΡΟΥΑΣΙΝΙ ΔΟΚΙΜΗΣ (10kg) 2,50 Κιλά 1,00 Κιβώτια H87 8,12 15,00 3,04 0,00 0,00 0,00 0,00 17,26 3,04 13 2,24 19,50',
    'Εκπτώσεις / Χρεώσεις Σύνολο Καθαρού Ποσού 60,10 Σύνολο Φ . Π . Α 7,81 Συνολική Αξία 67,91'].join('\n');
  assert.deepEqual(parseImpactCreditLines(credit,1,sums)?.lines.map(x=>[x.itemCode,x.quantity,x.unit,x.printedMeasureUnit,x.netAmount]),[
    ['21.537.1',36,'τεμ.',undefined,42.84],['15.008.0',2.5,'κιλά','KG',17.26]]);
  // The kilograms must still reconcile with price, discount and net.
  assert.equal(parseImpactCreditLines(credit.replace('2,50 Κιλά 1,00 Κιβώτια H87 8,12','2,60 Κιλά 1,00 Κιβώτια H87 8,12'),1,sums),null);
  // Other measured units stay unread.
  assert.equal(parseImpactCreditLines(credit.replace('2,50 Κιλά','2,50 Λίτρα'),1,sums),null);
});

// 30/12/2026: ΚΑΛΑΜΑΙΑ (1ΠΠΛ 86141) prints only the first discount, units «TEM»/«KIB», and codes
// split after the dash («RAW-J- 6444», «BM- 042701»). Synthetic rows in the printed token order.
test('reads the Impact template with a single discount column and TEM/KIB units',()=>{
  const oneHeader='Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 M.M (2) Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
  const sums={netAmount:15.91,vatAmount:2.07,grossAmount:17.98};
  const credit=[oneHeader,
    'BRG-6258 ΜΠΡΙΟΣ ΔΟΚΙΜΗΣ 8/300G# 4,00 TEM 0,50 KIB 3,41 24,00 3,27 10,37 3,27 13 1,35 11,72',
    'RAW-J- 6444 ΧΥΜΟΣ ΔΟΚΙΜΗΣ 8/250ML # 3,00 TEM 0,38 KIB 2,43 24,00 1,75 5,54 1,75 13 0,72 6,26',
    'Εκπτώσεις / Χρεώσεις Περιγραφή Ποσό Σύνολο Καθαρού Ποσού 15,91 Σύνολο Φ . Π . Α 2,07 Συνολική Αξία 17,98'].join('\n');
  assert.deepEqual(parseImpactCreditLines(credit,1,sums)?.lines.map(x=>[x.itemCode,x.description,x.quantity,x.netAmount,x.vatAmount]),[
    ['BRG-6258','ΜΠΡΙΟΣ ΔΟΚΙΜΗΣ 8/300G#',4,10.37,1.35],['RAW-J-6444','ΧΥΜΟΣ ΔΟΚΙΜΗΣ 8/250ML #',3,5.54,0.72]]);
  // A wrong discount, a third template column, or a wrong net are refused.
  assert.equal(parseImpactCreditLines(credit.replace('24,00 3,27 10,37','24,00 3,17 10,37'),1,sums),null);
  assert.equal(parseImpactCreditLines(credit.replace('4,00 TEM 0,50 KIB','4,00 TEM 0,50 Λίτρα'),1,sums),null);
  assert.equal(parseImpactCreditLines(credit.replace('10,37 3,27 13 1,35','10,47 3,27 13 1,35'),1,sums),null);
});
