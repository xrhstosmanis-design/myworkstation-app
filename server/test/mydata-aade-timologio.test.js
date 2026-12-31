import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {originalDownloadUrl,fetchOriginalPdf,myDataOriginalRetryPending,aadeTimologioPrintUrl} from "../src/mydata-original.js";
import {parseAadeTimologioLines} from "../src/lib/mydata-aggregate-original-lines.js";

// 30/12/2026: the free AADE «timologio» application (mydatapi.aade.gr). Real token order of the
// PDF text layer (ΚΟΣΣΙΕΡΗ 0 3601, ΤΑΚΗΣ 0 786); descriptions are synthetic.
const xml=url=>`<invoice><downloadingInvoiceUrl>${url}</downloadingInvoiceUrl></invoice>`;
const Q="AbCdEfGhIjKlMnOpQrStUvWxYz0123456789%2bTestOnly%2fSynthetic%3d";
const VIEW=`https://mydatapi.aade.gr/myDATA/TimologioQR/ViewTimologioAade?q=${Q}`;
const PRINT="https://mydatapi.aade.gr/myDATA/timologioPub/PrintInvoiceByEmail?q=SyntheticPrintToken0123456789abcdefABCDEF";
const HEADER="Κωδ. Περιγραφή Ποσότητα Μ.Μ. Τιμή (€) Έκπτωση (€) Αξία (€) ΦΠΑ % ΦΠΑ (€) Τελ. Αξία (€) A/A";

test("AADE timologio links are kept as they are; anything else fails closed",()=>{
  assert.equal(originalDownloadUrl(xml(VIEW),"053811977"),VIEW);
  const bad=url=>assert.throws(()=>originalDownloadUrl(xml(url),"053811977"));
  bad(VIEW.replace("ViewTimologioAade","QRInfo"));
  bad(VIEW.replace("https://","http://"));
  bad(VIEW.replace("mydatapi.aade.gr","mydatapi.aade.gr.example"));
  bad(VIEW+"&x=1");
  bad(`${VIEW}#x`);
  assert.throws(()=>originalDownloadUrl(xml(VIEW),"05381197"));
  assert.equal(aadeTimologioPrintUrl(PRINT),PRINT);
  assert.equal(aadeTimologioPrintUrl(PRINT.replace("mydatapi.aade.gr","evil.example")),null);
  assert.equal(aadeTimologioPrintUrl(PRINT.replace("PrintInvoiceByEmail","Other")),null);
});

test("the download follows only the AADE print redirect",async()=>{
  const row={issuerVat:"053811977",counterpartVat:"802462100",mark:"400016560438444",series:"0",documentNumber:"3601",rawPayload:{xml:xml(VIEW)}};
  const pdf=Buffer.from("%PDF-1.4\n"+"x".repeat(200));
  const calls=[];
  const fetcher=async(url,options)=>{
    calls.push([url,options.redirect]);
    if(url===VIEW)return new Response(null,{status:302,headers:{location:PRINT}});
    if(url===PRINT)return new Response(pdf,{status:200,headers:{"content-type":"application/pdf"}});
    throw new Error("unexpected "+url);
  };
  const reader=async()=>({text:"Α.Φ.Μ. 053811977 400016560438444 0 3601 29/12/2026 Α.Φ.Μ.: 802462100",pageCount:1});
  const result=await fetchOriginalPdf(row,fetcher,reader);
  assert.equal(result.pageCount,1);
  assert.deepEqual(calls,[[VIEW,"manual"],[PRINT,"error"]]);
  const away=async url=>url===VIEW?new Response(null,{status:302,headers:{location:"https://evil.example/x.pdf"}}):assert.fail("followed "+url);
  await assert.rejects(fetchOriginalPdf(row,away,reader),/ανακατεύθυνση/);
});

test("links that failed as unsupported get one more bounded attempt",()=>{
  assert.equal(myDataOriginalRetryPending({host:"mydatapi.aade.gr",attempts:3,failureStage:"other"}),true);
  assert.equal(myDataOriginalRetryPending({host:"mydatapi.aade.gr",attempts:3}),true);
  assert.equal(myDataOriginalRetryPending({host:"mydatapi.aade.gr",attempts:3,failureStage:"identity"}),false);
  assert.equal(myDataOriginalRetryPending({host:"mydatapi.aade.gr",attempts:4,failureStage:"other"}),false);
  const route=readFileSync(new URL("../src/routes/commerce-mydata-inbox.js",import.meta.url),"utf8");
  assert.equal(route.split("https://mydatapi[.]aade[.]gr/myDATA/TimologioQR/ViewTimologioAade[?]q=").length-1,2);
  const original=readFileSync(new URL("../src/mydata-original.js",import.meta.url),"utf8");
  assert.ok(original.includes("epsilondigital-3rdpartd\\.epsilonnet\\.gr|mydatapi\\.aade\\.gr|"));
});

