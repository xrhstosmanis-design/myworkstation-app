import {efoodPayloadHash} from "./foundation.js";

// LAB receiver session: accepts many provider events until it is closed or expires.
// Pure order-state rules. No sale, stock, payment or fiscal effect is derived here.
export const EFOOD_RECEIVER_SESSION="SESSION";
export const EFOOD_RECEIVER_MAX_SECONDS=7*24*60*60;

export function isEfoodReceiverSession(integration){return integration?.metadataJson?.receiverMode===EFOOD_RECEIVER_SESSION}

function cents(...values){
  for(const value of values){
    if(value===null||value===undefined||value==="")continue;
    if(typeof value!=="number"&&!(typeof value==="string"&&/^\d+(?:\.\d+)?$/.test(value.trim())))continue;
    const amount=Math.round(Number(value)*100);
    if(Number.isSafeInteger(amount)&&amount>=0)return amount;
  }
  return null;
}
function label(...values){
  for(const value of values){
    if(typeof value!=="string"&&typeof value!=="number")continue;
    const text=String(value).trim();
    if(text&&text.length<=300&&!/[\u0000-\u001f\u007f]/.test(text))return text;
  }
  return null;
}
function orderSource(payload){
  const nested=payload?.data?.order||payload?.order||payload?.data;
  return nested&&typeof nested==="object"&&!Array.isArray(nested)?{...nested,...payload}:payload||{};
}

// Only product references and provider-declared amounts are kept in clear text.
// Customer name, phone, address and notes stay exclusively inside the encrypted event.
export function buildEfoodOrderSnapshot(payload,parsed){
  const source=orderSource(payload);
  const lines=parsed.productRefs.map((ref,index)=>({line:index+1,externalProductId:ref.externalProductId,externalSku:ref.externalSku,name:ref.name,barcodes:ref.barcodes||[],quantity:ref.quantity}));
  const totalCents=cents(source.payment?.order_total,source.order_total,source.orderTotal,source.total);
  const paymentType=label(source.payment?.type,source.payment_type,source.paymentType);
  const displayCode=label(source.order_code,source.orderCode,source.external_order_id,source.externalOrderId,source.short_code);
  return {displayCode,paymentType,totalCents,lines,contentHash:lines.length?efoodPayloadHash({lines,totalCents,paymentType}):null};
}

// Decides the next stored state. Final states never reopen, whatever order events arrive in.
export function nextEfoodLabOrder(current,status,snapshot){
  const order=current||{status:null,displayCode:null,paymentType:null,totalCents:null,lines:[],contentHash:null,attention:null};
  const next={...order};
  const adopt=()=>{
    if(!order.contentHash&&snapshot.contentHash)Object.assign(next,{lines:snapshot.lines,totalCents:snapshot.totalCents,paymentType:snapshot.paymentType,contentHash:snapshot.contentHash});
    if(!order.displayCode)next.displayCode=snapshot.displayCode;
  };
  adopt();
  if(status==="READY_FOR_PICKUP"){
    if(order.contentHash&&snapshot.contentHash&&order.contentHash!==snapshot.contentHash)next.attention="CONTENT_CHANGED";
    next.status=order.status||"READY_FOR_PICKUP";
  }else if(status==="CANCELLED"){
    if(order.status==="DELIVERED")next.attention="CANCELLED_AFTER_DELIVERED";
    next.status="CANCELLED";
  }else if(status==="DELIVERED"){
    if(order.status==="CANCELLED")next.attention="DELIVERED_AFTER_CANCELLED";
    else next.status="DELIVERED";
  }else return null;
  return next;
}

// A provider retry may differ only in transport fields such as timestamps.
export function isEquivalentEfoodRetry({replay,parsed,snapshot,order}){
  if(!replay||replay.externalOrderId!==parsed.externalOrderId||replay.externalStatus!==parsed.status)return false;
  if(parsed.status!=="READY_FOR_PICKUP")return true;
  return Boolean(order&&(order.contentHash??null)===(snapshot.contentHash??null));
}
