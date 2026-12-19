import {z} from "zod";
import {cashRuleFields,readCashControlRule,sameCashRule} from "./cash-control-rules.js";
import {completedReportPeriod,dailyCashReportReadiness} from "./automatic-report-policy.js";
import {readAutomaticCashPreviewInTransaction} from "./automatic-report-source.js";
import {assertLifecycleMutation} from "./store-lifecycle-generation.js";
import {lifecycleContext} from "./store-lifecycle-context.js";

const fail=(status,message,code)=>{throw Object.assign(new Error(message),{status,code})};
const cashRuleSchema=z.object({mode:z.enum(["FULL","DIFFERENCE_ONLY","POS_EFTPOS_ONLY"]),deliveryTerminalPattern:z.string().min(1).max(120),carryOverEnabled:z.boolean(),posEftposEnabled:z.boolean()}).strict();
const sendTimeSchema=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const deliveryScheduleSchema=z.object({enabled:z.boolean(),sendTime:sendTimeSchema.optional()}).strict();
export const automaticReportConfigurationSchema=z.object({
  dayStartHour:z.number().int().min(5).max(12),secondShiftStartHour:z.number().int().min(6).max(22),thirdShiftStartHour:z.number().int().min(7).max(23).nullable(),
  terminals:z.array(z.object({
    terminalPos:z.string().trim().min(1).max(120),
    requiredSlots:z.array(z.union([z.literal(1),z.literal(2),z.literal(3)])).min(1).max(3),
    sundayFirstShiftOnly:z.boolean().optional()
  }).strict()).max(100),
  cashRule:cashRuleSchema,
  reviewedReconciliation:z.boolean().optional(),
  automaticPaperReading:z.boolean().optional(),
  dailySendTime:sendTimeSchema.optional(),
  deliverySchedules:z.object({
    cashDaily:deliveryScheduleSchema.optional(),
    priceCheckerDaily:z.object({enabled:z.boolean()}).strict().optional(),
    cashWeekly:deliveryScheduleSchema.optional(),
    cashMonthly:deliveryScheduleSchema.extend({includeTurnover:z.boolean().optional()}).optional(),
    supplierMonthly:deliveryScheduleSchema.optional(),
    promotionResult:deliveryScheduleSchema.optional(),
    inventoryResult:deliveryScheduleSchema.optional(),
    monthlyInventorySummary:deliveryScheduleSchema.optional(),
    invoiceStockExclusion:deliveryScheduleSchema.optional()
  }).strict().optional()
}).strict().superRefine((config,ctx)=>{
  if(!config.terminals.length&&!config.dailySendTime&&!Object.keys(config.deliverySchedules??{}).length)ctx.addIssue({code:"custom",path:["terminals"],message:"Δήλωσε ταμεία ή αποθήκευσε πρόγραμμα αποστολών."});
  if(config.automaticPaperReading===true&&config.reviewedReconciliation!==true)ctx.addIssue({code:"custom",path:["automaticPaperReading"],message:"Η αυτόματη ανάγνωση απαιτεί ελεγμένη αναφορά."});
  try{dailyCashReportReadiness([],{...config,companyId:"validation",storeId:"validation",day:"2026-01-01"},new Date("2026-01-02T12:00:00Z"))}catch(error){ctx.addIssue({code:"custom",message:error.message})}
});
export const automaticReportSettingsUpdateSchema=z.object({expectedVersion:z.number().int().min(0).max(2147483646),configuration:automaticReportConfigurationSchema}).strict();

