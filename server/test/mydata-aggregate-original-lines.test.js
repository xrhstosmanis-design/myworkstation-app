import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEntersoftReturnLines,parseIlydaLines,parseEpsilonCreditLines} from '../src/lib/mydata-aggregate-original-lines.js';
import {parseImpactCreditLines} from '../src/lib/mydata-impact-credit-lines.js';

// Text layers below are copied from the stored originals (pdfjs token order).
// ΔΕΛΗΔΑΚΗ ΜΑΡΙΝΑ ΠΤΔ26391 1070, e-invoicing.gr (Entersoft), 5.2, MARK 400016329919791.
const entersoft='Σχετικά Παραστατικά: ΚΩΔΙΚΟΣ ΠΕΡΙΓΡΑΦΗ ΜΜ ΠΟΣΟΤΗΤΑ ΤΙΜΗ ΜΟΝ. ΑΞΙΑ ΠΡΟ ΕΚΠΤ. ΕΚΠΤ. ΚΑΘΑΡΗ ΑΞΙΑ ΦΠΑ% '
  +'1000011 ΟΛΥ ΓΑΛΑ ΖΩΗΣ 1,7% 500ml PET ΤΕΜ 2,00 1,17 2,34 0,12 2,22 13% '
  +'1002297 ΟΛΥ ΓΙΑΟΥΡΤΙ ΑΓΕΛ ΣΤΡΑΓΓ 5% 3x200g ΣΕΤ 1,00 3,71 3,71 0,19 3,52 13% '
  +'1001197 ΟΛΥ ΧΥΜΟΣ ΨΥΓ ΡΟΔΙ‐ΜΗΛ‐ΣΤΑ 250ml ΤΕΜ 2,00 1,14 2,28 0,11 2,17 13% '
  +'1001200 ΟΛΥ ΧΥΜΟΣ ΨΥΓ 9 ΦΡΟΥΤΑ 250ml ΤΕΜ 4,00 1,14 4,56 0,23 4,33 13% '
  +'Αξία προ έκπτωσης 12,89EUR Έκπτωση 0,65EUR Επιβάρυνση 0,00EUR Καθαρή Αξία 12,24EUR Φ.Π.Α 1,59EUR ΤΕΛΙΚΗ ΑΞΙΑ 13,83EUR '
  +'ΑΝΑΛΥΣΗ ΦΠΑ ΦΠΑ% ΚΑΘΑΡΟ ΠΟΣΟ ΑΝΑ ΦΠΑ ΑΞΙΑ ΦΠΑ 13% 12,24EUR 1,59EUR ΣΤΟΙΧΕΙΑ ΠΛΗΡΩΜΗΣ';
const entersoftTotals={netAmount:12.24,vatAmount:1.59,grossAmount:13.83};

test('reads the Entersoft returns layout and spreads the printed VAT group exactly',()=>{
  const parsed=parseEntersoftReturnLines(entersoft,1,entersoftTotals);
  assert.deepEqual(parsed?.lines.map(l=>[l.itemCode,l.quantity,l.netAmount,l.vatRate,l.vatAmount]),[
    ['1000011',2,2.22,13,0.29],['1002297',1,3.52,13,0.46],['1001197',2,2.17,13,0.28],['1001200',4,4.33,13,0.56]]);
  assert.equal(parsed.lines[0].description,'ΟΛΥ ΓΑΛΑ ΖΩΗΣ 1,7% 500ml PET');
});

test('rejects Entersoft rows or totals that do not reconcile',()=>{
  assert.equal(parseEntersoftReturnLines(entersoft.replace('2,34 0,12 2,22','2,34 0,12 2,21'),1,entersoftTotals),null);
  assert.equal(parseEntersoftReturnLines(entersoft,1,{...entersoftTotals,netAmount:12.25}),null);
  assert.equal(parseEntersoftReturnLines(entersoft.replace('13% 12,24EUR 1,59EUR','13% 12,24EUR 1,69EUR'),1,entersoftTotals),null);
});

// ΣΤΕΦΑΝΙΔΗΣ 0 2936, vs.gr (ILYDA), 5.2, MARK 400016315120672.
const ilyda='Ανάλυση Κωδικός Περιγραφή Ποσότητα Μ.Μ. EN Τιμή Μον. Καθαρό (Προ εκπτ.) Επιβαρ. Εκπτ. Καθαρό ΦΠΑ Τελικό Φ.Π.Α. % '
  +'- ΕΚΠΤΩΣΗ ΤΖΙΡΟΥ 1.00 EA 491 491.00 0 0 491.00 63.83 554.83 13.00 '
  +'Ανάλυση Φ.Π.Α. Φ.Π.Α. % Καθαρό Ποσό ανά % Φ.Π.Α. Ποσό Φ.Π.Α. 13.00 491.00 63.83 Ανάλυση Συγκεντρωτικών Ποσών Νόμισμα EUR '
  +'Σύνολο Καθαρού Ποσού 491.00 Σύνολο Φ.Π.Α 63.83 ΠΛΗΡΩΤΕΟ ΠΟΣΟ ΠΕΛΑΤΗ 554.83';
