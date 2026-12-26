const PAYMENT_LABELS={CASH:"ΜΕΤΡΗΤΑ",CARD:"ΚΑΡΤΑ"};
export function resolveRbsCapDriverV1PaymentCode({storeId,paymentMethod,operationChannel="COUNTER",settings=null}={}){
  if(settings){
    const code=paymentMethod==="CASH"&&operationChannel==="COUNTER"?settings.cashCode:paymentMethod==="CARD"?(["COUNTER","COUNTER_DELAYED"].includes(operationChannel)?settings.cardCode:["DELIVERY_DELAYED","SECONDARY_IMMEDIATE"].includes(operationChannel)?settings.deliveryCode:null):null;
    if(/^\d{1,2}$/.test(String(code??"")))return String(code);
    throw new Error("Δεν έχει επιβεβαιωθεί ο κωδικός πληρωμής CAP Driver για αυτόν τον τρόπο πληρωμής.");
  }
  if(storeId!=="kat-store")throw new Error("Δεν έχει επιβεβαιωθεί ο κωδικός πληρωμής CAP Driver για την ταμειακή αυτού του καταστήματος.");
  if(paymentMethod==="CASH")return "6";
  if(paymentMethod!=="CARD")throw new Error("Unsupported CAP Driver payment method");
  if(operationChannel==="COUNTER")return "2";
  if(operationChannel==="DELIVERY_DELAYED"&&storeId==="kat-store")return "3";
  throw new Error("Δεν έχει επιβεβαιωθεί ο κωδικός πληρωμής CAP Driver για το Delivery αυτού του καταστήματος.");
}
const FINAL_OUTCOMES=new Set(["CONFIRMED","DECLINED","REQUIRES_CHECK"]);
export const RBS_CAP_DRIVER_KIOSK_VAT_PROFILES=new Map([
  ["1",{department:1,vatRate:13}],
  ["42",{department:2,vatRate:13}],
  ["7",{department:4,vatRate:13}],
  ["15",{department:6,vatRate:24}],
  ["227",{department:6,vatRate:24}],
  ["45",{department:7,vatRate:0}],
  ["104",{department:8,vatRate:6}],
  ["17",{department:13,vatRate:24}],
  ["228",{department:14,vatRate:24}],
  ["63",{department:21,vatRate:0}]
]);

// Diadoxou's confirmed Kiosk register uses different departments for the same
// legacy VAT codes. Evidence: 2026-09-29 register-mapping/tobacco checkpoints;
// department 5 / 13% independently re-observed in Kiosk on 2026-10-08.
// Services has no confirmed legacy code and is deliberately absent.
const DIADOXOU_VAT_PROFILES=new Map([
  ["12",{department:1,vatRate:0}],
  ["45",{department:3,vatRate:0}],
  ["21",{department:4,vatRate:6}],
  ["42",{department:5,vatRate:13}],
  ["15",{department:6,vatRate:24}],
  ["62",{department:8,vatRate:0}],
  ["63",{department:9,vatRate:0}]
]);

// Acharnon DNA26017643: catalogue internal VAT codes are the register
// department numbers. Do not translate them using KAT/Diadoxou mappings.
const ACHARNON_VAT_PROFILES=new Map([
  ["1",{department:1,vatRate:0}],
  ["2",{department:2,vatRate:0}],
  ["3",{department:3,vatRate:0}],
  ["4",{department:4,vatRate:6}],
  ["5",{department:5,vatRate:13}],
  ["6",{department:6,vatRate:24}],
  ["7",{department:7,vatRate:24}],
  ["8",{department:8,vatRate:0}],
  ["9",{department:9,vatRate:0}],
  ["17",{department:17,vatRate:24}],
  ["18",{department:18,vatRate:24}]
]);

// Panormou DCR: the Kiosk Manager ID and the RBS department are distinct.
const PANORMOU_VAT_PROFILES=new Map([
  ["12",{department:1,vatRate:0}],
  ["45",{department:2,vatRate:0}],
  ["72",{department:3,vatRate:0}],
  ["42",{department:4,vatRate:13}],
  ["15",{department:5,vatRate:24}],
  ["64",{department:6,vatRate:6}],
  ["73",{department:7,vatRate:24}],
  ["66",{department:8,vatRate:24}],
  ["63",{department:10,vatRate:0}]
]);

