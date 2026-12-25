import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {photoMimeType} from '../../client/src/lib/photo-signature.js';
const file=(bytes,type)=>new Blob([Uint8Array.from(bytes)],{type});
test('photo type follows the bytes, not the file name or browser type',async()=>{
  assert.equal(await photoMimeType(file([82,73,70,70,1,2,3,4,87,69,66,80,0],'image/jpeg')),'image/webp');
  assert.equal(await photoMimeType(file([137,80,78,71,13,10,26,10,0],'image/jpeg')),'image/png');
  assert.equal(await photoMimeType(file([255,216,255,224],'image/png')),'image/jpeg');
  for(const bytes of [[],[255],[82,73,70,70,1,2,3,4,65,86,73,32],[37,80,68,70,45]])await assert.rejects(photoMimeType(file(bytes,'image/jpeg')),/JPG, PNG ή WebP/);
});
test('till cash papers send the detected type',async()=>{
  const source=await readFile(new URL('../../client/src/components/store/PosCashPaperSubmission.jsx',import.meta.url),'utf8');
  assert.match(source,/const mimeType=await photoMimeType\(file\)/);assert.doesNotMatch(source,/mimeType:file\.type/);
});
