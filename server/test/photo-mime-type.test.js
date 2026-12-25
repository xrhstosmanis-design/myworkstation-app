import test from "node:test";
import assert from "node:assert/strict";
import {photoMimeType} from "../../client/src/lib/photo-mime-type.js";
const photo=(bytes,type="")=>new Blob([new Uint8Array(bytes)],{type});

test("the photo type comes from its content, even when the phone sends none or the wrong one",async()=>{
  assert.equal(await photoMimeType(photo([0xff,0xd8,0xff,0xe0])),"image/jpeg");
  assert.equal(await photoMimeType(photo([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a],"image/jpeg")),"image/png");
  assert.equal(await photoMimeType(photo([0x52,0x49,0x46,0x46,1,2,3,4,0x57,0x45,0x42,0x50])),"image/webp");
});

test("anything else is refused with a clear message",async()=>{
  await assert.rejects(photoMimeType(photo([0x25,0x50,0x44,0x46],"image/jpeg")),/JPG, PNG ή WebP/);
  await assert.rejects(photoMimeType(photo([])),/JPG, PNG ή WebP/);
});