// Drakou's confirmed Kiosk departments. The service row has a blank legacy
// VAT code; its separate record ID must not become a fiscal VAT code.
const DRAKOU_VAT_PROFILES=new Map([
  ["12",{department:1,vatRate:0}],
  ["14",{department:2,vatRate:0}],
  ["45",{department:3,vatRate:0}],
  ["21",{department:4,vatRate:6}],
  ["42",{department:5,vatRate:13}],
  ["15",{department:6,vatRate:24}],
  ["",{department:7,vatRate:24}],
  ["62",{department:8,vatRate:0}],
  ["63",{department:9,vatRate:0}]
]);

// Psychiko: the store's own VAT departments carry no legacy Kiosk ID, so only a
// blank code resolves, by the exact register department and VAT pair.
const PSYCHIKO_VAT_PROFILES=[
  {department:1,vatRate:0},
  {department:3,vatRate:0},
  {department:4,vatRate:6},
  {department:5,vatRate:13},
  {department:6,vatRate:24},
  {department:7,vatRate:24},
  {department:8,vatRate:0},
  {department:9,vatRate:0}
];

const DIADOXOU={companyId:"cmulmjjoa000oqlbfyi0h53ju",storeId:"cmulmjjoc000qqlbf2bn2ifj0"};
function fixedStore({companyId,storeId,storeCompanyId}={}){
  // Keep the tenant binding in private service configuration. The store's
  // server-loaded owner must also match the authenticated company.
  const drakouCompanyId=String(process.env.RBS_CAP_DRIVER_DRAKOU_COMPANY_ID??"").trim();
  const drakouStoreId=String(process.env.RBS_CAP_DRIVER_DRAKOU_STORE_ID??"").trim();
  const drakou=Boolean(drakouCompanyId&&drakouStoreId&&companyId===drakouCompanyId
    &&storeId===drakouStoreId&&storeCompanyId===companyId);
  const acharnon=storeId==="cmw0pwyvo000uokg2jrjm1p0c"
    &&typeof companyId==="string"&&companyId.length>0&&companyId===storeCompanyId;
  const panormou=companyId==="cmwqvuxru001gs8g43mop69tt"&&storeId==="cmwqvuxrx001is8g4uqlyzwg2";
  const psychiko=companyId==="cmwxd35ec000oq8frt6gckxi4"&&storeId==="cmwxd35fi000qq8frsb1jl3cq";
  return {drakou,acharnon,panormou,psychiko,diadoxou:companyId===DIADOXOU.companyId&&storeId===DIADOXOU.storeId};
}
// Stores whose register was reviewed in code before departments could be confirmed on screen.
export function isFixedRbsStore(scope={}){return scope.storeId==="kat-store"||Object.values(fixedStore(scope)).some(Boolean)}