export async function ensureAutomaticReportSettingsSchema(db){
  await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "AutomaticReportSettings" ("storeId" TEXT PRIMARY KEY,"companyId" TEXT NOT NULL,"configurationJson" JSONB NOT NULL,"version" INTEGER NOT NULL DEFAULT 1,"updatedBy" TEXT NOT NULL,"updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
}

export async function automaticReportScope(db,{actorId,companyId,storeId}){
  if(![actorId,companyId,storeId].every(v=>typeof v==="string"&&v.trim()))fail(400,"Απαιτείται συγκεκριμένος χρήστης, εταιρεία και κατάστημα.");
  const actor=await db.user.findUnique({where:{id:actorId},select:{id:true,role:true}});
  if(actor?.role!=="SUPER_ADMIN")fail(403,"Απαιτείται Super Admin.");
  const store=await db.store.findFirst({where:{id:storeId,companyId,active:true},select:{id:true,companyId:true,name:true}});
  if(!store)fail(404,"Δεν βρέθηκε ενεργό κατάστημα στην επιλεγμένη εταιρεία.");
  return store;
}
async function savedSettings(db,companyId,storeId){
  const rows=await db.$queryRaw`SELECT "configurationJson","version","updatedAt" FROM "AutomaticReportSettings" WHERE "companyId"=${companyId} AND "storeId"=${storeId} LIMIT 1`;
  const row=rows[0];return row?{configuration:automaticReportConfigurationSchema.parse(row.configurationJson),version:row.version,updatedAt:row.updatedAt}:null;
}
export function monthlyTurnoverDefault(storeId,env=process.env){
  return typeof storeId==="string"&&storeId.length>0&&(storeId===env.MONTHLY_TURNOVER_REPORT_STORE_ID||storeId===env.MONTHLY_TURNOVER_SCHEDULED_LAB_STORE_ID);
}
export async function getAutomaticReportSettings(db,scope){
  return db.$transaction(async tx=>{
    const store=await automaticReportScope(tx,scope),rule=await readCashControlRule(tx,store),settings=await savedSettings(tx,scope.companyId,store.id);
    const terminals=await tx.$queryRaw`SELECT DISTINCT "terminalPos" FROM "CashShiftSession" WHERE "companyId"=${scope.companyId} AND "storeId"=${store.id} ORDER BY "terminalPos" LIMIT 101`;
    return {store,settings,monthlyTurnoverDefault:monthlyTurnoverDefault(store.id),cashRule:cashRuleFields(rule),ruleSource:rule.source,observedTerminals:terminals.slice(0,100).map(t=>t.terminalPos),suggestedDay:completedReportPeriod(new Date(),"DAILY",settings?.configuration).toDay,dispatchEnabled:false};
  },{isolationLevel:"RepeatableRead"});
}
export async function saveAutomaticReportSettings(db,scope,input){
  const body=automaticReportSettingsUpdateSchema.parse(input);
  // Keep the originating request epoch; never upgrade an old Save to a fresh one.
  const generation=lifecycleContext()[scope.storeId];
  return db.$transaction(async tx=>{
    await automaticReportScope(tx,scope);
    await assertLifecycleMutation(tx,scope,generation,{lock:true});
    // Fence even the first settings INSERT. NO KEY UPDATE remains compatible
    // with unrelated FK KEY SHARE traffic, while conflicting with reader SHARE.
    let store;
    try{
      [store]=await tx.$queryRaw`SELECT "id","companyId","name" FROM "Store"
        WHERE "id"=${scope.storeId} AND "companyId"=${scope.companyId} AND "active"=true FOR NO KEY UPDATE NOWAIT`;
    }catch(error){
      if(error?.code==="55P03"||error?.meta?.code==="55P03")fail(409,"Οι ρυθμίσεις χρησιμοποιούνται από άλλη εργασία. Δοκίμασε ξανά αφού ολοκληρωθεί.","REPORT_SETTINGS_BUSY");
      throw error;
    }
    if(!store)fail(404,"Δεν βρέθηκε ενεργό κατάστημα στην επιλεγμένη εταιρεία.");
    const rule=await readCashControlRule(tx,store);
    if(!sameCashRule(body.configuration.cashRule,rule))fail(409,"Ο κανόνας ελέγχου ταμείου άλλαξε. Ανανέωσε τις ρυθμίσεις πριν αποθηκεύσεις.","CASH_RULE_CHANGED");
    const json=JSON.stringify(body.configuration);
    const changed=body.expectedVersion===0?await tx.$queryRaw`
      INSERT INTO "AutomaticReportSettings" ("companyId","storeId","configurationJson","updatedBy")
      VALUES (${scope.companyId},${store.id},${json}::jsonb,${scope.actorId}) ON CONFLICT ("storeId") DO NOTHING RETURNING "version"`
      :await tx.$queryRaw`UPDATE "AutomaticReportSettings" SET "configurationJson"=${json}::jsonb,"version"="version"+1,"updatedBy"=${scope.actorId},"updatedAt"=NOW()
        WHERE "companyId"=${scope.companyId} AND "storeId"=${store.id} AND "version"=${body.expectedVersion} RETURNING "version"`;
    if(!changed.length)fail(409,"Οι ρυθμίσεις άλλαξαν σε άλλο παράθυρο. Πάτησε Ανανέωση και έλεγξέ τες ξανά.","REPORT_SETTINGS_CHANGED");
    return {store,settings:await savedSettings(tx,scope.companyId,store.id),dispatchEnabled:false};
  });
}
export async function previewSavedAutomaticCashReport(db,scope,{day,expectedVersion,frequency="DAILY"},now=new Date()){
  return db.$transaction(async tx=>{
    // Scope, saved settings, rule and shifts must share one snapshot. Do not
    // bootstrap/repair schemas or take delivery authorization from this preview.
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await automaticReportScope(tx,scope);
    const settings=await savedSettings(tx,scope.companyId,scope.storeId);
    if(!settings)fail(409,"Αποθήκευσε πρώτα τις βάρδιες και τα ταμεία του καταστήματος.","REPORT_SETTINGS_REQUIRED");
    if(settings.version!==expectedVersion)fail(409,"Οι ρυθμίσεις άλλαξαν. Πάτησε Ανανέωση πριν την προεπισκόπηση.","REPORT_SETTINGS_CHANGED");
    return readAutomaticCashPreviewInTransaction(tx,{...scope,day,frequency,configuration:settings.configuration,settingsVersion:settings.version,now});
  },{isolationLevel:"RepeatableRead",maxWait:5000,timeout:15000});
}

// BackOffice final cash result: the same read-only snapshot and calculation as
// the daily owner email, admitted by the store-scoped cash authorization.
// Never calls the AI reader, never writes, never changes reviews or amounts.
export async function readOwnerFinalCashResult(db,user,storeId,day,{authorize,now=new Date()}={}){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(day||'')))fail(400,"Επίλεξε έγκυρη ημέρα.","CASH_FINAL_RESULT_INVALID_DATE");
  const admission=authorize||(await import('../routes/cash-papers.js')).authorizeCashPaper;
  const {scope}=await admission(db,user,storeId);
  const {ownerFinalResult}=await import('./cash-owner-brief.js');
  return db.$transaction(async tx=>{
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    const settings=await savedSettings(tx,scope.companyId,scope.storeId);
    if(!settings)return {day,status:'NOT_CONFIGURED',lines:[]};
    let preview;
    try{
      preview=await readAutomaticCashPreviewInTransaction(tx,{actorId:user.id,companyId:scope.companyId,storeId:scope.storeId,day,frequency:'DAILY',
        configuration:settings.configuration,settingsVersion:settings.version,now,scheduled:true,cashOwnerAuthorized:true});
    }catch(error){
      if(error instanceof TypeError&&/completed cash paper period/.test(error.message))return {day,status:'DAY_NOT_COMPLETE',lines:[]};
      throw error;
    }
    const cash=preview.reviewedCash;
    if(!cash)return {day,status:'NOT_ENABLED',lines:[]};
    if(!cash.report)return {day,status:'UNAVAILABLE',reason:cash.reason||null,holds:(preview.holds||[]).map(h=>h.code),lines:[]};
    const evidence=cash.dailyEvidence;
    if(!evidence?.shifts?.length||!evidence.shifts.every(s=>s.figures))return {day,status:'UNAVAILABLE',reason:'DAILY_EVIDENCE_UNAVAILABLE',lines:[]};
    const {verdict,lines}=ownerFinalResult(cash.report,evidence);
    return {day,status:verdict.status,provisional:cash.status!=='READY',dayCents:verdict.dayCents,checkCount:verdict.checkCount,lines};
  },{isolationLevel:"RepeatableRead",maxWait:5000,timeout:15000});
}
