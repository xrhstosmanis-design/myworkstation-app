import {randomUUID} from 'node:crypto';
import {ImapFlow} from 'imapflow';
import {encryptStoreIntegrationValue,decryptStoreIntegrationValue} from '../integrations/store-integration-crypto.js';
import {assertCustomerDemoOutboundAllowed} from '../customer-demo-runtime.js';

// One Gmail mailbox per store, read only. The server never sends, moves, deletes or marks a message.
const PAGE=15,MAX_TEXT=400_000,MAX_FILE=20*1024*1024,TOTAL_MS=45_000;
export const mailboxError=(status,message,code='STORE_EMAIL')=>Object.assign(new Error(message),{status,code});
const missing=()=>mailboxError(404,'Το email δεν βρέθηκε στα εισερχόμενα.');

// The host is fixed: a store cannot point the server at another address.
const gmail=({address,password})=>new ImapFlow({host:'imap.gmail.com',port:993,secure:true,auth:{user:address,pass:password},
  logger:false,disableAutoIdle:true,connectionTimeout:12_000,greetingTimeout:12_000,socketTimeout:20_000});

const queues=new Map();
// One connection per mailbox at a time. Gmail refuses accounts that open many.
function inTurn(key,task){
  const run=(queues.get(key)||Promise.resolve()).then(task,task),settled=run.catch(()=>{});
  queues.set(key,settled);settled.then(()=>{if(queues.get(key)===settled)queues.delete(key)});
  return run;
}
export function withMailbox(credentials,work,{connect=gmail,totalMs=TOTAL_MS}={}){
  return inTurn(credentials.address,async()=>{
    const client=connect(credentials);let timer;
    client.on('error',()=>{});
    try{
      return await Promise.race([
        (async()=>{await client.connect();return work(client,await client.mailboxOpen('INBOX',{readOnly:true}))})(),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('mailbox timeout')),totalMs)})
      ]);
    }catch(error){
      if(error.code==='STORE_EMAIL')throw error;
      // Provider text can contain the address or a hint about the password. It is never passed on.
      if(error.authenticationFailed)throw mailboxError(409,'Το Gmail δεν δέχτηκε τη σύνδεση. Έλεγξε τη διεύθυνση και τον κωδικό εφαρμογής.');
      throw mailboxError(502,'Το Gmail δεν απάντησε. Δοκίμασε ξανά σε λίγο.');
    }finally{clearTimeout(timer);client.close()}
  });
}

function parts(node,found={text:[],html:[],files:[]}){
  if(!node)return found;
  const type=String(node.type||'').toLowerCase(),name=node.dispositionParameters?.filename||node.parameters?.name;
  if(type.startsWith('multipart/')){for(const child of node.childNodes||[])parts(child,found);return found}
  const part=node.part||'1';
  if(name||node.disposition==='attachment'||!type.startsWith('text/')){if(name||node.disposition==='attachment')found.files.push({part,name:String(name||'συνημμένο').replace(/[\\/\u0000-\u001f]/g,'_').slice(0,180),size:Math.round((Number(node.size)||0)*(String(node.encoding).toLowerCase()==='base64'?0.73:1))})}
  else if(type==='text/plain')found.text.push(part);
  else if(type==='text/html')found.html.push(part);
  return found;
}
const summary=(message,box)=>{const from=message.envelope?.from?.[0];return {id:`${box.uidValidity}-${message.uid}`,from:from?(from.name?`${from.name} <${from.address||''}>`:from.address||''):'',
  subject:message.envelope?.subject||'',date:message.internalDate?new Date(message.internalDate).toISOString():null,unread:!message.flags?.has('\\Seen'),attachments:parts(message.bodyStructure).files.length}};
const fields={uid:true,envelope:true,internalDate:true,flags:true,bodyStructure:true};

