import {build} from "esbuild";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";

export async function verifyCashPaperViewer({cdp,evaluate,out}){
  await build({entryPoints:["server/e2e/cash-paper-viewer-fixture.jsx"],bundle:true,
    outfile:path.join(out,"paper.js"),define:{"process.env.NODE_ENV":'"production"'},
    loader:{".woff2":"dataurl",".png":"dataurl",".svg":"dataurl"}});
  const file=path.join(out,"paper.html");
  await fs.writeFile(file,'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="paper.css"><div id="root"></div><script src="paper.js"></script>');
  for(const [width,height,staff] of [[1440,900,false],[390,844,true]]){
    const {targetId}=await cdp("Target.createTarget",{url:"about:blank"});
    const {sessionId}=await cdp("Target.attachToTarget",{targetId,flatten:true});
    const run=expr=>evaluate(sessionId,expr);
    const wait=async expr=>{
      for(let i=0;i<100;i++){
        if(await run(expr))return;
        await new Promise(resolve=>setTimeout(resolve,40));
      }
      assert.fail(width+"px timed out waiting for "+expr);
    };
    const click=async selector=>{
      const el="document.querySelector("+JSON.stringify(selector)+")";
      await wait(el+" && !"+el+".disabled");
      const point=await run(`(()=>{
        const e=${el};
        e.scrollIntoView({block:"center"});
        const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        return e.contains(document.elementFromPoint(x,y))?{x,y}:null;
      })()`);
      assert.ok(point,width+"px blocked "+selector);
      for(const type of ["mousePressed","mouseReleased"])
        await cdp("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,...point},sessionId);
    };
    try{
      await cdp("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false},sessionId);
      await cdp("Page.navigate",{url:pathToFileURL(file).href+(staff?"?staff":"")},sessionId);
      await wait("!!document.querySelector('input')");
      const date=value=>run(`(()=>{
        const input=document.querySelector("input");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,"${value}");
        input.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
      await date("2026-12-13");
      await click("form button");
      await click("details summary");
      await wait("document.querySelector('details img').naturalWidth===900");
      await click("details > button");
      await wait("!!document.querySelector('dialog[open] img')");
      const rect="document.querySelector('dialog img').getBoundingClientRect()";
      await wait(rect+".height>"+rect+".width");
      await click('[aria-label="Περιστροφή αριστερά"]');
      await wait(rect+".width>"+rect+".height");
      const fit=await run(rect+".width");
      await click('[aria-label="Μεγέθυνση"]');
      await wait(rect+".width>"+fit*1.4);
      await click('[aria-label="Σμίκρυνση"]');
      await click('[aria-label="Περιστροφή δεξιά"]');
      await wait(rect+".height>"+rect+".width");
      await click('[aria-label="Μεγέθυνση"]');
      await click("dialog button:nth-last-child(2)");
      await wait("document.querySelector('output').textContent==='100%'");
      assert.ok(await run("document.querySelector('dialog img').src===document.querySelector('details > button img').src"));
      await click("dialog button:last-child");
      await wait("!document.querySelector('dialog[open]')");
      await date("2026-12-12");
      await wait("!document.querySelector('details img')");
      const base=staff?"/api/backoffice-staff/cash":"/api/cash-papers";
      assert.deepEqual(await run("window.calls"),[base+"/stores/demo/pos-submission?cashDay=2026-12-13"]);
      console.log("Cash paper viewer Chromium PASS",width,staff?"staff":"owner");
    }finally{await cdp("Target.closeTarget",{targetId});}
  }
}
