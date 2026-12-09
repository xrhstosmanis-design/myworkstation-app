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
