import {extraWalletRecipientMarker,readExtraWalletEmails} from './ai-wallet-extra-email.js';
import {postpaidRecipientMarker} from './ai-wallet-postpaid-recipients.js';
import {randomUUID} from 'node:crypto';
import nodemailer from 'nodemailer';
import {getMailConfig} from './mail.js';
import {assertCustomerDemoOutboundAllowed} from '../customer-demo-runtime.js';

const euros=micros=>(Number(micros)/1000000).toLocaleString('el-GR',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:6});
// Owner-facing list of what the AI balance pays for. Keep in sync with the
// wallet features (INVOICE_OPENAI/INVOICE_AI, INVOICE_AZURE, CASH_PAPER_READING,
// OWNER_ASSISTANT, STAFF_SCHEDULE). Platform-only features are not listed.
export const walletStoppedFeatures=[
  'Ανάγνωση τιμολογίων και παραστατικών με AI (BackOffice και POS)',
  'Ανάγνωση επικεφαλίδας παραστατικού στις πληρωμές του POS',
  'Ανάγνωση χειρογράφων ταμείων στον Έλεγχο Ταμείων',
  'Βοηθός AI ιδιοκτήτη',
  'Πρόγραμμα προσωπικού με AI'
];
const featureBlock=kind=>kind==='LOW'||kind==='EMPTY'
  ?`${kind==='EMPTY'?'Μέχρι την ανανέωση έχουν διακοπεί':'Όταν μηδενιστεί το υπόλοιπο θα διακοπούν'}:\n${walletStoppedFeatures.map(item=>`• ${item}`).join('\n')}\nΣυνεχίζουν κανονικά οι πωλήσεις, τα ταμεία και οι βάρδιες, η χειροκίνητη καταχώριση τιμολογίων και το υπόλοιπο πρόγραμμα.\n`
  :'Οι πωλήσεις και το υπόλοιπο πρόγραμμα συνεχίζουν κανονικά.\n';
