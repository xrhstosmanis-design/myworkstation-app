import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {importedPackages,verifyProductionDependencies} from '../../tools/verify-production-dependencies.mjs';

test('every package imported by shipped code is declared and locked for production',()=>{
  assert.deepEqual(verifyProductionDependencies(fileURLToPath(new URL('../..',import.meta.url))),[]);
});
test('import scanner reads the forms used in the repository and ignores local, builtin and commented ones',()=>{
  assert.deepEqual([...importedPackages(`import a from 'aa';import {b,\n c} from "@s/bb/sub";
import 'cc';export {d} from 'dd';const e=await import('ee');const f=require("ff/x.js");
// import x from 'no1'
/* import y from 'no2' */
import fs from 'fs';import p from 'node:path';import l from './l.js';import u from 'https://x';import v from 'gg?url';`)].sort(),['@s/bb','aa','cc','dd','ee','ff','gg']);
});
test('the 21/12/2026 failure is caught: test-only package, missing lock entry, unofficial source, missing install',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'mws-deps-')),put=(file,value)=>{fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),typeof value==='string'?value:JSON.stringify(value))};
  const lock=entry=>put('package-lock.json',{packages:{'node_modules/jszip':entry}}),ok={version:'1',resolved:'https://registry.npmjs.org/jszip/-/jszip-1.tgz',integrity:'sha512-x'};
  try{
    put('client/package.json',{});put('server/package.json',{devDependencies:{jszip:'1'}});put('server/src/a.js',"import JSZip from 'jszip';");lock({...ok,dev:true});
    assert.match(verifyProductionDependencies(root).join(),/a\.js: το «jszip» δεν είναι στα dependencies/);
    put('server/package.json',{dependencies:{jszip:'1'}});assert.match(verifyProductionDependencies(root).join(),/μόνο για δοκιμές/);
    lock(ok);assert.deepEqual(verifyProductionDependencies(root),[]);assert.match(verifyProductionDependencies(root,{installed:true}).join(),/δεν εγκαταστάθηκε/);
    lock({...ok,resolved:'https://evil.invalid/jszip.tgz'});assert.match(verifyProductionDependencies(root).join(),/επίσημη πηγή/);
    put('package-lock.json',{packages:{}});assert.match(verifyProductionDependencies(root).join(),/λείπει από το package-lock/);
  }finally{fs.rmSync(root,{recursive:true,force:true})}
});
