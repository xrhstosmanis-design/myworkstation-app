import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

// Barcodes typed as a product code have 8+ digits. If the automatic numbering
// follows them, every later card gets a code that looks like another barcode.
const root=fileURLToPath(new URL('../src/',import.meta.url));
const files=fs.readdirSync(root,{recursive:true}).map(String).filter(name=>name.endsWith('.js'));
const found=[];
for(const name of files){
 const source=fs.readFileSync(path.join(root,name),'utf8');
 for(const match of source.matchAll(/MAX\(\s*CASE WHEN\s+"sku"\s*~\s*'([^']+)'/g))found.push({name,pattern:match[1]});
}
const next=(skus,pattern)=>Math.max(10000,...skus.filter(sku=>new RegExp(pattern).test(sku)).map(Number))+1;

test('every automatic product code uses the same barcode-safe rule',()=>{
 assert.ok(found.length>=11);
 for(const {name,pattern} of found)assert.equal(pattern,'^[0-8]?[0-9]{1,6}$',name);
});

test('the numbering continues from the store codes, not from a barcode',()=>{
 const {pattern}=found[0];
 assert.equal(next(['12242','5204193841142','5204193841148'],pattern),12243);
 assert.equal(next(['1235719','54022744','26172400668'],pattern),1235720);
 assert.equal(next(['999002','5201263890867'],pattern),999003);
 assert.equal(next(['12242','9999999','DB-PREP-MILK'],pattern),12243);
 assert.equal(next(['5204193841142'],pattern),10001);
});
