import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {parseCents,parseDay,parseBankStatement,isCardCredit,cardDaysFromShifts,reconcileCardsWithBank,cardDayRange} from "../src/lib/card-bank-reconciliation.js";

test("amounts and dates in Greek bank formats",()=>{
  assert.equal(parseCents("1.234,56"),123456);assert.equal(parseCents("1,234.56"),123456);
  assert.equal(parseCents("-12,30"),-1230);assert.equal(parseCents("12,30-"),-1230);assert.equal(parseCents("€ 7,05"),705);
  assert.equal(parseCents("abc"),null);assert.equal(parseCents(""),null);assert.equal(parseCents(431.02),43102);
  assert.equal(parseDay("15/12/2026"),"2026-12-15");assert.equal(parseDay("15-12-26"),"2026-12-15");assert.equal(parseDay("2026-12-15"),"2026-12-15");
  assert.equal(parseDay("31/02/2026"),null);
  assert.equal(parseDay(new Date(2026,11,15,0,0,0)),"2026-12-15");
});

test("statement parsing: credit/debit columns and signed amount column",()=>{
  const twoCols=parseBankStatement([["ΚΙΝΗΣΕΙΣ ΛΟΓΑΡΙΑΣΜΟΥ"],["Ημερομηνία","Αιτιολογία","Χρέωση","Πίστωση"],["15/12/2026","ΠΙΣΤΩΣΗ ΚΑΡΤΩΝ WORLDLINE","","431,02"],["15/12/2026","ΠΛΗΡΩΜΗ ΔΕΗ","120,00",""],["","","",""]]);
  assert.equal(twoCols.headerRow,2);assert.equal(twoCols.credits.length,1);assert.equal(twoCols.credits[0].cents,43102);assert.equal(twoCols.debits,1);
  const signed=parseBankStatement([["Date","Description","Amount"],["2026-12-16","NEXI PAYMENTS SETTLEMENT","497,10"],["2026-12-16","Rent","-800,00"]]);
  assert.equal(signed.credits.length,1);assert.equal(signed.credits[0].day,"2026-12-16");
  assert.throws(()=>parseBankStatement([["α","β"],["1","2"]]),/στήλες ημερομηνίας/);
});

test("card credit recognition avoids false words like deposit",()=>{
  assert.ok(isCardCredit("ΠΙΣΤΩΣΗ ΚΑΡΤΩΝ"));assert.ok(isCardCredit("Viva Wallet payout"));assert.ok(isCardCredit("ΕΚΚΑΘΑΡΙΣΗ POS 1234"));
  assert.equal(isCardCredit("CASH DEPOSIT"),false);assert.equal(isCardCredit("ΚΑΤΑΘΕΣΗ ΜΕΤΡΗΤΩΝ"),false);
});

const shifts=[
  {id:"a",day:"2026-12-14",status:"CLOSED",cardSales:200,eftposTotal:200},
  {id:"b",day:"2026-12-14",status:"CLOSED",cardSales:240,eftposTotal:235.7},
  {id:"c",day:"2026-12-15",status:"CLOSED",cardSales:502,eftposTotal:null},
  {id:"d",day:"2026-12-16",status:"CLOSED",cardSales:610.9,eftposTotal:610.9},
  {id:"e",day:"2026-12-19",status:"CLOSED",cardSales:300,eftposTotal:300},
  {id:"f",day:"2026-12-20",status:"CLOSED",cardSales:100,eftposTotal:100},
  {id:"g",day:"2026-12-21",status:"CLOSED",cardSales:50,eftposTotal:50},
  {id:"h",day:"2026-12-23",status:"CLOSED",cardSales:400,eftposTotal:400},
  {id:"i",day:"2026-12-23",status:"OPEN",cardSales:0,eftposTotal:0}
];

test("EFTPOS total per day prefers the declared EFTPOS slip, falls back to POS",()=>{
  const days=cardDaysFromShifts(shifts);
  assert.equal(days[0].cents,43570);assert.equal(days[0].posCents,44000);
  assert.equal(days[1].cents,50200);assert.equal(days[1].shifts[0].eftposFromPos,true);
  assert.equal(days.at(-1).openShifts,1);assert.equal(days.at(-1).cents,40000);
});

