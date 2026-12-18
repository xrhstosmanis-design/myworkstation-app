import {assertLifecycleMutation,readLifecycleGeneration,lifecycleMyDataLockKey} from '../src/services/store-lifecycle-generation.js';
import {lifecycleContext,withLifecycleContext} from '../src/services/store-lifecycle-context.js';
import {assertCustomerDemoOutboundAllowed,isCustomerDemoTenant} from "../src/customer-demo-runtime.js";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {myDataXmlDraftProvider,providerOriginalRecoveryLinkPattern} from "../src/mydata-original.js";
import * as xmlHelpers from "../src/mydata-xml.js";

test("real sync handler uses raw Supplier lookup and writes one draft, including unmatched suppliers",async()=>{
  const source=await readFile(new URL("../src/routes/commerce-mydata-inbox.js",import.meta.url),"utf8");
  const routes=new Map(),queries=[],writes=[];
  let matchingSupplier=true,alreadyExists=false,pendingOriginals=[],emptyDrafts=[];
  const acquired=[],prepared=[],replays=[],viewerDraftCalls=[];
  let storeCount=2;
  let companyId="company-one",storeId="store-one",environment="PRODUCTION";
  const tx={
    async $queryRawUnsafe(sql){assert.match(sql,/current_schema/);return [{schema:'public',fence:null}]},
    async $queryRaw(strings,...values){
      const sql=strings.join("?");queries.push({sql,values});
      if(sql.includes("pg_try_advisory_xact_lock"))return [{held:true}];
      if(sql.includes("pg_advisory_xact_lock_shared"))return [{locked:1}];
      if(sql.includes('FROM "MyDataInboundDocument"'))return alreadyExists?[{inboxId:"existing"}]:[];
      if(sql.includes('FROM "Supplier"'))return matchingSupplier?[{id:"supplier-one",name:"Supplier One"}]:[];
      throw new Error(`Unexpected transaction query: ${sql}`);
    },
    async $executeRaw(strings,...values){writes.push({sql:strings.join("?"),values});return 1}
  };
  const prisma={
    store:{async findFirst(){return {id:storeId,company:{taxId:"088888888",_count:{stores:storeCount}}}}},
    async $executeRawUnsafe(){return 0},
    async $queryRaw(strings){
      const sql=strings.join("?");
      if(sql.includes('FROM "StoreIntegrationCredential"'))return [{enabled:true,environment,credentialsEnc:"fixture"}];
      if(sql.includes('MAX('))return [{lastMark:"0"}];
      if(sql.includes('originalPending'))return pendingOriginals;
      if(sql.includes('automaticPrefillChecked'))return emptyDrafts;
      if(sql.includes('originalRecoveryVersion'))return [];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async $transaction(callback){return callback(tx)}
  };
  const key="__mydataPersistenceTest";
  globalThis[key]={assertLifecycleMutation,readLifecycleGeneration,lifecycleMyDataLockKey,lifecycleContext,withLifecycleContext,assertCustomerDemoOutboundAllowed,isCustomerDemoTenant,prisma,replayPanormouNovemberXmlDrafts:async(db,scope)=>{assert.equal(db,tx);replays.push(scope);return 5},myDataXmlDraftProvider,providerOriginalRecoveryLinkPattern,ensureInvoiceCommonDraftSchema:async()=>{},
    prepareMyDataXmlReviewDraft:async(db,row,actor,provider)=>{assert.equal(db,tx);prepared.push({row,actor,provider});return {purchaseOrderId:"draft"}},linkStoredPosInvoicePhotos:async()=>0,acquireOriginal:async(...args)=>{acquired.push(args);return {downloaded:true}},createViewerOnlyXmlDrafts:async(db,args)=>{viewerDraftCalls.push(args);return {created:0,failed:0}},myDataViewerOnlyMessage:"viewer-only",Router:()=>({post(path,...handlers){routes.set(path,handlers.at(-1))},get(){}}),...xmlHelpers};
  const injected=`import crypto from "node:crypto";
    const {assertLifecycleMutation,readLifecycleGeneration,lifecycleMyDataLockKey,lifecycleContext,withLifecycleContext,assertCustomerDemoOutboundAllowed,isCustomerDemoTenant,prisma,acquireOriginal,createViewerOnlyXmlDrafts,myDataViewerOnlyMessage,replayPanormouNovemberXmlDrafts,myDataXmlDraftProvider,providerOriginalRecoveryLinkPattern,ensureInvoiceCommonDraftSchema,prepareMyDataXmlReviewDraft,linkStoredPosInvoicePhotos,Router,invoiceNodes,invoiceSummary,myDataError,nextPage,unwrapMyDataXml}=globalThis.${key};
    const requireCompanyModule=()=>()=>{};
    const ensureStoreIntegrationSchema=async()=>{};
    const ensureMyDataBranchSchema=async()=>{},hasMyDataBranchMappings=async()=>false,readMyDataBranchForStore=async()=>null;
    const decryptStoreIntegrationCredentials=()=>({accountId:"fixture",secret:"fixture"});\n`;
  try{await import(`data:text/javascript;base64,${Buffer.from(injected+source.replace(/^import .*;\r?\n/gm,"")).toString("base64")}`)}finally{delete globalThis[key]}
  const handler=routes.get("/documents/mydata/sync");assert.equal(typeof handler,"function");
  const previousFetch=globalThis.fetch;
  const invoice=`<RequestedDoc><invoice><mark>12345</mark><issuer><vatNumber>099999999</vatNumber></issuer><counterpart><vatNumber>088888888</vatNumber></counterpart><invoiceHeader><aa>42</aa></invoiceHeader><invoiceSummary><totalGrossValue>12.40</totalGrossValue></invoiceSummary></invoice></RequestedDoc>`;
  globalThis.fetch=async()=>({ok:true,text:async()=>`<string>${invoice.replace(/</g,"&lt;").replace(/>/g,"&gt;")}</string>`});
  try{
    const run=async()=>{
      let result,failure;
      await handler({body:{storeId},license:{activeModules:["DOCUMENTS","AI_READER","INVENTORY"]},user:{companyId,id:"owner-one",role:"OWNER"}},{json(value){result=value}},error=>{failure=error});
      assert.ifError(failure);return result;
    };
    let result=await run();assert.equal(result.created,1);assert.equal(result.documents[0].supplierName,"Supplier One");
    const lookup=queries.find(q=>q.sql.includes('FROM "Supplier"'));
    assert.deepEqual(lookup.values,["company-one","099999999"]);
    assert.match(lookup.sql,/"companyId"=\? AND "taxId"=\?/);
    assert.equal(writes.length,2);assert.equal(writes[0].values[3],"supplier-one");assert.match(writes[0].sql,/'RECEIVED'/);
    matchingSupplier=false;writes.length=0;
    result=await run();assert.equal(result.created,1);assert.equal(result.documents[0].supplierName,null);assert.equal(writes[0].values[3],null);
    alreadyExists=true;writes.length=0;queries.length=0;
    result=await run();assert.equal(result.created,0);assert.equal(result.duplicates,1);assert.equal(writes.length,0);
    assert.equal(queries.some(q=>q.sql.includes('FROM "Supplier"')),false);
    assert.equal(result.stockUpdated,false);assert.equal(result.fiscalTransmission,false);
    assert.deepEqual(viewerDraftCalls.at(-1),{companyId:"company-one",storeId:"store-one",source:viewerDraftCalls.at(-1).source,actorId:"owner-one"});
    assert.match(viewerDraftCalls.at(-1).source,/^AADE_MYDATA_/);assert.equal(result.viewerXmlDrafts,0);
    pendingOriginals=[{inboxId:"pending-one"}];
    result=await run();assert.equal(result.originalsDownloaded,1);
    assert.deepEqual(acquired[0].slice(1),["company-one","store-one","pending-one","owner-one",true]);
    pendingOriginals=[];
    emptyDrafts=[{inboxId:"older-empty-draft"}];
    result=await run();
    assert.equal(result.originalsDownloaded,0);
    assert.deepEqual(acquired.at(-1).slice(1),["company-one","store-one","older-empty-draft","owner-one",true]);
    assert.equal(writes.length,0); // attachment helper mocked; receiving replay still writes nothing

    companyId="cmulmjjoa000oqlbfyi0h53ju";
    storeId="cmulmjjoc000qqlbf2bn2ifj0";
    environment="SANDBOX";
    alreadyExists=false;
    emptyDrafts=[];
    const viewers=[
      ["PAROCHOS","https://srv2.parochos.gr/fd/0123456789abcdef0123456789abcdef:1"],
      ["INVOSIGN","https://invosign.gr/viewinvoice.php?afm=EL099999999&amp;file=sample&amp;gvsenc=fixture"]
    ];
    for(const [index,[provider,url]] of viewers.entries()){
      const payload=invoice.replace("<aa>42</aa>","<aa>42</aa><issueDate>2026-11-28</issueDate><invoiceType>1.1</invoiceType>")
        .replace("<mark>12345</mark>",`<mark>${12345+index}</mark>`)
        .replace("</invoice>",`<downloadingInvoiceUrl>${url}</downloadingInvoiceUrl></invoice>`);
      globalThis.fetch=async()=>({ok:true,text:async()=>payload});
      writes.length=0;
      result=await run();
      assert.equal(result.created,1);
      assert.equal(prepared[index].provider,provider);
      assert.equal(prepared[index].row.storeId,storeId);
      assert.equal(prepared[index].row.rawPayload.originalPending,false);
      assert.match(writes[1].sql,/INSERT INTO "MyDataInboundDocument"/);
      alreadyExists=true;
      assert.equal((await run()).duplicates,1);
      assert.equal(prepared.length,index+1);
      alreadyExists=false;
    }
    storeId="other-store";
    result=await run();
    assert.equal(result.created,1);
    assert.equal(prepared.length,2);
    assert.equal(acquired.length,2);
    environment="PRODUCTION";
    storeId="cmwqvuxrx001is8g4uqlyzwg2";
    result=await run();
    assert.equal(result.created,1);
    assert.equal(prepared.length,3);
    assert.equal(prepared[2].row.storeId,storeId);
    assert.equal(result.xmlDraftsReplayed,5);
    assert.equal(replays.length,1);
    assert.equal(replays[0].companyVat,"088888888");
    storeId="other-store";
    await run();
    assert.equal(prepared.length,3);
    storeCount=1;
    result=await run();
    assert.equal(prepared.length,4);
    assert.equal(prepared[3].row.storeId,storeId);
    assert.equal(prepared[3].provider,"INVOSIGN");
    assert.equal(result.xmlDraftsReplayed,0);
    assert.equal(replays.length,1);
  }finally{globalThis.fetch=previousFetch}
});