async function collect(client,uid,part,limit){
  const {content}=await client.download(String(uid),part,{uid:true,maxBytes:limit+1});
  if(!content)throw missing();
  const chunks=[];let size=0;
  for await(const chunk of content){size+=chunk.length;chunks.push(chunk)}
  return Buffer.concat(chunks);
}
async function open(client,box,id){
  const [,validity,uid]=/^(\d{1,20})-(\d{1,10})$/.exec(id)||[];
  if(!uid||validity!==String(box.uidValidity))throw missing();
  const message=await client.fetchOne(uid,fields,{uid:true});
  if(!message)throw missing();
  return message;
}
export async function listMessages(client,box,{before=null,onlyFiles=false}={}){
  const all=box.exists?await client.search(onlyFiles?{gmraw:'has:attachment'}:{all:true},{uid:true})||[]:[];
  const uids=all.filter(uid=>!before||uid<before).sort((a,b)=>b-a),page=uids.slice(0,PAGE);
  if(!page.length)return {messages:[],before:null};
  const rows=await client.fetchAll(page.join(','),fields,{uid:true});
  return {messages:rows.sort((a,b)=>b.uid-a.uid).map(row=>summary(row,box)),before:uids.length>PAGE?page.at(-1):null};
}
export async function readMessage(client,box,id){
  const message=await open(client,box,id),found=parts(message.bodyStructure),read=async list=>{
    let text='';for(const part of list){if(text.length>=MAX_TEXT)break;text+=(text?'\n\n':'')+(await collect(client,message.uid,part,MAX_TEXT)).toString('utf8')}
    return text.slice(0,MAX_TEXT);
  };
  const text=await read(found.text);
  return {...summary(message,box),text,html:text.trim()?'':await read(found.html),attachments:found.files.map(({name,size},index)=>({index,name,size}))};
}
export async function readAttachment(client,box,id,index){
  const message=await open(client,box,id),file=parts(message.bodyStructure).files[index];
  if(!file)throw mailboxError(404,'Το συνημμένο δεν βρέθηκε.');
  const bytes=await collect(client,message.uid,file.part,MAX_FILE);
  if(bytes.length>MAX_FILE)throw mailboxError(413,'Το συνημμένο ξεπερνά τα 20 MB.');
  return {filename:file.name,bytes};
}
// Senders often declare a PDF as a generic file, so the type comes from the bytes.
export function invoiceMime(bytes){
  if(bytes.subarray(0,5).toString('latin1')==='%PDF-')return 'application/pdf';
  if(bytes.subarray(0,3).equals(Buffer.from([255,216,255])))return 'image/jpeg';
  if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
  if(bytes.subarray(0,4).toString('latin1')==='RIFF'&&bytes.subarray(8,12).toString('latin1')==='WEBP')return 'image/webp';
  throw mailboxError(400,'Στη θυρίδα τιμολογίων μπαίνουν μόνο αρχεία PDF ή φωτογραφίες.');
}

export function createMailboxConnections(db){
  const row=async({companyId,storeId})=>(await db.$queryRaw`SELECT "credentialsEnc","accountHint","enabled" FROM "StoreIntegrationCredential" WHERE "companyId"=${companyId} AND "storeId"=${storeId} AND "kind"='EMAIL' LIMIT 1`)[0];
  const audit=(tx,scope,event)=>tx.authAudit.create({data:{userId:scope.actorId,email:scope.actorEmail||'backoffice',event:`STORE_EMAIL_${event}:${scope.companyId}:${scope.storeId}`,success:true}});
  return {
    async address(scope){const value=await row(scope);return value?.enabled?value.accountHint:null},
    async credentials(scope){
      assertCustomerDemoOutboundAllowed(scope);
      const value=await row(scope);
      if(!value?.enabled)throw mailboxError(409,'Δεν έχει συνδεθεί email για το κατάστημα.');
      return decryptStoreIntegrationValue(value.credentialsEnc);
    },
    async save(scope,{address,password}){
      const secret=encryptStoreIntegrationValue({address,password});
      await db.$transaction(async tx=>{
        await tx.$executeRaw`INSERT INTO "StoreIntegrationCredential" ("id","companyId","storeId","kind","providerName","environment","accountHint","credentialsEnc","enabled","updatedBy") VALUES (${randomUUID()},${scope.companyId},${scope.storeId},'EMAIL','Gmail','PRODUCTION',${address},${secret},TRUE,${scope.actorId}) ON CONFLICT ("storeId","kind") DO UPDATE SET "accountHint"=EXCLUDED."accountHint","credentialsEnc"=EXCLUDED."credentialsEnc","enabled"=TRUE,"updatedBy"=EXCLUDED."updatedBy","updatedAt"=NOW()`;
        await audit(tx,scope,'CONNECTED');
      });
    },
    // The stored password is erased, not only switched off.
    async remove(scope){
      await db.$transaction(async tx=>{
        await tx.$executeRaw`DELETE FROM "StoreIntegrationCredential" WHERE "companyId"=${scope.companyId} AND "storeId"=${scope.storeId} AND "kind"='EMAIL'`;
        await audit(tx,scope,'DISCONNECTED');
      });
    }
  };
}