const doc=(rows,footer)=>`ΚΟΣΣΙΕΡΗ Α.Φ.Μ. 053811977 ${HEADER} ${rows.join(" ")} Σύνολα ${footer} Συνολ. Αξία`;
test("reads AADE timologio rows with one or two VAT rates and service rows without unit",()=>{
  const text=doc(["1 22 ΚΡΙΤΣΙΝΙ ΔΟΚΙΜΗΣ 7 τμχ 0,95 0,00 6,65 13% 0,86 7,51",
    "2 ΠΡ.8 ΠΙΤΑ 32 ΕΚ ΔΟΚΙΜΗΣ 10 τμχ 6,90 0,00 69,00 13% 8,97 77,97",
    "3 ΥΠ.2 ΜΕΤΑΦΟΡΙΚΑ 1 6,05 0,00 6,05 24% 1,45 7,50"],"0,00 81,70 11,28 92,98 0,00");
  const totals={netAmount:81.70,vatAmount:11.28,grossAmount:92.98};
  assert.deepEqual(parseAadeTimologioLines(text,1,totals)?.lines.map(l=>[l.itemCode,l.description,l.quantity,l.unit,l.netAmount,l.vatRate,l.vatAmount]),[
    ["22","ΚΡΙΤΣΙΝΙ ΔΟΚΙΜΗΣ",7,"τεμ.",6.65,13,0.86],["ΠΡ.8","ΠΙΤΑ 32 ΕΚ ΔΟΚΙΜΗΣ",10,"τεμ.",69,13,8.97],["ΥΠ.2","ΜΕΤΑΦΟΡΙΚΑ",1,"τεμ.",6.05,24,1.45]]);
  const kg=parseAadeTimologioLines(doc(["1 9 ΜΠΑΝΑΝΕΣ 3,580 κιλ 1,50 0,02 5,35 13% 0,70 6,05"],"0,02 5,35 0,70 6,05 0,00"),1,{netAmount:5.35,vatAmount:0.70,grossAmount:6.05});
  assert.deepEqual(kg?.lines.map(l=>[l.quantity,l.unit,l.printedMeasureUnit]),[[3.58,"κιλά","KG"]]);
});

test("AADE timologio rows are refused on any disagreement",()=>{
  const totals={netAmount:6.65,vatAmount:0.86,grossAmount:7.51};
  const one=row=>parseAadeTimologioLines(doc([row],"0,00 6,65 0,86 7,51 0,00"),1,totals);
  assert.ok(one("1 22 ΚΡΙΤΣΙΝΙ 7 τμχ 0,95 0,00 6,65 13% 0,86 7,51"));
  assert.equal(one("1 22 ΚΡΙΤΣΙΝΙ 7 τμχ 0,95 0,00 6,65 13% 0,87 7,52"),null);
  assert.equal(one("1 22 ΚΡΙΤΣΙΝΙ 8 τμχ 0,95 0,00 6,65 13% 0,86 7,51"),null);
  assert.equal(one("2 22 ΚΡΙΤΣΙΝΙ 7 τμχ 0,95 0,00 6,65 13% 0,86 7,51"),null);
  assert.equal(one("1 22 ΚΡΙΤΣΙΝΙ 7 λίτρα 0,95 0,00 6,65 13% 0,86 7,51"),null);
  assert.equal(one("1 22 ΚΡΙΤΣΙΝΙ 7,5 τμχ 0,95 0,13 6,65 13% 0,86 7,51"),null);
  assert.equal(parseAadeTimologioLines(doc(["1 22 ΚΡΙΤΣΙΝΙ 7 τμχ 0,95 0,00 6,65 13% 0,86 7,51"],"0,00 6,65 0,86 7,51 0,00"),1,{...totals,netAmount:6.66}),null);
  assert.equal(parseAadeTimologioLines(doc(["1 22 ΚΡΙΤΣΙΝΙ 7 τμχ 0,95 0,00 6,65 13% 0,86 7,51"],"0,00 6,65 0,86 7,51 0,00"),2,totals),null);
});