export function resolveRbsCapDriverFiscalProfile({companyId,storeId,storeCompanyId,vatCode,department,vatRate,confirmedDepartments}={}){
  if(Array.isArray(confirmedDepartments)){
    const rate=String(vatRate??"").trim()===""?NaN:Number(vatRate),match=confirmedDepartments.filter(row=>row.department===Number(department)&&Math.abs(row.vatRate-rate)<=0.001);
    if(!match.length)throw new Error(`Το τμήμα ${department} με ΦΠΑ ${vatRate}% δεν υπάρχει στα τμήματα της ταμειακής. Έλεγξε το Τμήμα ΦΠΑ του είδους.`);
    if(!match.some(row=>row.confirmed===true))throw new Error(`Το τμήμα ${department} άλλαξε μετά την επιβεβαίωση. Χρειάζεται νέα επιβεβαίωση στις Ρυθμίσεις RBS.`);
    return {department:Number(department),vatRate:rate};
  }
  const {drakou,acharnon,panormou,psychiko,diadoxou}=fixedStore({companyId,storeId,storeCompanyId});
  const profiles=drakou?DRAKOU_VAT_PROFILES:panormou?PANORMOU_VAT_PROFILES:acharnon?ACHARNON_VAT_PROFILES
    :diadoxou?DIADOXOU_VAT_PROFILES:RBS_CAP_DRIVER_KIOSK_VAT_PROFILES;
  const code=String(vatCode??"").trim();
  // Panormou's imported catalogue omitted legacy IDs. A blank code can
  // resolve only by an exact, confirmed RBS department and VAT pair.
  const profile=psychiko&&code?undefined:!drakou&&(panormou||psychiko)&&!code
    ?[...(psychiko?PSYCHIKO_VAT_PROFILES:profiles.values())].find(entry=>entry.department===Number(department)&&entry.vatRate===Number(vatRate)&&String(vatRate??"").trim()!=="")
    :profiles.get(code);
  const explicitVatRate=typeof vatRate==="number"||(typeof vatRate==="string"&&vatRate.trim()!=="");
  if((drakou&&!explicitVatRate)||!profile||Number(department)!==profile.department||!Number.isFinite(Number(vatRate))||Math.abs(Number(vatRate)-profile.vatRate)>0.001)throw new Error("Kiosk VAT code, register department and VAT rate do not match the confirmed register profile");
  return profile;
}

export function rbsCapDriverSaleFiscalStatus(confirmedRequest){return confirmedRequest?"ISSUED":"NON_FISCAL"}
const cp1253Decoder=new TextDecoder("windows-1253",{fatal:true});
const cp1253EncodeMap=new Map();
for(let byte=0;byte<256;byte++){
  try{
    const decoded=cp1253Decoder.decode(Uint8Array.of(byte));
    if(decoded.length===1&&!cp1253EncodeMap.has(decoded))cp1253EncodeMap.set(decoded,byte);
  }catch{}
}

