import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createLabelDesign,normalizeLabelDesign,resizeLabelDesign,presetElements,LABEL_PAPERS,LABEL_PRESETS,LABEL_SHEETS} from '../../shared/label-design.mjs';
import {parseLabelSettings} from '../src/lib/label-settings-input.js';
import {renderPosFixture} from './helpers/pos-ui-browser.mjs';
const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&existsSync(p));

test('every preset stays inside every paper size and survives a second normalization',()=>{
  for(const paper of [...LABEL_PAPERS,...LABEL_SHEETS])for(const {id} of LABEL_PRESETS){
    const design=createLabelDesign({...paper,preset:id});
    assert.ok(design,`${id} ${paper.widthMm}`);
    assert.equal(design.elements.length,presetElements(id,paper).length);
    for(const row of design.elements)assert.ok(row.x>=0&&row.y>=0&&row.x+row.w<=paper.widthMm+0.02&&row.y+row.h<=paper.heightMm+0.02);
    assert.deepEqual(normalizeLabelDesign(design),design);
  }
});

test('invalid designs are refused and unknown fields never pass through',()=>{
  const good=createLabelDesign();
  assert.equal(normalizeLabelDesign(null),null);
  assert.equal(normalizeLabelDesign({...good,elements:good.elements.filter(row=>row.type!=='price')}),null);
  assert.equal(normalizeLabelDesign({...good,paper:{kind:'sheet',widthMm:100,heightMm:50,cols:3,rows:2}}),null);
  const cleaned=normalizeLabelDesign({...good,evil:'<script>',dpi:9999,rotate:45,elements:[...good.elements,{type:'constructor'},{type:'price',x:0,y:0,w:9,h:9}]});
  assert.equal(cleaned.evil,undefined);assert.equal(cleaned.dpi,203);assert.equal(cleaned.rotate,0);
  assert.equal(cleaned.elements.length,good.elements.length);
  for(const sheet of LABEL_SHEETS){const {label,...paper}=sheet;assert.equal(resizeLabelDesign(good,{kind:'sheet',...paper})?.paper.cols,sheet.cols)}
});

test('server keeps plain settings strict, owns the store name and separates keep from reset',()=>{
  assert.deepEqual(parseLabelSettings({widthMm:60,heightMm:38,printerName:' X '},'Α'),{widthMm:60,heightMm:38,printerName:'X'});
  assert.equal(parseLabelSettings({widthMm:60,heightMm:38,printerName:'',design:null},'Α').design,null);
  const parsed=parseLabelSettings({printerName:'',design:createLabelDesign({widthMm:40,heightMm:30,storeName:'ΞΕΝΟ'})},'ΔΙΚΟ ΜΟΥ');
  assert.equal(parsed.design.storeName,'ΔΙΚΟ ΜΟΥ');assert.equal(parsed.widthMm,40);
  for(const body of [null,{widthMm:20,heightMm:38,printerName:''},{widthMm:60,heightMm:38},{widthMm:60,heightMm:38,printerName:'',extra:1},{printerName:'',design:{elements:[]}}])assert.throws(()=>parseLabelSettings(body,'Α'),error=>error.status===400);
});