// 30/12/2026 (ΚΟΣΣΙΕΡΗ 0 3601 in production): the AADE XML has one line per printed row,
// with quantity but no description, so several lines share a VAT rate.
import {aadeTimologioGroups,aadeRowsMatch} from "../src/mydata-original.js";
test("AADE per-row XML: groups per rate, and printed rows must equal the XML rows one by one",()=>{
  const xmlLines=[{lineNumber:1,quantity:10,netValue:69,vatAmount:8.97,vatCategory:2},{lineNumber:2,quantity:10,netValue:76,vatAmount:9.88,vatCategory:2},
    {lineNumber:3,quantity:1,netValue:6.05,vatAmount:1.45,vatCategory:1}];
  const row={totalNet:151.05,totalVat:20.30};
  assert.deepEqual(aadeTimologioGroups(xmlLines,row)?.map(g=>[g.rate,g.net,g.vat]),[[13,145,18.85],[24,6.05,1.45]]);
  assert.equal(aadeTimologioGroups(xmlLines,{...row,totalNet:151.06}),null);
  assert.equal(aadeTimologioGroups([{...xmlLines[0],description:"X"},...xmlLines.slice(1)],row),null);
  assert.equal(aadeTimologioGroups([xmlLines[1],xmlLines[0],xmlLines[2]],row),null);
  const printed=[{quantity:10,netAmount:69,vatAmount:8.97,vatRate:13},{quantity:10,netAmount:76,vatAmount:9.88,vatRate:13},{quantity:1,netAmount:6.05,vatAmount:1.45,vatRate:24}];
  assert.equal(aadeRowsMatch(printed,xmlLines),true);
  assert.equal(aadeRowsMatch([printed[1],printed[0],printed[2]],xmlLines),false);
  assert.equal(aadeRowsMatch([{...printed[0],quantity:9},...printed.slice(1)],xmlLines),false);
  assert.equal(aadeRowsMatch(printed.slice(0,2),xmlLines),false);
  // One bare line per rate (no quantity) still matches by amounts.
  assert.equal(aadeRowsMatch([printed[2]],[{lineNumber:1,netValue:6.05,vatAmount:1.45,vatCategory:1}]),true);
});

// 31/12/2026: multi-page AADE timologio PDF (ΠΑΠΑΔΟΠΟΥΛΟΣ Α 277, 3 pages, 20 rows). Each page repeats
// issuer block and header; «Σελίδα k από N» closes a page; «Σύνολα» comes after the last header.
test("reads AADE timologio rows across pages and fails closed on a broken page sequence",()=>{
  const head="ΔΟΚΙΜΗ Α.Φ.Μ. 046128664 Τιμολόγιο Πώλησης Σειρά Α.Α. "+HEADER;
  const tail=k=>`Σελίδα ${k} από 3 Η ευθύνη για το περιεχόμενο του παραστατικού ανήκει αποκλειστικά στον εκδότη αυτού Εκδόθηκε από την εφαρμογή:`;
  const pages=(p1,p2,k1=1,k2=2)=>`${head} ${p1} ${tail(k1)} ${head} ${p2} ${tail(k2)} ${head} Σύνολα 0,00 21,90 5,26 27,16 0,00 Συνολ. Αξία ${tail(3)}`;
  const r1="1 CF001 ΦΙΛΤΡΑΚΙΑ ΔΟΚΙΜΗΣ ΚΙΤΡΙΝΑ 10 τμχ 0,50 0,00 5,00 24% 1,20 6,20";
  const r2="2 CF002 ΦΙΛΤΡΑΚΙΑ ΔΟΚΙΜΗΣ ΚΟΚΚΙΝΑ 20 τμχ 0,49 0,00 9,80 24% 2,35 12,15";
  const r3="3 PRS001 ΧΑΡΤΑΚΙΑ ΔΟΚΙΜΗΣ 50 τμχ 0,142 0,00 7,10 24% 1,71 8,81";
  const totals={netAmount:21.90,vatAmount:5.26,grossAmount:27.16};
  assert.deepEqual(parseAadeTimologioLines(pages(`${r1} ${r2}`,r3),3,totals)?.lines.map(l=>[l.itemCode,l.quantity,l.netAmount]),
    [["CF001",10,5],["CF002",20,9.8],["PRS001",50,7.1]]);
  assert.equal(parseAadeTimologioLines(pages(`${r1} ${r2}`,r3),2,totals),null);
  assert.equal(parseAadeTimologioLines(pages(`${r1} ${r2}`,r3,2,1),3,totals),null);
  assert.equal(parseAadeTimologioLines(pages(r1,r3),3,totals),null);
  assert.equal(parseAadeTimologioLines(pages(`${r1} ${r2}`,r3),3,{...totals,netAmount:21.91}),null);
});
