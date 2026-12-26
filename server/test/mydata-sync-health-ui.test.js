import test from 'node:test';import assert from 'node:assert/strict';import {build} from 'esbuild';import {createRequire} from 'node:module';import {fileURLToPath} from 'node:url';import {JSDOM} from 'jsdom';

test('mounted inbox warns only when the myDATA receiving is really interrupted',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','CustomEvent','IS_REACT_ACT_ENVIRONMENT'],before=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const React=await import('react'),{act}=React,{createRoot}=await import('react-dom/client');
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/commerce/InvoiceInboxPanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',loader:{'.css':'empty'},external:['react','react-dom','react-dom/client','react/jsx-runtime']});
  const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const show=async status=>{
    const root=createRoot(document.getElementById('root')),api=async path=>path.includes('/mydata/status')?{enabled:true,environment:'PRODUCTION',...status}:{items:[],total:0,archiveTotal:0,suppliers:[]};
    await act(async()=>root.render(React.createElement(m.exports.default,{api,stores:[{id:'s',name:'Κατάστημα'}]})));await act(()=>new Promise(r=>setTimeout(r,310)));
    const out={line:document.querySelector('.mydata-state').textContent,alert:document.querySelector('[role=alert]')?.textContent||null};await act(async()=>root.unmount());return out;
  };
  try{
    const lastSyncAt='2026-12-26T18:00:00Z';
    const ok=await show({syncState:'OK',lastSyncAt});assert.equal(ok.alert,null);assert.match(ok.line,/τελευταίος επιτυχής/);
    const retry=await show({syncState:'RETRYING',lastSyncAt,lastSyncError:'Δεν ολοκληρώθηκε.'});assert.equal(retry.alert,null);assert.match(retry.line,/Δεν ολοκληρώθηκε/);
    const stopped=await show({syncState:'INTERRUPTED',lastSyncAt,lastSyncError:'Μη έγκυρο κλειδί.'});assert.match(stopped.alert,/έχει διακοπεί.*Τελευταία επιτυχής λήψη.*Μη έγκυρο κλειδί/);assert.doesNotMatch(stopped.line,/Μη έγκυρο κλειδί/);
    assert.match((await show({syncState:'INTERRUPTED'})).alert,/Δεν έχει γίνει ακόμη επιτυχής λήψη/);
    assert.equal((await show({syncState:'UNKNOWN'})).alert,null);
  }finally{dom.window.close();for(const[k,v]of before){if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k]}}
});