export function walletNoticeText(notice,instructions='Η ανανέωση πληρώνεται στο MyWorkStation. Επικοινώνησε μαζί μας για τα στοιχεία πληρωμής.'){
  if(notice.postpaid){
    const paid=BigInt(notice.postpaid.amountDueMicros)===0n;
    return {subject:paid?'MyWorkStation · Εξοφλημένη πίστωση AI':'MyWorkStation · Πίστωση AI επί πιστώσει — εκκρεμεί εξόφληση',text:`Πιστώθηκαν ${euros(notice.amountMicros)} για χρήση AI επί πιστώσει.\nΑναφορά πίστωσης: ${notice.postpaid.reference}.\n${paid?'Η συγκεκριμένη πίστωση έχει εξοφληθεί.':`Εκκρεμεί η εξόφληση ${euros(notice.postpaid.amountDueMicros)} για αυτή την πίστωση.`}\nΣυνολική ανεξόφλητη οφειλή AI εταιρείας κατά την ενημέρωση: ${euros(notice.postpaid.totalDueMicros)}.\nΔιαθέσιμο υπόλοιπο AI κατά την ενημέρωση: ${euros(notice.postpaid.availableMicros)}.\n${instructions}\nΗ κατανάλωση AI μειώνει το διαθέσιμο υπόλοιπο, όχι την οφειλή. Η εξόφληση καταχωρίζεται χωριστά.`};
  }
  const intro=notice.kind==='CREDIT'?`Πιστώθηκαν ${euros(notice.amountMicros)} στο υπόλοιπο AI.`:notice.kind==='LOW'?'Το υπόλοιπο AI είναι χαμηλό (20% ή λιγότερο της τελευταίας ανανέωσης).':'Το υπόλοιπο AI εξαντλήθηκε. Χρειάζεται ανανέωση για να συνεχιστεί η χρήση AI.';
  return {subject:notice.kind==='CREDIT'?'MyWorkStation · Επιβεβαίωση πίστωσης AI':notice.kind==='LOW'?'MyWorkStation · Χαμηλό υπόλοιπο AI':'MyWorkStation · Ανανέωση υπολοίπου AI',text:`${intro}\nΥπόλοιπο κατά την ειδοποίηση: ${euros(notice.balanceMicros)}.\nΤο υπόλοιπο αφορά συνολικά την εταιρεία σου.\n${instructions}\n${featureBlock(notice.kind)}Άνοιξε το MyWorkStation για το τρέχον υπόλοιπο.`};
}
export async function sendWalletNotice({to,subject,text,companyId},env=process.env){
  assertCustomerDemoOutboundAllowed({companyId});
  const config=getMailConfig(env);
  if(!config.host||!config.user||!config.password||!config.from)throw new Error('SMTP_NOT_CONFIGURED');
  const transport=nodemailer.createTransport({host:config.host,port:config.port,secure:config.secure,auth:{user:config.user,pass:config.password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
  try{return await transport.sendMail({from:`MyWorkStation <${config.from}>`,to,subject,text})}finally{transport.close()}
}
export function acceptedWalletMail(result,to){
  // Require complete positive SMTP evidence. An uncertain result is terminal
  // UNKNOWN and never automatically retried, including after process restart.
  const address=v=>typeof v==='string'?v:typeof v?.address==='string'?v.address:null;
  return typeof result?.messageId==='string'&&Boolean(result.messageId.trim())&&Array.isArray(result.accepted)&&result.accepted.length===1&&address(result.accepted[0])?.toLowerCase()===to.toLowerCase()&&Array.isArray(result.rejected)&&result.rejected.length===0&&(!Object.hasOwn(result,'pending')||Array.isArray(result.pending)&&result.pending.length===0);
}
export function createWalletNotificationDispatcher({repository,send=sendWalletNotice,enabled=()=>process.env.AI_OWNER_WALLET_ENABLED==='true'&&process.env.AI_OWNER_WALLET_EMAIL_ENABLED==='true',instructions=()=>process.env.AI_OWNER_WALLET_PAYMENT_INSTRUCTIONS}={}){
  return async function drain(){
    if(!enabled())return {attempted:0};
    await repository.ensure();const db=repository.db;
    let attempted=0;
    for(let i=0;i<10;i++){
      if(!enabled())break;
      let notice=await db.$transaction(async tx=>{
        const rows=await tx.$queryRaw`SELECT n.* FROM "AiOwnerWalletNotice" n WHERE n."emailStatus"='PENDING' ORDER BY n."createdAt",n."id" FOR UPDATE SKIP LOCKED LIMIT 1`;
        const item=rows[0];if(!item)return null;
        // Release this candidate lock before acquiring lifecycle/Store/wallet.
        if(item.ownerId?.startsWith(postpaidRecipientMarker))return {postpaidCandidate:item.id};
        const valid=await tx.$queryRaw`SELECT u."id" FROM "AiOwnerWallet" w JOIN "Company" c ON c."id"=w."companyId" JOIN "User" u ON u."id"=w."notificationOwnerId" WHERE w."companyId"=${item.companyId} AND c."active"=TRUE AND (u."companyId"=w."companyId" OR EXISTS (SELECT 1 FROM "OwnerCompanyAccess" a WHERE a."ownerId"=u."id" AND a."companyId"=w."companyId")) AND w."emailEnabled"=TRUE AND u."role"::text='OWNER' AND u."mustChangePassword"=FALSE AND u."id"=${item.ownerId} AND (u."email"=${item.email} OR ${item.cycleId?.startsWith(extraWalletRecipientMarker)===true})`;
        const extra=item.cycleId?.startsWith(extraWalletRecipientMarker)===true;
        if(!valid.length||extra&&!(await readExtraWalletEmails(tx,item.companyId)).includes(item.email)){await tx.$executeRaw`UPDATE "AiOwnerWalletNotice" SET "emailStatus"='REVOKED' WHERE "id"=${item.id}`;return {revoked:true}}
        await tx.$executeRaw`UPDATE "AiOwnerWalletNotice" SET "emailStatus"='ATTEMPTING',"attemptedAt"=NOW(),"messageId"=${'attempt-'+randomUUID()} WHERE "id"=${item.id}`;
        return item;
      });
      if(notice?.postpaidCandidate)notice=await repository.claimPostpaidNotice(notice.postpaidCandidate);
      if(!notice)break;if(notice.revoked)continue;
      // The ATTEMPTING commit precedes SMTP. Crash/timeout or process death
      // cannot requeue this notice and cause a duplicate external message.
      let status='UNKNOWN',messageId=null;attempted++;
      try{
        if(enabled()){
          const result=await send({companyId:notice.companyId,to:notice.email,...walletNoticeText(notice,instructions())});
          if(acceptedWalletMail(result,notice.email)){status='ACCEPTED';messageId=result.messageId.slice(0,250)}
        }else status='REVOKED';
      }catch{/* Do not log SMTP credentials, address or raw provider response. */}
      await db.$executeRaw`UPDATE "AiOwnerWalletNotice" SET "emailStatus"=${status},"messageId"=${messageId} WHERE "id"=${notice.id} AND "emailStatus"='ATTEMPTING'`;
    }
    return {attempted};
  };
}
