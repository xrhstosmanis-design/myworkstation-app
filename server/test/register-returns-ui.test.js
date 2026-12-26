import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';import {build} from 'esbuild';import {JSDOM} from 'jsdom';

test('mounted returns panel: Z difference, one confirmed settlement, reopen, manager is read-only, foreign answer rejected',async()=>{
  const dom=new JSDOM('<div id="root"></div>',{url:'https://isolated.invalid'}),keys=['window','document','navigator','HTMLElement','Event','IS_REACT_ACT_ENVIRONMENT'];
  const old=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));for(const k of keys)Object.defineProperty(globalThis,k,{configurable:true,writable:true,value:k==='IS_REACT_ACT_ENVIRONMENT'?true:dom.window[k]});
  const React=await import('react'),{createRoot}=await import('react-dom/client'),{act}=React;
  const compiled=await build({entryPoints:[fileURLToPath(new URL('../../client/src/components/cloud/RegisterReturnsPanel.jsx',import.meta.url))],bundle:true,write:false,format:'cjs',platform:'node',external:['react','react-dom'],loader:{'.css':'empty'}});
  const m={exports:{}};new Function('require','module','exports',compiled.outputFiles[0].text)(createRequire(import.meta.url),m,m.exports);
  const row=(id,extra={})=>({id,day:'2026-12-02',occurredAt:'2026-12-02T10:00:00Z',amount:5,terminalPos:'POS-1',actorName:'Βέρα',reason:'Λάθος χειριστή',paymentMethod:'CASH',items:'1 × ΝΕΡΟ',withoutOriginal:false,original:{occurredAt:'2026-12-02T09:00:00Z',total:5},settlement:null,...extra});
  let value={storeId:'s',canSettle:true,open:{count:2,total:10,oldest:'2026-12-02'},days:[{day:'2026-12-02',terminalPos:'POS-1',count:2,total:10,methods:{CASH:10,CARD:0,IRIS:0},open:2,zDifference:10,withoutOriginal:0}],rows:[row('a'),row('b')],settled:[row('c',{settlement:{method:'REGISTER',documentNumber:'Α7',documentDate:'2026-12-02',actorName:'Ιδιοκτήτης'}})],report:{email:'',weekly:false,sent:[]}};
  const posts=[],confirms=[];let accept=false;window.confirm=text=>{confirms.push(text);return accept};window.prompt=()=>'Λάθος αριθμός';
  const api=async(path,options)=>{if(options?.method==='POST'){posts.push([path,JSON.parse(options.body)]);return {ok:true}}assert.equal(path,'/api/cash/stores/s/register-returns?from=2026-12-02&to=2026-12-02');return value};
  const root=createRoot(document.getElementById('root')),wait=()=>act(async()=>{await new Promise(r=>setTimeout(r,5))}),button=text=>[...document.querySelectorAll('button')].find(b=>b.textContent===text);
  const render=async key=>{await act(async()=>root.render(React.createElement(m.exports.default,{key,api,storeId:'s',from:'2026-12-02',to:'2026-12-02'})));await wait()};
  const type=async(selector,text)=>act(async()=>{const el=document.querySelector(selector);Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set.call(el,text);el.dispatchEvent(new window.Event('input',{bubbles:true}))});
  try{
    await render('1');assert.match(document.body.textContent,/Ανοιχτές: 2 · 10,00/);assert.match(document.body.textContent,/02\/12\/2026 · POS-1: Ζ μεγαλύτερο κατά 10,00/);assert.ok(!document.querySelector('form:not(.register-returns-report)'));
    await act(async()=>document.querySelectorAll('input[type=checkbox]')[1].click());assert.match(document.querySelector('form:not(.register-returns-report)').textContent,/Επιλεγμένες: 1 · 5,00/);assert.ok(document.querySelector('form:not(.register-returns-report) input').required);
    await type('form:not(.register-returns-report) input','Α12');const submit=()=>act(async()=>{document.querySelector('form:not(.register-returns-report)').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5))});
    await submit();assert.equal(posts.length,0,'nothing is sent without confirmation');assert.match(confirms[0],/Δεν αλλάζουν χρήματα/);
    accept=true;await submit();assert.equal(posts.length,1);assert.equal(posts[0][0],'/api/cash/stores/s/register-returns/settle');assert.deepEqual([posts[0][1].saleIds,posts[0][1].method,posts[0][1].documentNumber],[['a'],'REGISTER','Α12']);assert.match(document.body.textContent,/Επιστροφές: 1, σύνολο 5,00/);
    await act(async()=>button('Άνοιγμα ξανά').click());await wait();assert.deepEqual(posts[1],['/api/cash/stores/s/register-returns/reopen',{saleIds:['c'],note:'Λάθος αριθμός'}]);
    // Accountant file: save first, then send with confirmation; a sent file selects only what is still open.
    const report=()=>[...document.querySelectorAll('details')].find(d=>/Αρχείο για τον λογιστή/.test(d.textContent)),press=text=>act(async()=>{[...report().querySelectorAll('button')].find(b=>b.textContent===text).click();await new Promise(r=>setTimeout(r,5))});
    const setter=Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype,'value').set;
    await act(async()=>{const el=report().querySelector('input[type=email]');setter.call(el,'Logistis@Example.gr');el.dispatchEvent(new window.Event('input',{bubbles:true}))});
    await act(async()=>report().querySelector('input[type=checkbox]').click());assert.ok([...report().querySelectorAll('button')].find(b=>b.textContent==='Αποστολή τώρα').disabled);
    value={...value,rows:[row('a',{reportedAt:'2026-12-28T06:00:00Z'}),row('b')],report:{email:'logistis@example.gr',weekly:true,sent:[{id:'f',status:'SENT',email:'logistis@example.gr',saleIds:['a','gone'],count:2,total:9,actorName:'Αυτόματα',createdAt:'2026-12-28T06:00:00Z'}]}};
    await act(async()=>{report().querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,5))});
    assert.deepEqual(posts[2],['/api/cash/stores/s/register-returns/report-settings',{email:'Logistis@Example.gr',weekly:true}]);assert.match(document.body.textContent,/επόμενη Δευτέρα/);
    accept=false;await press('Αποστολή τώρα');assert.equal(posts.length,3);accept=true;await press('Αποστολή τώρα');assert.equal(posts[3][0],'/api/cash/stores/s/register-returns/send');assert.match(posts[3][1].requestId,/^[0-9a-f-]{36}$/);
    await press('Επιλογή 1 ανοιχτών');assert.match(document.body.textContent,/Επιλεγμένες: 1 · 5,00/);
    value={...value,canSettle:false,report:null};await render('2');assert.equal(document.querySelectorAll('input,button').length,0);
    value={...value,storeId:'other'};await render('3');assert.match(document.querySelector('[role=alert]').textContent,/δεν αφορά/);assert.doesNotMatch(document.body.textContent,/ΝΕΡΟ/);
    value={storeId:'s',canSettle:true,open:{count:0,total:0,oldest:null},days:[],rows:[],settled:[]};await render('4');assert.equal(document.getElementById('root').textContent,'');
  }finally{await act(async()=>root.unmount());dom.window.close();for(const k of keys){const d=old.get(k);if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}}
});

test('routes stay BackOffice-only, write needs the owner, and every query is scoped to the caller company',()=>{
  const route=readFileSync(new URL('../src/routes/register-returns.js',import.meta.url),'utf8'),start=route.indexOf('function requireRegisterReturns'),end=route.indexOf('router.get("/stores/:storeId/register-returns"');
  const guard=new Function(route.slice(start,end)+';return requireRegisterReturns')(),allowed=(user,write)=>{try{guard({user},{write});return true}catch(error){assert.equal(error.status,403);return false}};
  assert.deepEqual(['OWNER','ADMIN','MANAGER','EMPLOYEE'].map(role=>[allowed({role},false),allowed({role},true)]),[[true,true],[true,true],[true,false],[false,false]]);
  for(const user of [{role:'OWNER',staffAccess:true},{role:'OWNER',tokenType:'STORE_OPERATOR'},undefined])assert.equal(allowed(user,false),false);
  assert.match(route.slice(end,end+2200),/ownedStore\(req\.params\.storeId,req\.user\.companyId\)[\s\S]*ownedStore\(req\.params\.storeId,req\.user\.companyId\)/);
});