const ilydaTotals={netAmount:491,vatAmount:63.83,grossAmount:554.83};

test('reads ILYDA vs.gr rows with dot decimals and a dash item code',()=>{
  const parsed=parseIlydaLines(ilyda,1,ilydaTotals);
  assert.deepEqual(parsed?.lines.map(l=>[l.itemCode,l.description,l.quantity,l.netAmount,l.vatRate,l.vatAmount]),[
    [null,'ΕΚΠΤΩΣΗ ΤΖΙΡΟΥ',1,491,13,63.83]]);
  assert.equal(parseIlydaLines(ilyda.replace('491.00 63.83 554.83','491.00 63.83 554.93'),1,ilydaTotals),null);
  assert.equal(parseIlydaLines(ilyda,1,{...ilydaTotals,grossAmount:555}),null);
  assert.equal(parseIlydaLines(ilyda,2,ilydaTotals),null);
});

// ΜΟΥΧΑΛΗΣ 00Ζ 4087 / 4002, Epsilon Digital format 8 turnover credits.
const epsilon=(row)=>'5:45 Πιστωτικό Τιμολόγιο Τζίρου 02/12/2026 004087 ΠΕΡΙΠΤΕΡΟ ΔΡΑΚΟΥ ΕΕ 802523158 Πιστωτικό Τιμολόγιο Τζίρου 03/12/2026 '+row+' ΤΕΜ';
test('reads one Epsilon format 8 credit row and verifies VAT against myDATA',()=>{
  const text=epsilon('001082 24,00 1 ΕΝΕΡΓΕΙΕΣ ΣΥΣΚΕΥΩΝ IQOS STORES 201,61000 201,61 ΤΕΜ 201,61 Κιβώτια:');
  const totals={netAmount:201.61,vatAmount:48.39,grossAmount:250};
  assert.deepEqual(parseEpsilonCreditLines(text,1,totals)?.lines.map(l=>[l.itemCode,l.description,l.quantity,l.netAmount,l.vatRate,l.vatAmount]),[
    ['001082','ΕΝΕΡΓΕΙΕΣ ΣΥΣΚΕΥΩΝ IQOS STORES',1,201.61,24,48.39]]);
  const exempt=epsilon('001081 0,00 1 ΕΝΕΡΓΕΙΕΣ HEETS IQOS STORES 10,000000 10,00 ΤΕΜ 10,00 Κιβώτια:');
  assert.equal(parseEpsilonCreditLines(exempt,1,{netAmount:10,vatAmount:0,grossAmount:10})?.lines[0].vatRate,0);
  assert.equal(parseEpsilonCreditLines(text,1,{...totals,vatAmount:40}),null);
  assert.equal(parseEpsilonCreditLines(text+' '+text.split(' Τζίρου 03/12/2026 ')[1].replace('001082','001083'),1,totals),null);
});

// DN GOODS ΠΤ 4182, einvoice.impact.gr template without the «Μονάδα μέτρησης EN» column.
test('reads the Impact credit template without unit code column and letter-suffixed codes',()=>{
  const header='Κωδικός Περιγραφή Ποσότητα M.M. Ποσότητα 2 M.M (2) Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Εκπτ . 2 % Εκπτ . 2 Εκπτ . 3 % Εκπτ . 3 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
  const rows=['0112C FITSPO FLAPJACK WALNUT 80g(12 τ ) 5,00 Τεμάχια 0,42 KYTIO 1,39 0,00 0,00 0,00 0,00 0,00 0,00 6,95 0,00 13 0,90 7,85',
    '0112E FITSPO FLAPJACK CHOCO CHIPS 80g(12 τ ) 1,00 Τεμάχια 0,08 KYTIO 1,39 0,00 0,00 0,00 0,00 0,00 0,00 1,39 0,00 13 0,18 1,57',
    '0112F FITSPO FLAPJACK COCONUT 80g(12 τ ) 5,00 Τεμάχια 0,42 KYTIO 1,39 0,00 0,00 0,00 0,00 0,00 0,00 6,95 0,00 13 0,91 7,86',
    '0112G FITSPO FLAPJACK HAZELNUT 80g(12 τ ) 5,00 Τεμάχια 0,42 KYTIO 1,39 0,00 0,00 0,00 0,00 0,00 0,00 6,95 0,00 13 0,90 7,85'];
  const text=[header,...rows,'Εκπτώσεις / Χρεώσεις Ποσοστό 0,00 Σύνολο Εκπτώσεων 0,00 Σύνολο Καθαρού Ποσού 22,24 Σύνολο Φ . Π . Α 2,89 Συνολική Αξία 25,13'].join(' ');
  const parsed=parseImpactCreditLines(text,1,{netAmount:22.24,vatAmount:2.89,grossAmount:25.13});
  assert.deepEqual(parsed?.lines.map(l=>[l.itemCode,l.quantity,l.netAmount,l.vatAmount]),[
    ['0112C',5,6.95,0.9],['0112E',1,1.39,0.18],['0112F',5,6.95,0.91],['0112G',5,6.95,0.9]]);
});
