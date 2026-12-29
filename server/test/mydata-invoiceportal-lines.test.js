import test from 'node:test';
import assert from 'node:assert/strict';
import {joinInvoiceportalDescription, parseInvoiceportalLines} from '../src/lib/mydata-invoiceportal-lines.js';

const HEADER = ['ΠΕΡΙΓΡΑΦΗ', 'MM', 'ΠΟΣΟΤΗΤΑ', 'ΤΙΜΗ', 'ΜΟΝ', '.', 'ΚΑΘΑΡΗ', 'ΑΞΙΑ', 'ΦΠΑ', '%', 'ΣΥΝΟΛΙΚΗ', 'ΑΞΙΑ'];
const row = (description, unit, qty, price, net, total) => [...description, unit, qty, price, net, '13%', total];
const pdf = (rows, {qty, net, vat, gross}) => ['ΠΡΟΜΗΘΕΥΤΗΣ ΔΟΚΙΜΗΣ', '1.1', 'Τιμολόγιο', 'Πώλησης', ...HEADER, ...rows.flat(),
  'ΦΠΑ', '%', 'ΑΞΙΑ', 'ΦΠΑ', '13%', `${vat} EUR`, 'Σύνολα', 'Ποσότητα', qty, 'Καθαρή', 'Αξία', `${net} EUR`,
  'Αξία', 'Φ', '.', 'Π', '.', 'Α', `${vat} EUR`, 'ΣΥΝΟΛΟ', `${gross} EUR`, 'Στοιχεία', 'Παρόχου', 'https://invoiceportal.gr'].join('\n');
const xml = (quantity, measurementUnit, netValue, vatAmount) => ({quantity, measurementUnit, netValue, vatCategory: 2, vatAmount});
const sample = () => ({
  text: pdf([row(['ΚΟΥΛΟΥΡΑΚΙ', 'ΒΟΥΤΥΡΟΥ', '(3', 'ΚΙΛΑ', ')'], 'Τεμάχια', '2', '19.50', '39.00', '44.07'),
    row(['ΜΕΛΟ', '.', 'ΜΠΟΥΚΙΑ'], 'Κιλά', '4', '7.9', '31.60', '35.71')], {qty: '6', net: '70.60', vat: '9.18', gross: '79.78'}),
  meta: {xmlLines: [xml(2, 1, 39, 5.07), xml(4, 2, 31.6, 4.11)], totalNet: 70.6, totalVat: 9.18, totalGross: 79.78},
});

test('invoiceportal: printed descriptions per XML position when every printed figure agrees', () => {
  const {text, meta} = sample();
  assert.deepEqual(parseInvoiceportalLines(text, 1, meta), {lines: [
    {description: 'ΚΟΥΛΟΥΡΑΚΙ ΒΟΥΤΥΡΟΥ (3ΚΙΛΑ)', quantity: 2, unit: 'Τεμάχια'},
    {description: 'ΜΕΛΟ.ΜΠΟΥΚΙΑ', quantity: 4, unit: 'Κιλά'}]});
});

test('invoiceportal: any disagreement with myDATA leaves the draft untouched', () => {
  const {text, meta} = sample();
  const variants = [
    ['net', m => {m.xmlLines[0].netValue = 39.01;}],
    ['quantity', m => {m.xmlLines[1].quantity = 5;}],
    ['unit kg vs pieces', m => {m.xmlLines[1].measurementUnit = 1;}],
    ['VAT category', m => {m.xmlLines[0].vatCategory = 1;}],
    ['line VAT', m => {m.xmlLines[0].vatAmount = 5.08;}],
    ['missing XML line', m => {m.xmlLines.pop();}],
    ['extra XML line', m => {m.xmlLines.push(xml(1, 1, 1, 0.13));}],
    ['header total', m => {m.totalGross = 79.79;}],
  ];
  for (const [name, change] of variants) {const m = structuredClone(meta); change(m); assert.equal(parseInvoiceportalLines(text, 1, m), null, name);}
  assert.equal(parseInvoiceportalLines(text.replace('https://invoiceportal.gr', 'https://example.gr'), 1, meta), null, 'other provider');
  assert.equal(parseInvoiceportalLines(text.replace('\n7.9\n', '\n8.9\n'), 1, meta), null, 'qty × price ≠ net');
  assert.equal(parseInvoiceportalLines(text.replace('Ποσότητα\n6', 'Ποσότητα\n7'), 1, meta), null, 'footer quantity');
  assert.equal(parseInvoiceportalLines(text, 2, meta), null, 'two pages');
});

test('invoiceportal: description pieces split by pdf.js are joined', () => {
  assert.equal(joinInvoiceportalDescription(['ΜΠΙΣΚΟΤΟ', 'ΧΡΙΣ', '.', 'ΣΟΚ', '.', 'ΤΡΟΥΦΑ', '(3', 'ΚΙΛΑ', ')']), 'ΜΠΙΣΚΟΤΟ ΧΡΙΣ.ΣΟΚ.ΤΡΟΥΦΑ (3ΚΙΛΑ)');
  assert.equal(joinInvoiceportalDescription(['ΚΡΙ', '.', 'ΤΣΙΝΙ', '-', 'ΚΟΥΛΟΥΡΙ']), 'ΚΡΙ.ΤΣΙΝΙ-ΚΟΥΛΟΥΡΙ');
  assert.equal(joinInvoiceportalDescription(['ΠΑΝΕΤΟΝΕ', '(', 'ΤΕΜ', ')']), 'ΠΑΝΕΤΟΝΕ (ΤΕΜ)');
});
