import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSoftoneCartonLines} from '../src/lib/mydata-softone-carton-lines.js';

const header = 'Κωδικός Περιγραφή Ποσότητα Πωλ ΜΜ πωλ . Ποσότητα M.M. Τιμή Μονάδας Εκπτ . 1 % Έκπτ . 1 Καθαρή Αξία Σύνολο Εκπτώσεων Κατηγορία Φ . Π . Α Σύνολο Φ . Π . Α Τελικό';
// Synthetic rows in the PREMIUM BRANDS layout; the first line total adds the unrounded VAT (+1 cent).
const rows = [
  '100-00001 Σοκολάτα ’ s δοκιμής 21x90gr 1,00 Κιβώτια 21,00 Τεμάχια 72,48 30,00 21,74 50,74 21,74 13 6,59 57,34',
  '100-00002 Τσάι δοκιμής 6x500ml 2,00 Κιβώτια 12,00 Τεμάχια 10,60 45,00 9,54 11,66 9,54 13 1,52 13,18',
];
const footer = 'Εκπτώσεις / Χρεώσεις Ειδικός φόρος κατανάλωσης 0,00 Σύνολο Τεμαχίων 3 Σύνολο Επιβαρύνσεων 0,00 Σύνολο Εκπτώσεων 31,28 Σύνολο Καθαρού Ποσού 62,40 Σύνολο Φ . Π . Α 8,11 Συνολική Αξία 70,51';
const text = [header, ...rows, footer].join('\n');
const totals = {netAmount: 62.40, vatAmount: 8.11, grossAmount: 70.51};

test('softone: rows in pieces with the printed net when every figure reconciles', () => {
  assert.deepEqual(parseSoftoneCartonLines(text, 1, totals)?.lines.map(l => [l.itemCode, l.description, l.salesQuantity, l.quantity, l.netAmount, l.vatAmount, l.grossAmount]), [
    ['100-00001', 'Σοκολάτα’s δοκιμής 21x90gr', 1, 21, 50.74, 6.59, 57.33],
    ['100-00002', 'Τσάι δοκιμής 6x500ml', 2, 12, 11.66, 1.52, 13.18],
  ]);
});

test('softone: any figure that does not reconcile leaves the draft untouched', () => {
  const bad = {
    'qty × price − discount': text.replace('10,60 45,00 9,54 11,66', '10,70 45,00 9,54 11,66'),
    'discount ≠ percent': text.replace('30,00 21,74 50,74 21,74', '20,00 21,74 50,74 21,74'),
    'row VAT': text.replace('13 1,52 13,18', '13 1,62 13,28'),
    'line total': text.replace('6,59 57,34', '6,59 57,36'),
    'pieces count': text.replace('Σύνολο Τεμαχίων 3', 'Σύνολο Τεμαχίων 4'),
    'printed discount': text.replace('Σύνολο Εκπτώσεων 31,28', 'Σύνολο Εκπτώσεων 31,29'),
    'other layout': text.replace('Ποσότητα Πωλ ΜΜ πωλ .', 'Ποσότητα M.M.'),
  };
  for (const [name, variant] of Object.entries(bad)) assert.equal(parseSoftoneCartonLines(variant, 1, totals), null, name);
  assert.equal(parseSoftoneCartonLines(text, 1, {...totals, grossAmount: 70.52}), null, 'myDATA total');
  assert.equal(parseSoftoneCartonLines(text, 2, totals), null, 'missing page header');
});