function field(value,label,{required=true,maxLength=80,replaceSlashes=false}={}){
  const result=String(value??"").trim();
  if(required&&!result)throw new Error(`${label} is required`);
  if(result.length>maxLength||/[\r\n]/.test(result)||(!replaceSlashes&&/\//.test(result)))throw new Error(`${label} contains an unsupported CAP Driver character`);
  const safe=replaceSlashes?result.replace(/\//g," ").trim():result;
  if(required&&!safe)throw new Error(`${label} is required`);
  return safe;
}

function fixed(value,places,label){
  const number=Number(value);
  if(!Number.isFinite(number)||number<0)throw new Error(`${label} must be a non-negative number`);
  return number.toFixed(places);
}

export function cp1253Bytes(text){
  // Windows-1253 is single-byte for Greek text. Reject unsupported characters
  // rather than silently replacing part of a receipt description.
  const bytes=[];
  for(const character of text){
    const byte=cp1253EncodeMap.get(character);
    if(byte===undefined)throw new Error(`Character ${character} is not supported by Windows-1253`);
    bytes.push(byte);
  }
  return Uint8Array.from(bytes);
}

// CAP uses a single Greek code page. Romanize Russian letters only in the
// printed item name. Keep the original value for checkout, audit and retries.
const russianLetters="абвгдеёжзийклмнопрстуфхцчшщъыьэюя";
const romanLetters=[
  "a","b","v","g","d","e","yo","zh","z","i","y","k","l","m","n","o","p",
  "r","s","t","u","f","kh","ts","ch","sh","shch",'"',"y","'","e","yu","ya"
];
function printedItemDescription(value){
  const name=field(value,"line description",{replaceSlashes:true});
  const printed=name.replace(/[А-Яа-яЁё]/g,letter=>{
    const lower=letter.toLowerCase();
    const latin=romanLetters[russianLetters.indexOf(lower)];
    return letter===lower?latin:latin[0].toUpperCase()+latin.slice(1);
  });
  // Expansion must never truncate the item or change the CAP field boundaries.
  return field(printed,"line description");
}

export function buildRbsCapDriverV1Command({items,paymentMethod,total,paymentCode,paymentLabel,codePage="1253"}={}){
  if(codePage!=="1253")throw new Error("CAP Driver v1 requires the explicitly configured code page 1253");
  if(!Array.isArray(items)||items.length===0)throw new Error("At least one sale line is required");
  if(!["CASH","CARD"].includes(paymentMethod))throw new Error("CAP Driver v1 first stage supports only cash or card");
  const code=String(paymentCode??"").trim();
  if(!/^\d{1,2}$/.test(code))throw new Error("The register payment code must be explicitly mapped");
  const label=field(paymentLabel||PAYMENT_LABELS[paymentMethod],"payment label",{maxLength:24});
  const lines=["HL/"];
  for(const item of items){
    // Slash is the CAP field delimiter. Keep the catalog/checkout name intact,
    // but serialize its slashes as spaces; every other field guard still applies.
    const description=printedItemDescription(item.description);
    const barcode=field(item.barcode,"barcode",{required:false,maxLength:32});
    const quantity=fixed(item.quantity,3,"quantity");
    const unitPrice=fixed(item.unitPrice,2,"unit price");
    const department=String(item.fiscalDepartment??"").trim();
    if(!/^\d{1,2}$/.test(department))throw new Error(`Fiscal department mapping is missing for ${description}`);
    const vatRate=fixed(item.vatRate,1,"VAT rate");
    if(item.registerVatRate!==undefined&&item.registerVatRate!==null&&Math.abs(Number(item.registerVatRate)-Number(vatRate))>0.001)throw new Error(`Fiscal department VAT does not match ${description}`);
    lines.push(`SL/${description}/${barcode}/${quantity}/${unitPrice}/${department}/${vatRate}`);
  }
  // Keep one final CR command in the file. No CL/ER or second payment is added.
  lines.push(`CR/${code}/${fixed(total,2,"total")}/${label}`);
  const text=lines.join("\r\n");
  return {text,bytes:cp1253Bytes(text+"\r\n"),paymentMethod,externalExecution:true};
}

export function transitionRbsFiscalRequest(currentStatus,outcome){
  if(currentStatus!=="DISPATCHED")throw new Error("Operator result is accepted only after the one-shot command was dispatched");
  if(!["YES","NO","UNCERTAIN"].includes(outcome))throw new Error("Unsupported operator result");
  if(outcome==="YES")return {status:"CONFIRMED",allowSaleCommit:true,allowResend:false};
  if(outcome==="NO")return {status:"DECLINED",allowSaleCommit:false,allowResend:false};
  return {status:"REQUIRES_CHECK",allowSaleCommit:false,allowResend:false};
}

export function mayDispatchRbsFiscalRequest(status){
  return status==="PREPARED";
}

export function claimRbsCapDriverV1Request(status){
  if(status!=="PREPARED")throw new Error("Only a prepared CAP Driver request can be claimed");
  return {status:"CLAIMED",allowResend:false};
}

export function transitionRbsCapDriverV1OperatorOutcome(status,paymentMethod,outcome){
  if(!["CASH","CARD"].includes(paymentMethod))throw new Error("Unsupported payment method for a CAP Driver request");
  if(outcome==="UNCERTAIN"&&["CLAIMED","DISPATCHED"].includes(status))return {status:"REQUIRES_CHECK",allowSaleCommit:false,allowResend:false};
  if(["CLAIMED","REQUIRES_CHECK"].includes(status)&&outcome==="YES")return {status:"OPERATOR_CONFIRMED",allowSaleCommit:true,allowResend:false,manuallyReviewed:true};
  if(["CLAIMED","REQUIRES_CHECK"].includes(status)&&outcome==="NO")return {status:"DECLINED",allowSaleCommit:false,allowResend:false,manuallyReviewed:true};
  if(paymentMethod!=="CARD")throw new Error("Operator Yes/No applies to card transactions unless an uncertain result is under manual review");
  if(status!=="DISPATCHED")throw new Error("Card result is accepted only after one-shot dispatch");
  if(outcome==="YES")return {status:"OPERATOR_CONFIRMED",allowSaleCommit:true,allowResend:false};
  if(outcome==="NO")return {status:"DECLINED",allowSaleCommit:false,allowResend:false};
  throw new Error("Unsupported operator result");
}

export function isFinalRbsFiscalRequestStatus(status){
  return FINAL_OUTCOMES.has(status);
}
