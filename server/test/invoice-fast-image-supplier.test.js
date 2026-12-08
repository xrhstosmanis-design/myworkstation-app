import test from "node:test";
import assert from "node:assert/strict";
import {hasConflictingFastSuppliers,knownSupplierFromFastHeaders} from "../../client/src/lib/invoice-fast-supplier-match.js";

const issuer={id:"issuer",taxId:"999211633"};
const other={id:"other",taxId:"094154647"};
const suppliers=[issuer,other];
const conflict=headers=>hasConflictingFastSuppliers(headers,suppliers);

test("different OCR tax IDs conflict in either order",()=>{
  const pages=[{supplierTaxId:issuer.taxId},{supplierTaxId:other.taxId}];
  assert.equal(conflict(pages),true);
  assert.equal(conflict([...pages].reverse()),true);
});

test("matching IDs and equivalent formatted VAT agree with partial headers",()=>{
  const pages=[{supplierId:issuer.id},{supplierTaxId:"EL 999 211 633"},{}];
  assert.equal(conflict(pages),false);
  assert.equal(knownSupplierFromFastHeaders(pages,suppliers),issuer);
});

test("supplier ID and a different VAT conflict across or within pages",()=>{
  assert.equal(conflict([{supplierId:issuer.id},{supplierTaxId:other.taxId}]),true);
  assert.equal(conflict([{supplierId:issuer.id,supplierTaxId:other.taxId},{}]),true);
  assert.equal(conflict([{supplierId:issuer.id},{supplierId:other.id}]),true);
});

test("name-only and incomplete VAT headers do not invent a conflict",()=>{
  assert.equal(conflict([{supplierTaxId:"9992116"},{supplierName:"Issuer"}]),false);
  assert.equal(conflict([{supplierTaxId:issuer.taxId},null]),false);
});

test("uses a known issuer from the matching invoice page while rejecting the buyer",async()=>{
  const {hasUnresolvedFastRecipientVat}=await import("../../client/src/lib/invoice-fast-supplier-match.js");
  const document={documentNumber:"16994",documentDate:"2026-12-07"};
  const issuerPage={...document,supplierTaxId:issuer.taxId};
  const buyerPage={...document,supplierVatNeedsReview:true};
  assert.equal(hasUnresolvedFastRecipientVat([buyerPage,issuerPage],suppliers),false);
  assert.equal(knownSupplierFromFastHeaders([buyerPage,issuerPage],suppliers),issuer);
  assert.equal(hasUnresolvedFastRecipientVat([buyerPage],suppliers),true);
  assert.equal(hasUnresolvedFastRecipientVat([buyerPage,{...issuerPage,documentNumber:"16995"}],suppliers),true);
  assert.equal(hasUnresolvedFastRecipientVat([buyerPage,{...issuerPage,supplierTaxId:"123456789"}],suppliers),true);
});
