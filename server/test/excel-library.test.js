import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {fileURLToPath} from 'node:url';import path from 'node:path';
import XLSX from '../src/lib/xlsx.js';
const src=fileURLToPath(new URL('../src/',import.meta.url));
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):/\.m?js$/.test(e.name)?[path.join(dir,e.name)]:[]);

test('every Excel use goes through the one module with the fixed version',()=>{
  const [major,minor,patch]=XLSX.version.split('.').map(Number);assert.ok(major>0||minor>20||(minor===20&&patch>=2),XLSX.version);
  const direct=walk(src).filter(file=>!file.endsWith(path.join('lib','xlsx.js'))&&/(?:from\s*|import\(\s*|require\(\s*)["']xlsx["']/.test(fs.readFileSync(file,'utf8')));
  assert.deepEqual(direct.map(file=>path.relative(src,file)),[]);
});
test('old Greek .xls files, dates and barcodes are read as before',()=>{
  const sheet=XLSX.utils.aoa_to_sheet([['Ημ/νία','Περιγραφή','Ποσό','Barcode'],[new Date(Date.UTC(2026,11,27,13,45,10)),'ΚΑΦΕΣ ΕΛΛΗΝΙΚΟΣ ά ώ €',12.35,'0520123456789']],{cellDates:true}),book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,sheet,'Φύλλο');
  for(const bookType of ['biff8','xlsx']){
    const read=XLSX.read(XLSX.write(book,{type:'buffer',bookType,codepage:1253}),{type:'buffer',cellDates:true}),[row]=XLSX.utils.sheet_to_json(read.Sheets[read.SheetNames[0]]);
    assert.equal(read.SheetNames[0],'Φύλλο',bookType);assert.equal(row['Περιγραφή'],'ΚΑΦΕΣ ΕΛΛΗΝΙΚΟΣ ά ώ €');assert.equal(row['Ποσό'],12.35);assert.equal(row.Barcode,'0520123456789');assert.ok(Math.abs(row['Ημ/νία']-Date.UTC(2026,11,27,13,45,10))<1000);
  }
});
test('very old .xls files with the Greek code page keep their letters',()=>{
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['QQQQQ',1.5]]),'S');
  const bytes=XLSX.write(book,{type:'buffer',bookType:'biff5'}),text=bytes.indexOf('QQQQQ');assert.ok(text>0);
  Buffer.from([0xca,0xc1,0xd6,0xc5,0xd3]).copy(bytes,text); // ΚΑΦΕΣ in Windows-1253
  const page=bytes.indexOf(Buffer.from([0x42,0,2,0]));assert.ok(page>0);bytes.writeUInt16LE(1253,page+4);
  const read=XLSX.read(bytes,{type:'buffer'});assert.deepEqual(XLSX.utils.sheet_to_json(read.Sheets.S,{header:1}),[['ΚΑΦΕΣ',1.5]]);
});
test('a crafted file no longer freezes the program',()=>{
  const started=Date.now();try{XLSX.read(Buffer.from('<!--'.repeat(250000)),{type:'buffer'})}catch{}
  assert.ok(Date.now()-started<3000,`${Date.now()-started}ms`);
});
