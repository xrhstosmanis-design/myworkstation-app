import assert from "node:assert/strict";
import test from "node:test";
import {createRequire} from "node:module";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";
import {JSDOM} from "jsdom";

test("one employee card edits the linked POS profile and the linked Backoffice account",async()=>{
  const compiled=await build({entryPoints:[fileURLToPath(new URL("../../client/src/components/platform/WorkforceAccessCard.jsx",import.meta.url))],
    bundle:true,write:false,format:"cjs",platform:"node",external:["react","react-dom","react-dom/client"],loader:{".css":"empty"}});
  const module={exports:{}};
  new Function("require","module","exports",compiled.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
  const dom=new JSDOM("<div id='root'></div>",{url:"https://isolated.invalid"});
  const keys=["window","document","navigator","HTMLElement","FormData","Event","IS_REACT_ACT_ENVIRONMENT"];
  const previous=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:key==="IS_REACT_ACT_ENVIRONMENT"?true:dom.window[key]});
  const dialog=dom.window.HTMLDialogElement.prototype;
  dialog.showModal=function(){this.setAttribute("open","");};
  dialog.close=function(){this.removeAttribute("open");};
  const React=await import("react"),{createRoot}=await import("react-dom/client"),{act}=React;
  const root=createRoot(document.querySelector("#root")),calls=[];
  const store={id:"store",name:"Κατάστημα βάσης"};
  const second={id:"second",name:"Δεύτερο κατάστημα"};
  const employee={id:"employee",fullName:"Υπάλληλος δοκιμής",baseStoreId:store.id,storeAccess:[{storeId:second.id,active:true}]};
  const account={id:"staff",username:"staff.demo",fullName:employee.fullName,active:true,revision:1,grants:[]};
  const posPath="/api/operator-management/stores/store/workforce-employees/employee/permissions";
  const secondPath=posPath.replace("/stores/store/","/stores/second/");
  const staffPath="/api/backoffice-staff/admin?workforceEmployeeId=employee";
  const request=async(path,options={})=>{
    const body=options.body&&JSON.parse(options.body);
    calls.push({path,method:options.method,body});
    if(path===staffPath)return {companyId:"company",workforce:{id:"employee",hasLinkedIdentity:true,linkableAccounts:[]},accounts:[account],stores:[store]};
    if(path===posPath)return {linked:true,posAccess:true,operatorActive:true,role:"EMPLOYEE",revision:body?"v2":"v1",
      permissions:{cash:true,...body?.permissions},backofficeMenu:{orders:true}};
    if(path===secondPath)return {linked:false,canActivate:true,linkableOperators:[]};
    if(path===secondPath+"/activate")return {linked:true,posAccess:false,operatorActive:true,role:"EMPLOYEE",revision:"second-v1",
      permissions:{},backofficeMenu:{}};
    if(path==="/api/backoffice-staff/admin/accounts/staff"){account.revision++;account.grants=body.grants;return {id:"staff",revision:account.revision};}
    assert.fail("Unexpected path "+path);
  };
  const button=text=>[...document.querySelectorAll("button")].find(node=>node.textContent.trim()===text);
  const checkbox=text=>[...document.querySelectorAll("label")].find(node=>node.textContent.trim()===text)?.querySelector("input");
  const click=node=>act(async()=>{assert.ok(node);node.click();});
  try{
    await act(async()=>{root.render(React.createElement(module.exports.default,{employee,stores:[store,second,{id:"foreign",name:"Άλλο κατάστημα"}],
      currentStoreId:"store",request,capabilities:{posSupplierComparisonManagement:true,backofficeStaffManagement:true},onClose(){}}));});
    assert.match(document.querySelector("dialog[open]").textContent,/Υπάλληλος δοκιμής/);
    const select=document.querySelector('section[aria-label="Δικαιώματα POS"] select');
    assert.deepEqual([...select.options].map(option=>option.value),["store","second"]);
    assert.equal(checkbox("Μετρητά").checked,true);
    assert.equal(checkbox("Παραγγελίες (Τιμολόγια / Παραλαβές στο PoS)").checked,true);
    await click(checkbox("Σύγκριση προμηθευτών στο POS"));
    await click(button("Αποθήκευση δικαιωμάτων POS"));
    assert.deepEqual(calls.find(x=>x.method==="PATCH"),{path:posPath,method:"PATCH",
      body:{revision:"v1",posAccess:true,permissions:{supplierComparisonPos:true},backofficeMenu:{}}});
    await act(async()=>{select.value="second";select.dispatchEvent(new dom.window.Event("change",{bubbles:true}));});
    await click(button("Προσθήκη POS για το κατάστημα"));
    assert.equal(checkbox("Μετρητά").checked,false);
    assert.equal(checkbox("Πρόσβαση στις πωλήσεις POS").checked,false);
    assert.deepEqual(calls.find(x=>x.method==="POST"),{path:secondPath+"/activate",method:"POST",body:{}});
    await click(button("Backoffice"));
    assert.equal(document.querySelector('section[aria-label="Δικαιώματα POS"]').hidden,true);
    await click(button("Δικαιώματα / Απενεργοποίηση"));
    assert.equal(document.querySelector('input[name="fullName"]'),null);
    await click(checkbox(store.name));
    await click(button("Αποθήκευση πρόσβασης"));
    assert.deepEqual(calls.find(x=>x.method==="PUT"),{path:"/api/backoffice-staff/admin/accounts/staff",method:"PUT",
      body:{expectedRevision:1,active:true,grants:[{storeId:store.id,profile:"STOCKTAKER",capabilities:[]}]}});
    assert.match(document.querySelector("dialog").textContent,/Αποθηκεύτηκε και επαληθεύτηκε η πρόσβαση/);
  }finally{
    await act(async()=>root.unmount());
    dom.window.close();
    for(const [key,descriptor] of previous)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];
  }
});
