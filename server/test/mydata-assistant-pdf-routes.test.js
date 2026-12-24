import {walletActivityFromRequest} from "../src/services/ai-wallet-activity.js";
import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {z} from "zod";
import {loadInvoiceAssistantSource} from "../src/lib/invoice-assistant-source.js";
import * as review from "../src/routes/invoice-assistant-review.js";
import * as pageCount from "../src/lib/invoice-assistant-page-count.js";
import {invoiceAssistantImageViews} from "../src/lib/invoice-assistant-image-views.js";
import {invoiceAssistantProviderError} from "../src/lib/invoice-assistant-provider-error.js";
import {alreadyDiscountedUnitCosts,freeLineDiscounts,invoiceAssistantDiscounts} from "../src/lib/invoice-assistant-discounts.js";
import {invoiceAssistantModel} from "../src/lib/openai-model-defaults.js";
import {withInvoiceWalletScope,throwIfWalletError,invoiceWalletResponsesFetch as fetch} from "../src/services/ai-wallet-invoice-metering.js";
import {verifiedSetUnit} from "../src/lib/invoice-assistant-set-units.js";

test("actual source and preview handlers use identical inbox PDF, enforce context/module/role, and send no POS image to provider",async()=>{
 const objects=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",...Array(2).fill("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << >> >>")];
 let bytes="%PDF-1.4\n";objects.forEach((s,i)=>bytes+=`${i+1} 0 obj\n${s}\nendobj\n`);bytes+="trailer\n<< /Root 1 0 R >>\n%%EOF";
 const pdf="data:application/pdf;base64,"+Buffer.from(bytes).toString("base64"),queries=[],provider=[];
 let orderLines=[],answer={};
 const db={$queryRaw:async(strings,...values)=>{const sql=strings.join("?");queries.push({sql,values});
  if(sql.includes('FROM "PurchaseOrder"'))return values[1]==="c"?[{id:"d",storeId:"s",documentNumber:"42",totalGross:0,supplierId:"supplier"}]:[];
  if(sql.includes('FROM "MyDataInboundDocument"'))return values[0]==="i"&&values[1]==="c"&&values[2]==="s"?[{filename:"42.pdf",mimeType:"application/pdf",contentData:pdf}]:[];
  if(sql.includes('FROM "Supplier"'))return sql.includes('"taxId" FROM')?[{taxId:"099999999"}]:[];
  if(sql.includes('FROM "PurchaseOrderLine"'))return orderLines;
  throw Error("unexpected fallback/write: "+sql);
 }};
 const routes=[];const router={get:(path,...handlers)=>routes.push({method:"GET",handlers}),post:(path,...handlers)=>routes.push({method:"POST",handlers})};
 const modules=[];let denied="";
 const deps={alreadyDiscountedUnitCosts,freeLineDiscounts,invoiceAssistantModel,walletActivityFromRequest,withInvoiceWalletScope,throwIfWalletError,fetch,Router:()=>router,z,prisma:db,loadInvoiceAssistantSource,requireCompanyModule:name=>(req,res,next)=>{modules.push(name);if(name===denied)return res.status(403).json({error:"module denied"});next()},...review,...pageCount,invoiceAssistantImageViews,invoiceAssistantProviderError,invoiceAssistantDiscounts,verifiedSetUnit};
 const source=(await readFile(new URL("../src/routes/invoice-assistant-pos.js",import.meta.url),"utf8")).replace(/^import .*;\n/gm,"").replace("export default router;","return router;");
 new Function(...Object.keys(deps),source)(...Object.values(deps));
 const call=async(method,input,overrides={})=>{let status=200,body,error;const req={method,user:{companyId:"c",role:"OWNER"},params:{orderId:"o"},query:method==="GET"?input:{},body:method==="POST"?input:{},...overrides};const res={status:n=>(status=n,res),json:x=>(body=x,res)};const handlers=routes.find(r=>r.method===method).handlers;
  const run=async i=>{if(i>=handlers.length)return;let downstream;await handlers[i](req,res,e=>{if(e)error=e;else downstream=run(i+1)});await downstream};await run(0);if(error)throw error;return {status,body};
 };
 const oldFetch=globalThis.fetch,oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="isolated-placeholder";
 globalThis.fetch=async(url,options)=>{assert.equal(url,"https://api.openai.com/v1/responses");provider.push(JSON.parse(options.body));return {ok:true,json:async()=>({output_text:JSON.stringify({assistantMessage:"isolated review",printedTotal:"0",printedQuantityTotal:"0",printedNetTotal:"0",printedLines:[],corrections:[],expectedPageCount:2,visiblePageNumbers:[1,2],singlePageComplete:false,exciseColumnAbsent:true,unnumberedPageEvidence:[],...answer})})}};
 try{
  const displayed=await call("GET",{inboxId:"i",storeId:"s"});assert.equal(displayed.status,200);assert.equal(displayed.body.pages[0].dataUrl,pdf);
  const read=await call("POST",{inboxId:"i",storeId:"s",message:"Check PDF",history:[]});assert.equal(read.status,200);assert.equal(read.body.reviewOnly,true);assert.equal(provider.length,1);
  const files=provider[0].input[0].content.filter(c=>c.type==="input_file");assert.deepEqual(files,[{type:"input_file",filename:"42.pdf",file_data:pdf}]);assert.equal(provider[0].input[0].content.some(c=>c.type==="input_image"),false);assert.match(provider[0].input[0].content[0].text,/2 φυσικές σελίδες/);
  // ΤΔΑ1555: the unit price is printed after the 20%, which stays visible on paper.
  orderLines=[{id:"l1",supplierCode:"000169",description:"ΠΑΣΤΕΛΙ ΑΝΑΜΕΙΚΤΟ",quantity:6,invoiceUnit:"PIECE",stockUnitsPerInvoiceUnit:1,unitCost:0.7167,discount1:0,discount2:0,discount3:0,exciseTotal:0,vatRate:13,netAmount:4.3,grossAmount:4.86}];
  const printed=(sequence,supplierCode,quantity,unitCost,unitDiscountAmount,netAmount,grossAmount,matchingLineId="")=>({sequence,supplierCode,description:`ΕΙΔΟΣ ${supplierCode}`,quantity,invoiceUnit:"PIECE",stockUnitsPerInvoiceUnit:"1",unitCost,unitDiscountAmount,lineDiscountAmount:"0",discount1:"20",discount2:"0",discount3:"0",exciseTotal:"0",vatRate:"13",netAmount,grossAmount,matchingLineId,confidence:"certain",reviewReason:""});
  answer={printedTotal:"26,16",printedQuantityTotal:"",printedNetTotal:"23,15",
   printedLines:[printed("1","000169","6","0,72","0,18","4,30","4,86","l1"),printed("2","000024","6","0,72","0,18","4,30","4,86"),printed("3","000025","6","0,85","0,21","5,10","5,76"),printed("4","000012","12","0,79","0,20","9,45","10,68")],
   corrections:[{lineId:"l1",field:"discount1",value:"20",reason:"printed 20%"},{lineId:"l1",field:"unitCost",value:"0,72",reason:"printed price"}]};
  const net=await call("POST",{inboxId:"i",storeId:"s",message:"Check PDF",history:[]});assert.equal(net.status,200);
  assert.equal(net.body.pagesComplete,true,net.body.pageWarning);
  assert.deepEqual(net.body.printedLines.map(line=>[line.discount1,line.discount2,line.discount3,line.confidence]),Array(4).fill(["0","0","0","certain"]));
  assert.ok(Math.abs(net.body.printedLines.reduce((sum,line)=>sum+Number(line.quantity)*Number(line.unitCost),0)-23.15)<0.001);
  assert.deepEqual(net.body.corrections,[]);
  // A price printed before the discount keeps its 20%.
  answer={printedTotal:"4,86",printedQuantityTotal:"",printedNetTotal:"4,30",printedLines:[{...printed("1","000169","6","0,896","0","4,30","4,86","l1")}]};
  const before=await call("POST",{inboxId:"i",storeId:"s",message:"Check PDF",history:[]});assert.equal(before.body.printedLines[0].discount1,"20");assert.equal(before.body.printedLines[0].unitCost,"0,896");
  orderLines=[];answer={};const calls=provider.length;
  for(const method of ["GET","POST"]){const base={inboxId:"i",storeId:"s",message:"Review"};
   assert.equal((await call(method,{...base,storeId:"wrong"})).status,409);
   assert.equal((await call(method,{...base,inboxId:"other"})).status,409);
   assert.equal((await call(method,{...base,storeId:undefined})).status,400);
   assert.equal((await call(method,base,{user:{companyId:"foreign",role:"OWNER"}})).status,404);
   assert.equal((await call(method,base,{user:{companyId:"c",role:"OWNER",tokenType:"STORE_OPERATOR"},posPurchaseOrderAccess:{storeId:"s"}})).status,403);
   denied="DOCUMENTS";assert.equal((await call(method,base)).status,403);denied="INVENTORY";assert.equal((await call(method,base)).status,403);denied="";
  }
  assert.equal(provider.length,calls);assert.ok(modules.includes("AI_READER")&&modules.includes("DOCUMENTS")&&modules.includes("INVENTORY"));
  assert.equal(queries.some(q=>/UPDATE|INSERT|DELETE/.test(q.sql)),false);
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey}
});
