import {automationRecipients} from "./automation-recipients.js";

// Email when the automatic myDATA receiving of a store has had no success for hours, and once when it works again.
// Reads the health kept with the connection; it never calls AADE and never changes documents or credentials.
const HOUR=3600000;
export const MYDATA_ALERT_HOURS=Object.freeze({store:6,general:12});
const athens=(at,options)=>new Intl.DateTimeFormat("el-GR",{timeZone:"Europe/Athens",...options}).format(new Date(at));
const when=at=>athens(at,{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const clean=value=>String(value||"").replace(/[\u0000-\u001f\u007f]+/g," ").trim();

export function interruptedEmail({storeName,lastSyncAt,lastError,watchingSince}){
  return {subject:`myDATA: η λήψη τιμολογίων έχει διακοπεί · ${clean(storeName)}`.slice(0,250),text:[
    `Κατάστημα: ${clean(storeName)}`,
    lastSyncAt?`Τελευταία επιτυχής λήψη: ${when(lastSyncAt)}`:`Καμία επιτυχής λήψη από ${when(watchingSince)}`,
    `Αιτία: ${clean(lastError)||"Δεν ολοκληρώθηκε κανένας έλεγχος."}`,"",
    "Όσο κρατά η διακοπή, τα νέα τιμολόγια δεν μπαίνουν στη Θυρίδα Τιμολογίων. Δεν χάνονται: θα κατέβουν μόλις αποκατασταθεί η σύνδεση.","",
    "Τι να ελέγξετε:","1. BackOffice → Θυρίδα Τιμολογίων → «Λήψη από myDATA».","2. Αν βγάλει σφάλμα κωδικών, το κλειδί myDATA στο site της ΑΑΔΕ μπορεί να έχει αλλάξει ή διαγραφεί.","",
    "Το σύστημα συνεχίζει να δοκιμάζει κάθε 15 λεπτά. Θα σταλεί νέο μήνυμα όταν αποκατασταθεί."].join("\n")};
}
export function restoredEmail({storeName,lastSyncAt}){
  return {subject:`myDATA: η λήψη τιμολογίων αποκαταστάθηκε · ${clean(storeName)}`.slice(0,250),
    text:[`Κατάστημα: ${clean(storeName)}`,`Επιτυχής λήψη: ${when(lastSyncAt)}`,"","Τα τιμολόγια που είχαν καθυστερήσει κατεβαίνουν κανονικά στη Θυρίδα Τιμολογίων."].join("\n")};
}

export function createMyDataSyncAlertScheduler({db,work,send,licensed,intervalMs=30*60_000,now=()=>new Date()}){
  let timer=null,inflight=false;
  work.onStop(()=>clearInterval(timer));
  async function mail(store,message){
    for(const to of await automationRecipients(db,store)){
      if(work.stopping)return;
      try{await send({companyId:store.companyId,storeId:store.storeId,to,...message})}catch{console.error("MYDATA_ALERT_EMAIL_FAILED",store.storeId)}
    }
  }
  async function sweep(){
    const at=now(),hour=Number(athens(at,{hour:"2-digit",hourCycle:"h23"}));
    if(inflight||work.stopping||hour<8||hour>=22)return;
    inflight=true;
    try{
      const rows=await db.$queryRaw`SELECT c."companyId",c."storeId",s."name" AS "storeName",c."metadataJson"->'myDataSyncHealth' AS "health",c."metadataJson"->'myDataSyncAlert' AS "alert"
        FROM "StoreIntegrationCredential" c JOIN "Store" s ON s."id"=c."storeId" AND s."companyId"=c."companyId" AND s."active" JOIN "Company" o ON o."id"=c."companyId" AND o."active"
        WHERE c."kind"='MYDATA' AND c."enabled" AND c."environment"='PRODUCTION' ORDER BY c."storeId"`;
      const stores=[];
      for(const row of rows){
        if(!await licensed(row))continue;
        const alert=row.alert||{};
        // The first look only starts the clock, so a new connection or this release never alerts at once.
        if(!row.health?.lastSyncAt&&!alert.watchingSince){
          await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"=COALESCE("metadataJson",'{}'::jsonb)||jsonb_build_object('myDataSyncAlert',jsonb_build_object('watchingSince',${at.toISOString()}::text)) WHERE "companyId"=${row.companyId} AND "storeId"=${row.storeId} AND "kind"='MYDATA'`;
          continue;
        }
        stores.push({...row,alert,silentMs:at-Date.parse(row.health?.lastSyncAt||alert.watchingSince)});
      }
      const silent=stores.filter(store=>store.silentMs>=MYDATA_ALERT_HOURS.store*HOUR);
      // Most stores silent together is usually an AADE outage, not something an owner can fix: wait longer.
      const limit=(silent.length>=3&&silent.length*2>stores.length?MYDATA_ALERT_HOURS.general:MYDATA_ALERT_HOURS.store)*HOUR;
      for(const store of stores){
        if(work.stopping)break;
        if(store.silentMs>=limit&&!store.alert.sentAt){
          // Claimed before sending: a restart or a second server never repeats the email.
          const claimed=await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"="metadataJson"||jsonb_build_object('myDataSyncAlert',COALESCE("metadataJson"->'myDataSyncAlert','{}'::jsonb)||jsonb_build_object('sentAt',${at.toISOString()}::text))
            WHERE "companyId"=${store.companyId} AND "storeId"=${store.storeId} AND "kind"='MYDATA' AND "metadataJson"->'myDataSyncAlert'->>'sentAt' IS NULL`;
          if(claimed)await mail(store,interruptedEmail({storeName:store.storeName,lastSyncAt:store.health?.lastSyncAt,lastError:store.health?.lastError,watchingSince:store.alert.watchingSince}));
        }else if(store.alert.sentAt&&store.health?.lastSyncAt&&Date.parse(store.health.lastSyncAt)>Date.parse(store.alert.sentAt)){
          const claimed=await db.$executeRaw`UPDATE "StoreIntegrationCredential" SET "metadataJson"="metadataJson"-'myDataSyncAlert' WHERE "companyId"=${store.companyId} AND "storeId"=${store.storeId} AND "kind"='MYDATA' AND "metadataJson"->'myDataSyncAlert'->>'sentAt'=${store.alert.sentAt}`;
          if(claimed)await mail(store,restoredEmail({storeName:store.storeName,lastSyncAt:store.health.lastSyncAt}));
        }
      }
    }finally{inflight=false}
  }
  return {sweep,start(){
    if(timer||work.stopping)return;
    timer=setInterval(()=>{if(!work.stopping&&!inflight)work.track(sweep()).catch(()=>console.error("MYDATA_ALERT_SWEEP_FAILED"))},intervalMs);
    timer.unref?.();
  }};
}
