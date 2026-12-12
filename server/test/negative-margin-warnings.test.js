import test from 'node:test';
import assert from 'node:assert/strict';
import {productMargin,invoiceLineMargin,invoiceMarginWarnings} from '../../shared/product-margin-warnings.mjs';
import {confirmOrderMargin,invoiceMarginNoticeHtml} from '../../client/src/lib/invoice-margin-warnings.js';
import {allowedFinancialModes} from '../../shared/financial-consumption.mjs';
import {staffRequestCapability,validStaffCapabilities} from '../../shared/backoffice-staff.mjs';
import {readMonthlyNegativeMarginSupplement,validateNegativeMarginMonthly} from '../src/services/negative-margin-monthly.js';
test('net margin respects VAT and actual packaged discounted/excise cost without inventing unknown values',()=>{
 assert.equal(productMargin({netCost:1.1,grossRetail:1.24,vatRate:24}).negative,true);
 assert.equal(productMargin({netCost:1.1,grossRetail:1.24,vatRate:0}).negative,false);
 const l={productId:'p',quantity:4,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:6,netAmount:24,exciseTotal:2.4,currentSalePrice:1.24,marginVatRate:24};
 assert.ok(Math.abs(invoiceLineMargin(l).netCost-1.1)<1e-10);assert.ok(Math.abs(invoiceLineMargin({...l,quantity:1,stockUnitsPerInvoiceUnit:24}).netCost-1.1)<1e-10);
 for(const x of [{...l,stockUnitsPerInvoiceUnit:0},{...l,marginVatRate:null,productVatRate:24},{...l,gift:true},{...l,netAmount:null},{...l,currentSalePrice:0}])assert.equal(invoiceLineMargin(x),null);

});
test('credit note warning uses the same matched line economics as an invoice',()=>{
 const line={productId:'xixo',description:'XIXO',quantity:0.79,invoiceUnit:'PACKAGE',stockUnitsPerInvoiceUnit:1,netAmount:6.83,currentSalePrice:1,marginVatRate:13,marginDocumentType:'CREDIT_NOTE'};
 const detail={order:{documentType:'CREDIT_NOTE'},lines:[line,{...line,gift:true},{...line,productId:null}]};
 const [warning]=invoiceMarginWarnings(detail);
 assert.equal(invoiceMarginWarnings(detail).length,1);
 assert.equal(warning.negative,true);
 assert.match(invoiceMarginNoticeHtml(detail),/αρνητικό margin/);
});
test('invoice notice escapes names; fresh scope and explicit confirmation precede writer authorization',async()=>{
 const order={id:'o',storeId:'s'},row={name:'<img src=x>',margin:-10,productId:'p'},detail={order,marginWarnings:[row]};let active=true,checks=0;
 assert.match(invoiceMarginNoticeHtml(detail),/&lt;img/);assert.ok(!invoiceMarginNoticeHtml(detail).includes('<img'));
 const api=async path=>{assert.match(path,/marginCheck=true&storeId=s/);return detail};
 assert.equal(await confirmOrderMargin({api,order,current:()=>active,confirm:()=>false}),false);
 assert.equal(await confirmOrderMargin({api,order,current:()=>active,confirm:()=>{checks++;return true}}),true);assert.equal(checks,1);
 active=false;assert.equal(await confirmOrderMargin({api,order,current:()=>active,confirm:()=>{throw Error('stale confirm')}}),false);
 await assert.rejects(confirmOrderMargin({api:async()=>({...detail,order:{...order,storeId:'other'}}),order,current:()=>true,confirm:()=>true}),/Δεν επιβεβαιώθηκε/);
});
test('negative margin is an explicit separately assigned financial permission',()=>{
 const cap='financial-negative-margin.read';assert.ok(validStaffCapabilities([cap]));assert.ok(allowedFinancialModes([cap]).includes('negative-margin'));assert.ok(!allowedFinancialModes(['inventory.read']).includes('negative-margin'));
 assert.equal(staffRequestCapability('GET','/api/commerce/sales/financial-reports/negative-margin'),cap);assert.notEqual(staffRequestCapability('POST','/api/commerce/sales/financial-reports/negative-margin'),cap);
});
test('monthly supplement uses scoped snapshot, discloses caps/unavailable source, rejects tampered content',async()=>{
 const scope={companyId:'c',storeId:'s',fromDay:'2026-10-01',toDay:'2026-10-31'};
 const value=await readMonthlyNegativeMarginSupplement({},scope,async(_db,args)=>{assert.equal(args.storeId,'s');return {storeId:'s',total:201,items:[{name:'Νερό',sku:'N',netCost:1.1,netRetail:1,unitDifference:-.1,margin:-10}]}});
 assert.match(value.text,/201/);assert.match(value.text,/πρώτα 1/);assert.match(value.text,/Δεν είναι ιστορική ζημία/);assert.equal(validateNegativeMarginMonthly(value,scope).fingerprint,value.fingerprint);
 assert.throws(()=>validateNegativeMarginMonthly({...value,text:value.text+'tamper'},scope));
 const failed=await readMonthlyNegativeMarginSupplement({},scope,async()=>{throw Error('offline')});assert.match(failed.text,/δεν ήταν διαθέσιμος/);assert.ok(!failed.text.includes('Είδη με αρνητικό margin: 0'));
});