test("matching: single day, weekend group, split credits, missing and file edges",()=>{
  const credits=[
    {id:"r1",row:1,day:"2026-12-15",cents:43180,description:"WORLDLINE"}, // 14/12 με ~0,9% προμήθεια
    {id:"r2",row:2,day:"2026-12-22",cents:44580,description:"WORLDLINE"}, // 19+20+21/12 μαζί
    {id:"r3",row:3,day:"2026-12-17",cents:30000,description:"VISA"},      // 16/12 μοιρασμένο
    {id:"r4",row:4,day:"2026-12-17",cents:30500,description:"MASTERCARD"},
    {id:"r5",row:5,day:"2026-12-18",cents:9999,description:"ΑΓΝΩΣΤΗ"}
  ];
  const range=cardDayRange(credits);
  assert.deepEqual([range.statementFrom,range.statementTo,range.from],["2026-12-15","2026-12-22","2026-12-10"]);
  const r=reconcileCardsWithBank({cardDays:cardDaysFromShifts(shifts),credits,statementFrom:range.statementFrom,statementTo:range.statementTo});
  const byKind=Object.fromEntries(r.matches.map(m=>[m.days.join(","),m]));
  assert.equal(byKind["2026-12-14"].kind,"DAY");assert.equal(byKind["2026-12-14"].feeCents,390);assert.equal(byKind["2026-12-14"].feePct,0.9);
  assert.equal(byKind["2026-12-19,2026-12-20,2026-12-21"].kind,"MULTI_DAY");
  assert.equal(byKind["2026-12-16"].kind,"SPLIT");
  const missing=r.unmatchedDays.find(d=>d.day==="2026-12-15");assert.equal(missing.reason,"MISSING");
  assert.equal(r.unmatchedDays.find(d=>d.day==="2026-12-23").reason,"AFTER_FILE");
  assert.deepEqual(r.unmatchedCredits.map(c=>c.id),["r5"]);
  assert.equal(r.totals.missingCents,50200);
  // Πίστωση μεγαλύτερη από το EFTPOS ή με προμήθεια πάνω από το όριο δεν ταιριάζει.
  const none=reconcileCardsWithBank({cardDays:[{day:"2026-12-14",cents:10000,shifts:[]}],credits:[{id:"x",row:1,day:"2026-12-15",cents:10100},{id:"y",row:2,day:"2026-12-15",cents:9600}]});
  assert.equal(none.matches.length,0);
});

test("route wiring: store module, owner-only, tenant scope, preview only, BackOffice tab",()=>{
  const route=fs.readFileSync(new URL("../src/routes/card-bank-reconciliation.js",import.meta.url),"utf8");
  assert.match(route,/requireStoreModule\(CARD_BANK_MODULE\)/);
  assert.match(route,/CARD_BANK_MODULE="CASH_CONTROL"/);
  // Staff stay out unless auth admitted this exact owner tool for the selected store.
  assert.match(route,/\(req\.user\?\.staffAccess===true&&req\.staffOwnerAction!=="payments\.card-bank"\)\|\|req\.user\?\.tokenType==="STORE_OPERATOR"/);
  assert.match(route,/s\."storeId"=\$\{storeId\} AND s\."companyId"=\$\{companyId\}/);
  assert.doesNotMatch(route,/\$executeRaw|INSERT|UPDATE|DELETE/);
  const index=fs.readFileSync(new URL("../src/index.js",import.meta.url),"utf8");
  assert.match(index,/app\.use\("\/api\/commerce",auth,commerceTenantGuard,cardBankReconciliationRoutes\)/);
  const hub=fs.readFileSync(new URL("../../client/src/components/commerce/CommerceHub.jsx",import.meta.url),"utf8");
  assert.match(hub,/<CardBankReconciliationPanel key=\{storeId\} api=\{api\} storeId=\{storeId\}\/>/);
});

test("Greek bank CSV: semicolon, quotes, Windows-1253",async()=>{
  const {parseCsvText,decodeBankCsv}=await import("../src/lib/card-bank-reconciliation.js");
  const text="Ημερομηνία;Αιτιολογία;Χρέωση;Πίστωση\r\n15/12/2026;\"NEXI; εκκαθάριση\";;\"1.204,50\"\r\n";
  const m=parseCsvText(text);
  assert.deepEqual(m[1],["15/12/2026","NEXI; εκκαθάριση","","1.204,50"]);
  assert.equal(parseBankStatement(m).credits[0].cents,120450);
  const greek=Buffer.from([0xc7,0xec,0xe5,0xf1,0xef,0xec,0xe7,0xed,0xdf,0xe1]); // «Ημερομηνία» σε Windows-1253
  assert.equal(decodeBankCsv(greek),"Ημερομηνία");
  assert.equal(decodeBankCsv(Buffer.from("\uFEFFΠίστωση")),"Πίστωση");
});
