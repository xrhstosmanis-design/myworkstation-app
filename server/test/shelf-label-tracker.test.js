import test from "node:test";
import assert from "node:assert/strict";
import {readShelfLabelState,startShelfLabelTracking,markShelfLabelsPrinted,BASELINE_EVENT,PRINTED_EVENT} from "../src/services/shelf-label-tracker.js";

function fakeDb(state){
  const audit=state.audit;
  const q=async(strings,...v)=>{const sql=strings.join("?");
    if(sql.includes("to_regclass"))return [{name:"StoreOperatorAudit"}];
    if(sql.includes('FROM "Product" p'))return state.products;
    if(sql.includes("jsonb_array_elements")){const map=new Map();for(const a of audit.filter(a=>a.eventType===PRINTED_EVENT))for(const i of a.details.items)map.set(i.key,{key:i.key,cents:i.cents,at:a.createdAt});return [...map.values()];}
    if(sql.includes('"eventType"=?')&&sql.includes("ORDER BY \"createdAt\" DESC LIMIT 1")){const b=audit.filter(a=>a.eventType===BASELINE_EVENT).at(-1);return b?[{details:b.details,createdAt:b.createdAt}]:[];}
    return [];};
  const db={$queryRaw:q,$executeRaw:async(strings,...v)=>{audit.push({eventType:v[5],details:JSON.parse(v[6]),createdAt:new Date()});return 1}};
  db.$transaction=async fn=>fn(db);
  return db;
}
const scope={companyId:"c1",storeId:"st1"},actor={id:"u1"};

test("baseline, then new product and price change become pending; printing at current price clears them",async()=>{
  const state={audit:[],products:[{productId:"p1",name:"Νερό",price:"0.50",barcode:"5201111111110"},{productId:"p2",name:"Χυμός",price:"1.20",barcode:"5202222222221"},{productId:"p3",name:"Χύμα",price:"2.00",barcode:null}]};
  const db=fakeDb(state);
  assert.equal((await readShelfLabelState(db,scope)).tracking,false);
  assert.equal((await startShelfLabelTracking(db,scope,actor)).started,true);
  assert.equal((await readShelfLabelState(db,scope)).total,0);
  state.products[0].price="0.60";
  state.products.push({productId:"p4",name:"Νέο",price:"3.00",barcode:"5204444444443"},{productId:"p5",name:"Χωρίς barcode",price:"1.00",barcode:null},{productId:"p6",name:"Χωρίς τιμή",price:"0",barcode:"5206666666665"});
  const s=await readShelfLabelState(db,scope);
  assert.deepEqual(s.pending.map(x=>[x.barcode,x.reason,x.previousPrice]),[["5201111111110","PRICE_CHANGED",0.5],["5204444444443","NEW_PRODUCT",null]]);
  assert.equal(s.withoutBarcode[0].productId,"p5");assert.equal(s.withoutPrice[0].productId,"p6");
  const m=await markShelfLabelsPrinted(db,scope,actor,{items:[{barcode:"5201111111110",cents:60},{barcode:"5204444444443",cents:250}],source:"POS"});
  assert.equal(m.marked,1);assert.deepEqual(m.stale,["5204444444443"]);
  assert.deepEqual((await readShelfLabelState(db,scope)).pending.map(x=>x.barcode),["5204444444443"]);
  state.products[0].price="0.50";
  assert.deepEqual((await readShelfLabelState(db,scope)).pending.map(x=>[x.barcode,x.previousPrice]),[["5201111111110",0.6],["5204444444443",null]]);
});

test("21/12 LAB: a barcode that is not EAN/UPC is not pending for printing but listed as invalidBarcode",async()=>{
  const state={audit:[],products:[{productId:"p1",name:"Νερό",price:"0.40",barcode:"LAB-CLAUDE-20261221-01"}]};
  const db=fakeDb(state);
  await startShelfLabelTracking(db,scope,actor);
  state.products[0].price="0.50";
  const s=await readShelfLabelState(db,scope);
  assert.equal(s.total,0);assert.deepEqual(s.pending,[]);
  assert.deepEqual(s.invalidBarcode.map(x=>[x.barcode,x.reason,x.previousPrice]),[["LAB-CLAUDE-20261221-01","PRICE_CHANGED",0.4]]);
});

// 22/12/2026 (ρητή οδηγία ιδιοκτήτη): ετικέτες ραφιού μόνο με ενεργό Price Checker· αυτόματη έναρξη όταν είναι ενεργό.
import {createShelfLabelTrackerHandlers} from "../src/routes/shelf-label-tracker.js";
function routeRig(enabled){
  const state={audit:[],products:[{productId:"p1",name:"Νερό",price:"0.50",barcode:"5201111111110"}]};
  const db=fakeDb(state);
  db.store={findFirst:async({where})=>where.id==="st1"&&where.companyId==="c1"?{id:"st1",companyId:"c1"}:null};
  const h=createShelfLabelTrackerHandlers({db,priceCheckerEnabled:async()=>enabled.value,labelSettings:async()=>({format:"test"})});
  const call=async(fn,user={id:"u1",role:"OWNER",companyId:"c1"})=>{let out={status:200};
    const res={set(){},sendStatus(c){out={status:c};return res},status(c){out.status=c;return res},json(b){out.body=b;return res}};
    await fn({params:{storeId:"st1"},user,body:{}},res,e=>{throw e});return out;};
  return {state,h,call};
}

test("22/12: without Price Checker the POS sees no pending labels and start is refused",async()=>{
  const enabled={value:false};const {state,h,call}=routeRig(enabled);
  const p=await call(h.pending);
  assert.equal(p.body.tracking,false);assert.equal(p.body.priceCheckerRequired,true);assert.deepEqual(p.body.pending,[]);
  assert.equal(state.audit.length,0);
  const s=await call(h.start);
  assert.equal(s.status,403);assert.equal(s.body.code,"PRICE_CHECKER_REQUIRED");assert.equal(state.audit.length,0);
});

test("22/12: with Price Checker the first read starts tracking automatically, once",async()=>{
  const enabled={value:true};const {state,h,call}=routeRig(enabled);
  const p=await call(h.pending,{tokenType:"STORE_OPERATOR",storeId:"st1",operatorId:"op1",companyId:"c1"});
  assert.equal(p.body.tracking,true);assert.equal(p.body.total,0);assert.deepEqual(p.body.settings,{format:"test"});
  assert.equal(state.audit.filter(a=>a.eventType===BASELINE_EVENT).length,1);
  state.products[0].price="0.60";
  const again=await call(h.pending);
  assert.equal(again.body.total,1);assert.equal(state.audit.filter(a=>a.eventType===BASELINE_EVENT).length,1);
  enabled.value=false;
  assert.equal((await call(h.pending)).body.tracking,false);
});
