import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {JSDOM} from 'jsdom';

// Run the actual installers in the exact guarded bootstrap order. In particular,
// entry.jsx disables the purchase-orders observer and does not reinstall its
// listeners once its opener exists. Transport is entirely isolated.
const entry=await readFile(new URL('../../client/src/entry.jsx',import.meta.url),'utf8');
const guards=['installPurchaseOrdersSafely','installSupplierControlSafely'].map(name=>{
  const line=entry.split('\n').find(line=>line.startsWith(`const ${name}=`));
  assert.ok(line,`${name} must remain the real bootstrap guard`);return line;
}).join('\n');
const bundle=await build({stdin:{contents:`
import {installPurchaseOrdersSuite} from './components/commerce/installPurchaseOrdersSuite.js';
import {installSupplierControlSuite} from './components/commerce/installSupplierControlSuite.js';
${guards}
export function install(){installPurchaseOrdersSafely();installSupplierControlSafely()}
`,resolveDir:fileURLToPath(new URL('../../client/src',import.meta.url)),sourcefile:'native-navigation-fixture.js'},bundle:true,write:false,format:'iife',globalName:'NavigationFixture',platform:'browser',loader:{'.css':'empty'},logLevel:'silent',plugins:[{name:'unrelated-pdf-renderer',setup(b){b.onLoad({filter:/invoice-assistant-pdf-viewer\.js$/},()=>({contents:'export async function mountInvoicePdfViewer(){throw new Error("PDF rendering is outside isolated navigation")}',loader:'js'}));}}]});
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};

for(const role of ['OWNER','SUPER_ADMIN'])test(`actual ${role} Orders and later-installed Suppliers remain reachable across repeated transitions`,async()=>{
  const dom=new JSDOM(`<style>.po-native-hidden,.sc-native-hidden{display:none!important}</style>
    <div class="commerce-hub"><header><div class="commerce-module-strip"><button data-native>Native</button></div>
    <select aria-label="Selected store"><option value="lab" selected>LAB</option></select></header>
    <section class="commerce-status-grid">Original module cards</section></div>
    <div class="commerce-hub" id="unrelated"><header>Unrelated hub</header><section>Control</section></div>`,{url:'https://isolated.invalid',runScripts:'outside-only'});
  const {window}=dom,{document}=window,calls=[];
  try{
    window.localStorage.setItem('user',JSON.stringify({role,companyId:'company-lab'}));
    window.fetch=async(path,options={})=>{
      const method=options.method||'GET';calls.push({path,method});
      let data;
      if(path.startsWith('/api/purchase-orders/report?')&&method==='GET')data={orders:[],stores:[{id:'lab',name:'LAB'}],suppliers:[],summary:{count:0}};
      else if(path.startsWith('/api/supplier-control/report?')&&method==='GET')data={suppliers:[],summary:{count:0}};
      else if(path==='/api/commerce/ai-reader/fast-recover'&&method==='POST')data={scanned:0,started:0};
      else throw new Error(`Unexpected business/provider transport: ${method} ${path}`);
      return {ok:true,json:async()=>data};
    };
    window.eval(bundle.outputFiles[0].text);
    // The control hub has no module strip and must remain untouched.
    const control=document.querySelector('#unrelated').outerHTML;
    window.NavigationFixture.install();
    const hub=document.querySelector('.commerce-hub'),strip=hub.querySelector('.commerce-module-strip');
    const orders=strip.querySelector('[data-purchase-orders-launch]'),suppliers=strip.querySelector('[data-supplier-control-launch]');
    assert.ok(orders);assert.ok(suppliers);
    const visible=selector=>{
      const node=hub.querySelector(selector);return Boolean(node&&!node.hidden&&window.getComputedStyle(node).display!=='none');
    };
    const expectOnly=selector=>{
      assert.equal(visible(selector),true,`${selector} must be visible`);
      for(const other of ['.purchase-orders-suite','.supplier-control-suite'].filter(x=>x!==selector))assert.equal(visible(other),false,`${other} must not overlap`);
      assert.equal(document.querySelector('#unrelated').outerHTML,control);
      assert.equal(hub.querySelector('select[aria-label="Selected store"]').value,'lab');
    };
    suppliers.click();await settle();expectOnly('.supplier-control-suite');
    for(let i=0;i<4;i++){
      window.NavigationFixture.install();
      const start=calls.length;orders.click();await settle();expectOnly('.purchase-orders-suite');
      assert.equal(calls.slice(start).filter(x=>x.path.startsWith('/api/purchase-orders/report?')).length,1,'one report load, no duplicate opener');
      // Click a nested icon, as in the actual commerce arrow/icon controls.
      if(!suppliers.querySelector('span'))suppliers.append(document.createElement('span'));
      const before=calls.length;suppliers.querySelector('span').click();await settle();expectOnly('.supplier-control-suite');
      assert.equal(calls.slice(before).filter(x=>x.path.startsWith('/api/supplier-control/report?')).length,1);
      assert.equal(hub.querySelector('.supplier-control-suite').classList.contains('po-native-hidden'),false);
    }
    orders.click();await settle();
    // Disabled controls can contain icons that dispatch a bubbling click. They
    // must not retire the current view when their own action cannot run.
    const disabled=document.createElement('button');disabled.disabled=true;
    disabled.innerHTML='<span>Unavailable feature</span>';strip.append(disabled);
    const beforeDisabled=calls.length;disabled.firstElementChild.click();await settle();
    expectOnly('.purchase-orders-suite');assert.equal(calls.length,beforeDisabled);
    strip.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));await settle();
    expectOnly('.purchase-orders-suite');assert.equal(calls.length,beforeDisabled);
    // A native opener added after both installers must also retire Orders.
    const late=document.createElement('button');late.textContent='Late native control';strip.append(late);
    late.click();await settle();assert.equal(visible('.purchase-orders-suite'),false);
    assert.equal(hub.querySelector('.commerce-status-grid').classList.contains('po-native-hidden'),false);
    assert.equal(calls.some(x=>/transactions|balance-adjustments|\/lines|\/detail|finaliz|stock|provider/i.test(x.path)),false);
  }finally{window.close();}
});
