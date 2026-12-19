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
