import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {chooseDefaultVatDepartment as choose,defaultVatDepartment,fillDefaultVatDepartment} from '../src/lib/default-vat-department.js';

test('only a department the company really uses for the rate is chosen',()=>{
 assert.equal(choose([{id:'13',cards:0}]),'13');
 assert.equal(choose([{id:'24',cards:2427},{id:'service',cards:11},{id:'fee',cards:7}]),'24');
 assert.equal(choose([{id:'tobacco',cards:894},{id:'press',cards:2},{id:'cards',cards:27},{id:'tickets',cards:35}]),null);
 assert.equal(choose([{id:'general',cards:1337},{id:'coffee',cards:25},{id:'food',cards:87}]),null);
 assert.equal(choose([{id:'a',cards:5},{id:'b',cards:0}]),null);
 assert.equal(choose([]),null);
});

test('the lookup is scoped to company and rate, and a chosen department is never replaced',async()=>{
 const calls=[];const tx={$queryRaw:async(sql,...v)=>{calls.push([sql.join('?'),v]);return [{id:'d24',cards:300}]},$executeRaw:async(sql,...v)=>{calls.push([sql.join('?'),v]);return 1}};
 assert.equal(await defaultVatDepartment(tx,'c',24),'d24');
 assert.deepEqual(calls[0][1],['c',24]);assert.match(calls[0][0],/"active"=true/);assert.match(calls[0][0],/"cashRegisterDepartment" IS NOT NULL/);
 calls.length=0;assert.equal(await fillDefaultVatDepartment(tx,{companyId:'c',productId:'p',vatRate:24}),'d24');
 assert.match(calls[1][0],/"vatDepartmentId" IS NULL/);assert.deepEqual(calls[1][1],['d24','p','c']);
 calls.length=0;await fillDefaultVatDepartment({...tx,$queryRaw:async()=>[]},{companyId:'c',productId:'p',vatRate:0});assert.equal(calls.length,0);
});

test('no store-facing route creates a card without handling its department',()=>{
 const dir=new URL('../src/routes/',import.meta.url),lab=new Set(['kat-test.js']),pending=new Set(['inventory-archive-import.js','platform-invoice-learning-workspace.js']);
 for(const file of readdirSync(dir).filter(f=>f.endsWith('.js')&&!lab.has(f)&&!pending.has(f))){
  const source=readFileSync(new URL(file,dir),'utf8');
  for(const [,columns] of source.matchAll(/INSERT INTO "Product" \(([^)]*)\)/g))assert.ok(columns.includes('"vatDepartmentId"')||source.includes('fillDefaultVatDepartment('),file);
 }
});
