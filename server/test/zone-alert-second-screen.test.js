import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function load(file){
 const compiled=await build({entryPoints:[fileURLToPath(new URL(file,import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node'});
 const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);return m.exports;
}

test('the zone window goes to the screen the POS is not on, preferring a non-primary one',async()=>{
 const {pickZoneScreen,zoneWindowFeatures}=await load('../../client/src/components/store/zone-alert-screen.js');
 const primary={left:0,top:0,width:1920,height:1080,isPrimary:true};
 const second={left:1920,top:0,width:1920,height:1080,isPrimary:false};
 assert.equal(pickZoneScreen([primary,second],{left:100,top:100}),second);
 assert.equal(pickZoneScreen([primary,second],{left:2100,top:100}),primary);
 assert.equal(pickZoneScreen([primary],{left:100,top:100}),null);
 assert.match(zoneWindowFeatures(second),/left=1920,top=0,width=1280,height=900/);
 assert.equal(zoneWindowFeatures(null),'width=640,height=420');
});