test('Chromium prints designed labels at exact printer dots, black and white, with a readable barcode',{skip:!chrome,timeout:120000},async()=>{
  const temp=await fs.mkdtemp(path.join(os.tmpdir(),'mws-label-design-'));
  try{
    await build({stdin:{contents:`import{MultiFormatReader,RGBLuminanceSource,BinaryBitmap,HybridBinarizer}from'@zxing/library';
import{writeEan13LabelBatch}from'./src/utils/ean13-label.js';
import{createLabelDesign,normalizeLabelDesign,LABEL_SHEETS,LABEL_PRESETS}from'../shared/label-design.mjs';
const check=(ok,message)=>{if(!ok)throw Error(message)};
const read=canvas=>{const p=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data,l=new Uint8ClampedArray(canvas.width*canvas.height);for(let i=0;i<l.length;i++)l[i]=p[i*4];return new MultiFormatReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(l,canvas.width,canvas.height)))).getText()};
const rows=[{barcode:'5201219000118',productName:'ΝΕΡΟ </script><script>window.pwned=1</script> 500ML',price:0.4},{barcode:'5201219000118',productName:'ΔΕΥΤΕΡΟ',price:1234.5}];
async function open(design,options){const frame=document.createElement('iframe');document.body.append(frame);let prints=0;const popup={document:frame.contentDocument,opener:{}};frame.contentWindow.print=()=>prints++;writeEan13LabelBatch(popup,rows,{design,printerName:'<b>x</b>'},options);const doc=frame.contentDocument;for(let i=0;i<300&&!doc.body.dataset.labelReady;i++)await new Promise(r=>setTimeout(r,10));check(doc.body.dataset.labelReady==='true','ready');return{doc,frame,prints:()=>prints}}
window.run=async()=>{
 for(const dpi of [203,300])for(const [w,h] of [[60,38],[57,32],[40,30],[100,50]])for(const {id} of LABEL_PRESETS){
  const design=createLabelDesign({widthMm:w,heightMm:h,dpi,preset:id,storeName:'ΚΑΤΑΣΤΗΜΑ'}),{doc,frame}=await open(design);
  const img=doc.querySelector('.label');check(img.naturalWidth===Math.floor(w*dpi/25.4+1e-6),'dots '+w);check(Math.abs(parseFloat(img.style.width)-img.naturalWidth*25.4/dpi)<.01,'one dot per pixel');
  const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);
  const p=x.getImageData(0,0,c.width,c.height).data;for(let i=0;i<p.length;i+=4)check(p[i]===0||p[i]===255,'pure black/white');
  const code=design.elements.find(e=>e.type==='barcode');check(Boolean(code)===(id!=='simple'),'barcode presence');
  if(code){const k=dpi/25.4,part=document.createElement('canvas');part.width=code.w*k;part.height=code.h*k;const y=part.getContext('2d');y.drawImage(c,-code.x*k,-code.y*k);check(read(part)==='5201219000118','barcode '+[id,w,h,dpi])}
  check(!frame.contentWindow.pwned&&!window.pwned,'injection');check(!doc.querySelector('b'),'printer name escaped');frame.remove();
 }
 const base=createLabelDesign();
 const turned=await open(normalizeLabelDesign({...base,rotate:90}));check(/size:38mm 60mm/.test(turned.doc.querySelector('style').textContent),'rotated page');check(turned.doc.querySelector('.label').naturalHeight>turned.doc.querySelector('.label').naturalWidth,'rotated image');
 const {label,...paper}=LABEL_SHEETS[0];const sheet=await open(normalizeLabelDesign({...createLabelDesign(paper),paper:{kind:'sheet',...paper}}),{printWhenReady:true});
 check(sheet.doc.querySelectorAll('.page').length===1,'one sheet');const start=sheet.doc.getElementById('label-start');start.value='21';start.dispatchEvent(new Event('input'));check(sheet.doc.querySelectorAll('.page').length===2,'second sheet');check(sheet.doc.querySelectorAll('.label')[1].style.top==='15.1mm','first slot');
 const tight=normalizeLabelDesign({...base,elements:base.elements.map(e=>e.type==='price'?{...e,w:3,h:2}:e)});let refused=false;try{await open(tight)}catch(e){refused=/τιμή δεν χωρά/.test(e.message)}check(refused,'price is never truncated');
 document.body.dataset.result='PASS';
};`,resolveDir:fileURLToPath(new URL('../../client/',import.meta.url)),loader:'js'},bundle:true,format:'iife',outfile:path.join(temp,'run.js'),logLevel:'error'});
    const file=path.join(temp,'run.html');
    await fs.writeFile(file,'<!doctype html><meta charset="utf-8"><body><script src="run.js"></script></body>');
    const result=await renderPosFixture({chrome,file,width:1000,height:800,profile:path.join(temp,'profile'),steps:[{evaluate:'window.run()'}]});
    assert.equal(result.result,'PASS');
  }finally{await fs.rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:100})}
});
