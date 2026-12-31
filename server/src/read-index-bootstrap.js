// 28/12/2026 — Ευρετήρια ανάγνωσης για τον υπολογισμό κόστους αγοράς (είδη κάτω του κόστους, λίστα ειδών).
// Χωρίς αυτά διαβάζεται όλο το ιστορικό ενεργειών και όλες οι κινήσεις των ειδών για λίγες ή καμία διόρθωση.
//
// CONCURRENTLY: δεν σταματά εγγραφές, άρα ούτε πωλήσεις, όσο χτίζεται. Γι' αυτό τρέχει έξω από συναλλαγή και
// αφού έχει ξεκινήσει ο server. Αποτυχία δεν επηρεάζει τίποτα: τα ερωτήματα δουλεύουν όπως πριν και
// ξαναδοκιμάζει στην επόμενη εκκίνηση. Ένα μισό (invalid) ευρετήριο αφαιρείται πριν ξαναχτιστεί.
export const READ_INDEXES=Object.freeze([
  {name:'StoreOperatorAudit_cost_correction_idx',table:'StoreOperatorAudit',
    on:`("storeId") WHERE "eventType"='PURCHASE_HISTORICAL_COST_CORRECTED'`},
  {name:'StockMovement_pack_correction_idx',table:'StockMovement',
    on:`("storeId","productId") WHERE "movementType"='PURCHASE_PACK_CORRECTION'`},
  // 30/12/2026: κάθε έλεγχος προχείρου ψάχνει το myDATA του· χωρίς ευρετήριο ξεδιπλώνεται όλο το XML του καταστήματος (~1 δευτ. ανά πρόχειρο).
  {name:'MyDataInboundDocument_draft_order_idx',table:'MyDataInboundDocument',
    on:`(("rawPayload"->>'mydataDraftOrderId')) WHERE "rawPayload"->>'mydataDraftOrderId' IS NOT NULL`},
  // 30/12/2026: ερωτήματα που διάβαζαν ολόκληρο πίνακα κάθε φορά. Μόνο ευρετήρια· κανένα ερώτημα ή αποτέλεσμα δεν αλλάζει.
  // Ταμειακή: ερώτηση για ανοιχτή εντολή κάθε λίγα δευτερόλεπτα, ενώ σχεδόν όλες οι γραμμές είναι κλειστές.
  {name:'FtextCashRequest_open_terminal_idx',table:'FtextCashRequest',
    on:`("companyId","storeId","terminalPos") WHERE "status"<>'SALE_COMMITTED'`},
  {name:'FtextCashRequest_effective_receipt_idx',table:'FtextCashRequest',
    on:`("storeId","serialNumber",(COALESCE("checkoutJson"->'ftextLateCashReceipt'->'result'->>'dayId',"result"->>'dayId')),(COALESCE("checkoutJson"->'ftextLateCashReceipt'->'result'->>'dayCounter',"result"->>'dayCounter'))) WHERE "status" IN ('CONFIRMED','SALE_COMMITTED')`},
  {name:'FtextCashRequest_sale_idx',table:'FtextCashRequest',
    on:`("saleId") WHERE "saleId" IS NOT NULL`},
  {name:'CloudAudit_ftext_status_request_idx',table:'CloudAudit',
    on:`(("details"->>'requestId')) WHERE "eventType"='FTEXT_STATUS_REPORTED'`},
  // Επιστροφές ταμείου: ο λόγος και ο χειριστής κάθε πώλησης.
  {name:'PosSaleActionAudit_sale_idx',table:'PosSaleActionAudit',
    on:`("saleId") WHERE "saleId" IS NOT NULL`},
  // Λίστα τιμολογίων αγορών και InvoicePass: το παραστατικό, η ανάγνωση και το myDATA κάθε τιμολογίου.
  {name:'PurchaseDocument_purchase_order_idx',table:'PurchaseDocument',
    on:`("purchaseOrderId") WHERE "purchaseOrderId" IS NOT NULL`},
  {name:'AiReaderJob_purchase_document_idx',table:'AiReaderJob',
    on:`("purchaseDocumentId") WHERE "purchaseDocumentId" IS NOT NULL`},
  {name:'MyDataInboundDocument_draft_document_idx',table:'MyDataInboundDocument',
    on:`(("rawPayload"->>'mydataDraftDocumentId')) WHERE "rawPayload"->>'mydataDraftDocumentId' IS NOT NULL`}
]);

export async function ensureReadIndexes(db,{indexes=READ_INDEXES,log=console}={}){
  const results=[];
  for(const {name,table,on} of indexes){
    try{
      const [state]=await db.$queryRaw`
        SELECT pg_catalog.to_regclass(${`"${table}"`}) IS NOT NULL AS "tableExists",
          (SELECT i."indisvalid" FROM pg_catalog.pg_index i WHERE i."indexrelid"=pg_catalog.to_regclass(${`"${name}"`})) AS "valid",
          EXISTS(SELECT 1 FROM pg_catalog.pg_stat_progress_create_index p WHERE p."relid"=pg_catalog.to_regclass(${`"${table}"`})) AS "building"`;
      if(!state?.tableExists||state.valid===true||state.building){results.push({name,status:!state?.tableExists?'no-table':state.valid===true?'ready':'building'});continue}
      if(state.valid===false)await db.$executeRawUnsafe(`DROP INDEX CONCURRENTLY IF EXISTS "${name}"`);
      const started=Date.now();
      await db.$executeRawUnsafe(`CREATE INDEX CONCURRENTLY IF NOT EXISTS "${name}" ON "${table}" ${on}`);
      log.log('READ_INDEX_READY',name,`${Date.now()-started}ms`);results.push({name,status:'created'});
    }catch(error){
      log.error('READ_INDEX_SKIPPED',name,error?.meta?.code||error?.code||error?.name||'error');results.push({name,status:'failed'});
    }
  }
  return results;
}

// Πέντε λεπτά μετά την εκκίνηση, όταν έχει τελειώσει η πίεση της νέας έκδοσης.
export function startReadIndexBootstrap(db,{delayMs=300000,...options}={}){
  const timer=setTimeout(()=>void ensureReadIndexes(db,options),delayMs);
  timer.unref?.();return ()=>clearTimeout(timer);
}
