import {readCashReviewedArchive} from '../services/cash-reviewed-archive.js';
import {Router} from 'express';
import {prisma} from '../prisma.js';
import {authorizeCashPaper} from './cash-papers.js';
import {requireStaffAction} from '../services/backoffice-staff-access.js';
import {readOwnerFinalCashResult} from '../services/automatic-report-settings.js';
import {createCashReconciliationRepository} from '../services/cash-reconciliation-repository.js';
import {summarizeAutomaticCashCheck} from '../services/cash-automatic-check-summary.js';
import {periodSchema,reviewRequestId,reconciliationRequest,reconcileError} from '../services/cash-reconciliation-contract.js';
import {createKioskCashImports,kioskImportRequest,kioskRevokeRequest} from '../services/cash-kiosk-imports.js';

const messages={
  CASH_HANDOFF_ISSUE_SOURCE_CHANGED:'Η παράδοση άλλαξε ή δεν ανήκει στις επιλεγμένες βάρδιες. Ανανέωσε τον έλεγχο.',
  CASH_ISSUE_SOURCE_CHANGED:'Η εκκρεμότητα άλλαξε ή δεν ανήκει στην επιλεγμένη περίοδο. Ανανέωσε τον έλεγχο πριν καταχωρίσεις απάντηση.',
  CASH_KIOSK_INVALID_FILE:'Το αρχείο δεν είναι έγκυρο XLS ή XLSX.',
  CASH_KIOSK_UNREADABLE:'Δεν επιβεβαιώθηκαν η ασφαλής ανάγνωση και η δηλωμένη περίοδος του αρχείου.',
  CASH_KIOSK_LIMIT:'Τα αρχεία υπερβαίνουν το ασφαλές όριο του ελέγχου.',
  CASH_KIOSK_BUSY:'Εκτελούνται ήδη αναγνώσεις αρχείων. Δοκίμασε αργότερα.',
  CASH_KIOSK_SOURCE_CHANGED:'Το πρωτότυπο αρχείο χρειάζεται επανέλεγχο.',
  CASH_KIOSK_REPLAY_CHANGED:'Το προηγούμενο αίτημα είχε διαφορετικά στοιχεία.',
  CASH_KIOSK_BINDING_CONFLICT:'Το ίδιο αρχείο έχει διαφορετική δηλωμένη βάρδια ή περίοδο. Έλεγξε την προηγούμενη σύνδεση.',
  CASH_KIOSK_STALE:'Άλλαξε η κατάσταση του καταστήματος. Ανανέωσε τον έλεγχο.',
  CASH_KIOSK_NOT_FOUND:'Δεν βρέθηκε ενεργό αρχείο στο επιλεγμένο κατάστημα.',
  CASH_KIOSK_INVALID_HISTORY:'Το ιστορικό αρχείων χρειάζεται επανέλεγχο.',
  CASH_ARCHIVE_INVALID_REQUEST:'Η εξαγωγή χρειάζεται την ακριβή αναφορά της επιλεγμένης περιόδου.',
  CASH_ARCHIVE_INVALID_SOURCE:'Δεν επιβεβαιώθηκαν τα στοιχεία της εξαγωγής. Ανανέωσε τον έλεγχο.',
  CASH_ARCHIVE_STALE:'Άλλαξε ο έλεγχος ή το κατάστημα. Ανανέωσε πριν δημιουργήσεις το αρχείο.',
  CASH_ARCHIVE_LIMIT:'Το αρχείο υπερβαίνει το όριο εξαγωγής.',
  CASH_RECONCILIATION_SCOPE_INVALID:'Η επιλογή ιστορικού ή καταστήματος δεν είναι έγκυρη. Ανανέωσε τα στοιχεία.',
  CASH_RECONCILIATION_NOT_FOUND:'Δεν βρέθηκε η βάρδια ή το στοιχείο στο επιλεγμένο κατάστημα.',
  CASH_RECONCILIATION_STALE_HEAD:'Υπάρχει νεότερος έλεγχος. Ανανέωσε πριν καταχωρίσεις.',
  CASH_RECONCILIATION_REPLAY_CHANGED:'Το προηγούμενο αίτημα είχε διαφορετικά στοιχεία. Ανανέωσε τον έλεγχο.',
  CASH_RECONCILIATION_SOURCE_CHANGED:'Άλλαξαν τα στοιχεία της βάρδιας. Απαιτείται επανέλεγχος.',
  CASH_RECONCILIATION_PAPER_UNAVAILABLE:'Το χαρτί δεν έχει επιβεβαιωμένη διαθέσιμη ανάγνωση.',
  CASH_RECONCILIATION_LINE_USED:'Η γραμμή του χαρτιού έχει ήδη αντιστοιχιστεί. Έλεγξε το ιστορικό.',
  CASH_RECONCILIATION_PAIR_INVALID:'Οι βάρδιες δεν αποτελούν επιλέξιμη διαδοχική παράδοση του ίδιου ταμείου.',
  CASH_RECONCILIATION_PAIR_ALREADY_REVIEWED:'Η παράδοση έχει ήδη ενεργό συμψηφισμό. Για διόρθωση, αναίρεσε πρώτα την προηγούμενη καταχώρηση.',
  CASH_RECONCILIATION_AMOUNT_INVALID:'Το ποσό δεν καλύπτεται από τα διαθέσιμα αντίθετα υπόλοιπα των δύο βαρδιών.',
  CASH_RECONCILIATION_TRANSACTION_MISMATCH:'Η επιλεγμένη κίνηση δεν συμφωνεί με το ποσό ή τη βάρδια του χαρτιού.',
  CASH_RECONCILIATION_CHECKPOINT_INVALID:'Το σημείο συνέχειας προσπερνά βάρδια που παραμένει σε εκκρεμότητα.',
  CASH_RECONCILIATION_LIMIT:'Τα στοιχεία υπερβαίνουν το ασφαλές όριο του ελέγχου. Δεν προκύπτει πλήρες αποτέλεσμα.',
  CASH_RECONCILIATION_INVALID_HISTORY:'Το ιστορικό χρειάζεται έλεγχο πριν χρησιμοποιηθεί σε αποτέλεσμα.',
  STORE_LIFECYCLE_STALE_GENERATION:'Η κατάσταση του καταστήματος άλλαξε. Ανανέωσε τον έλεγχο.',
  STORE_LIFECYCLE_MAINTENANCE:'Το κατάστημα βρίσκεται σε συντήρηση.',
  CASH_PAPER_ACCESS_DENIED:'Δεν υπάρχει πρόσβαση στον έλεγχο χειρόγραφων και βαρδιών.',
  CASH_PAPER_NOT_FOUND:'Δεν βρέθηκε το κατάστημα ή το συνημμένο.'
};
const diagnosticCodes=new Set(['P2010','P2024','P2028','57014','42P01','42703']);
const failed=(res,error,{onError,operation,elapsedMs}={})=>{
  const known=Object.hasOwn(messages,error?.code),code=known?error.code:'CASH_RECONCILIATION_UNAVAILABLE';
  const status=Number.isInteger(error?.status)&&error.status>=400&&error.status<=503?error.status:503;
  if(!known&&onError){
    // Never log the exception message, stack, meta, request or financial source.
    // Prisma/raw-query diagnostic codes are useful without exposing SQL/data.
    const causeCode=diagnosticCodes.has(error?.code)?error.code:diagnosticCodes.has(error?.meta?.code)?error.meta.code:'UNKNOWN';
    try{onError({event:'cash_reconciliation_failed',operation,code,causeCode,status,elapsedMs:Math.max(0,Math.min(3600000,Math.round(elapsedMs||0)))});}catch{}
  }
  res.status(status).json({code,error:messages[code]||'Δεν ολοκληρώθηκε ο έλεγχος. Ανανέωσε για να δεις αν καταχωρίστηκε η ενέργεια.'});
};
// Delegated BackOffice staff read the same report and record the same decisions
// through the explicit cash.review grant of the selected store. Every other
// route here stays with the owner rule.
const delegatedReview=req=>req.user?.staffAccess===true;
async function authorizeDelegatedReview(db,req){
  try{await requireStaffAction(db,req,req.params.storeId,'cash.review');}
  catch{throw reconcileError('CASH_PAPER_ACCESS_DENIED',403);}
  return {scope:{companyId:req.user.companyId,storeId:req.params.storeId},actor:{id:req.user.id,fullName:req.user.fullName,email:req.user.email}};
}
export function createCashReconciliationRouter({db=prisma,authorize=authorizeCashPaper,repository=createCashReconciliationRepository(db),imports=createKioskCashImports(db),onError=details=>console.error('[cash-reconciliation]',details)}={}){
  const router=Router(),startedAt=Symbol('cash-reconciliation-start');
  router.use((req,res,next)=>{res.locals[startedAt]=Date.now();next();});
  const fail=(res,error,operation)=>failed(res,error,{onError,operation,elapsedMs:Date.now()-res.locals[startedAt]});
  const authorizeReview=req=>delegatedReview(req)?authorizeDelegatedReview(db,req):authorize(db,req.user,req.params.storeId);
  const current=async(req,scope)=>{await authorizeReview(req);if(await repository.generation(scope)!==scope.generation)throw reconcileError('STORE_LIFECYCLE_STALE_GENERATION');};
  const freshAuthorization=(req,scope)=>async tx=>{const fresh=await authorize(tx,req.user,req.params.storeId);if(fresh.scope.companyId!==scope.companyId||fresh.scope.storeId!==scope.storeId)throw reconcileError('CASH_PAPER_NOT_FOUND',404);};
  router.get('/stores/:storeId/kiosk-sources',async(req,res)=>{try{
    const parsed=periodSchema.safeParse({from:req.query.from,to:req.query.to});if(!parsed.success)return res.status(400).json({error:'Επίλεξε έγκυρη περίοδο έως 31 ημέρες.'});
    const {scope}=await authorize(db,req.user,req.params.storeId);scope.generation=await repository.generation(scope);
    const result=await imports.list(scope,parsed.data);await current(req,scope);res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'KIOSK_LIST');}});
  router.post('/stores/:storeId/kiosk-sources',async(req,res)=>{try{
    const parsed=kioskImportRequest.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Έλεγξε αρχείο, περίοδο και στοιχεία βάρδιας.'});
    const {scope,actor}=await authorize(db,req.user,req.params.storeId);scope.generation=parsed.data.generation;
    const result=await imports.importFile(scope,actor,parsed.data,freshAuthorization(req,scope));await current(req,scope);res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'KIOSK_IMPORT');}});
  router.post('/stores/:storeId/kiosk-sources/revoke',async(req,res)=>{try{
    const parsed=kioskRevokeRequest.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Επίλεξε αρχείο και αιτιολόγησε την αφαίρεση από την ανάλυση.'});
    const {scope,actor}=await authorize(db,req.user,req.params.storeId);scope.generation=parsed.data.generation;
    const result=await imports.revoke(scope,actor,parsed.data,freshAuthorization(req,scope));await current(req,scope);res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'KIOSK_REVOKE');}});
  router.get('/stores/:storeId',async(req,res)=>{try{
    const period=periodSchema.safeParse({from:req.query.from,to:req.query.to});if(!period.success)return res.status(400).json({error:'Επίλεξε έγκυρη περίοδο έως 31 ημέρες.',code:'CASH_RECONCILIATION_INVALID_REQUEST'});
    if(req.query.fullAudit!==undefined&&req.query.fullAudit!=='1')return res.status(400).json({error:'Μη έγκυρη επιλογή πλήρους ελέγχου.',code:'CASH_RECONCILIATION_INVALID_REQUEST'});
    const historyPage=req.query.historyPage===undefined?0:Number(req.query.historyPage),requestId=req.query.requestId??null;
    if(!Number.isInteger(historyPage)||historyPage<0||historyPage>199||(requestId!==null&&!reviewRequestId.safeParse(requestId).success))return res.status(400).json({error:'Μη έγκυρη επιλογή ιστορικού.',code:'CASH_RECONCILIATION_INVALID_REQUEST'});
    const {scope}=await authorizeReview(req);scope.generation=await repository.generation(scope);
    if(req.query.fullAudit==='1')scope.fullAudit=true;
    const result=await repository.read(scope,period.data,{historyPage,requestId});await current(req,scope);res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'READ');}});
  // Full automatic read-only audit for a selected store and bounded date range.
  // Existing authorization, source snapshot, paper discovery and report guards
  // remain authoritative; this route never calls the paid reader or reviews.
  router.get('/stores/:storeId/automatic-check',async(req,res)=>{try{
    const parsed=periodSchema.safeParse({from:req.query.from,to:req.query.to});
    if(!parsed.success)return res.status(400).json({code:'CASH_RECONCILIATION_INVALID_REQUEST',error:'Επίλεξε έγκυρη περίοδο έως 31 ημέρες.'});
    const {scope}=await authorizeReview(req);
    scope.generation=await repository.generation(scope);
    scope.fullAudit=true;
    const report=await repository.read(scope,parsed.data);
    await current(req,scope);
    const automaticCheck=summarizeAutomaticCashCheck(report);
    res.setHeader('Cache-Control','private, no-store');
    res.json({...report,automaticCheck});
  }catch(error){fail(res,error,'AUTOMATIC_CHECK');}});
  // Final result of one cash day, the same calculation as the daily owner email.
  router.get('/stores/:storeId/final-result',async(req,res)=>{try{
    const result=await readOwnerFinalCashResult(db,req.user,req.params.storeId,req.query.date,{authorize});
    res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){
    if(error?.code==='CASH_FINAL_RESULT_INVALID_DATE')return res.status(400).json({code:error.code,error:error.message});
    fail(res,error,'FINAL_RESULT');
  }});
  router.get('/stores/:storeId/archive',async(req,res)=>{try{
    const result=await readCashReviewedArchive({db,authorize,repository,req});res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'ARCHIVE');}});
  router.post('/stores/:storeId/reviews',async(req,res)=>{try{
    if(req.query.fullAudit!==undefined&&req.query.fullAudit!=='1')return res.status(400).json({error:'Μη έγκυρη επιλογή πλήρους ελέγχου.',code:'CASH_RECONCILIATION_INVALID_REQUEST'});
    const request=reconciliationRequest.safeParse(req.body);if(!request.success)return res.status(400).json({error:'Τα στοιχεία ελέγχου δεν είναι έγκυρα.',code:'CASH_RECONCILIATION_INVALID_REQUEST'});
    const {scope,actor}=await authorizeReview(req);scope.generation=request.data.generation;if(req.query.fullAudit==='1')scope.fullAudit=true;
    const result=await (delegatedReview(req)?repository.apply(scope,actor,request.data,tx=>authorizeDelegatedReview(tx,req)):repository.apply(scope,actor,request.data));await current(req,scope);res.setHeader('Cache-Control','private, no-store');res.json(result);
  }catch(error){fail(res,error,'REVIEW');}});
  return router;
}
export default createCashReconciliationRouter();
