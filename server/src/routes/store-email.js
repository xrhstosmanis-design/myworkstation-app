import {Router} from 'express';
import {z} from 'zod';
import {requireStaffGrant} from '../services/backoffice-staff-access.js';
import {uploadInvoiceInboxOriginal} from '../services/invoice-inbox-upload.js';
import {createMailboxConnections,invoiceMime,listMessages,mailboxError,readAttachment,readMessage,withMailbox} from '../services/store-mailbox.js';

export const STORE_EMAIL_POS_PERMISSION='storeEmailRead';
const DENIED='Δεν έχετε δικαίωμα για αυτή τη λειτουργία.';
const connection=z.object({address:z.string().trim().toLowerCase().email().max(200),password:z.string().transform(value=>value.replace(/\s/g,'')).pipe(z.string().regex(/^[a-zA-Z]{16}$/))}).strict();
const listQuery=z.object({before:z.coerce.number().int().positive().max(4294967295).optional(),attachments:z.literal('1').optional()});

export function createStoreEmailRouter({db,ensureSchema=async()=>{},documents=(req,res,next)=>next(),mailbox=withMailbox,upload=uploadInvoiceInboxOriginal,staffGrant=requireStaffGrant,connections=createMailboxConnections(db)}){
  const router=Router(),denied=()=>mailboxError(403,DENIED);
  // Every answer depends on the live grant in the database, not only on the login token.
  async function authorize(req){
    const user=req.user,storeId=req.params.storeId;
    if(!user||!storeId||user.supportContext)throw denied();
    const store=(await db.$queryRaw`SELECT s."id",s."companyId" FROM "Store" s JOIN "Company" c ON c."id"=s."companyId" WHERE s."id"=${storeId} AND s."active"=TRUE AND c."active"=TRUE LIMIT 1`)[0];
    if(!store)throw denied();
    const scope={companyId:store.companyId,storeId,actorId:user.id,actorEmail:user.email,name:user.fullName||null,manage:false,kind:'OWNER'};
    if(user.tokenType==='STORE_OPERATOR'){
      if(!user.operatorSessionId||user.storeId!==storeId||user.companyId!==store.companyId)throw denied();
      const [row]=await db.$queryRaw`SELECT p."permissions"->${STORE_EMAIL_POS_PERMISSION}::text='true'::jsonb AS "allowed" FROM "StoreOperatorCredential" c
        JOIN "StoreOperatorProfile" p ON p."companyId"=c."companyId" AND p."storeId"=c."storeId" AND p."employeeId"=c."employeeId"
        WHERE c."id"=${user.operatorId||user.id} AND c."companyId"=${store.companyId} AND c."storeId"=${storeId} AND c."active"=TRUE AND p."posAccess" IS DISTINCT FROM FALSE LIMIT 1`;
      if(row?.allowed!==true)throw denied();
      return {...scope,kind:'POS'};
    }
    if(user.tokenType!=='BACKOFFICE_USER'||!user.sessionId)throw denied();
    if(user.staffAccess===true){
      const selected=req.get('x-backoffice-store-id');
      if(selected&&selected!==storeId||user.companyId!==store.companyId)throw denied();
      await staffGrant(db,user,storeId,'store-email.read');
      return {...scope,kind:'STAFF'};
    }
    const account=(await db.$queryRaw`SELECT u."role"::text AS "role",(u."companyId"=${store.companyId} OR EXISTS (SELECT 1 FROM "OwnerCompanyAccess" a WHERE a."ownerId"=u."id" AND a."companyId"=${store.companyId})) AS "owns" FROM "User" u WHERE u."id"=${user.id} LIMIT 1`)[0];
    if(user.isSuperAdmin===true&&account?.role==='SUPER_ADMIN')return {...scope,manage:true,kind:'PLATFORM'};
    if(user.role==='OWNER'&&account?.role==='OWNER'&&account.owns===true&&user.companyId===store.companyId)return {...scope,manage:true};
    throw denied();
  }
  const handle=action=>async(req,res,next)=>{
    res.set('Cache-Control','private, no-store');
    try{await ensureSchema();const scope=await authorize(req);res.json(await action(scope,req))}
    catch(error){
      if(error instanceof z.ZodError)return res.status(400).json({error:'Γράψε τη διεύθυνση Gmail και τον κωδικό εφαρμογής με τα 16 γράμματα.'});
      if(error.status)return res.status(error.status).json({error:error.message,...(error.code?{code:error.code}:{})});
      next(error);
    }
  };
  const inside=async(scope,work)=>{const credentials=await connections.credentials(scope);return mailbox(credentials,(client,box)=>work(client,box,credentials.onlyTo||null))};
  const manage=scope=>{if(!scope.manage)throw denied();return scope};
  const attachmentIndex=req=>{if(!/^\d{1,3}$/.test(req.params.index))throw mailboxError(404,'Το συνημμένο δεν βρέθηκε.');return Number(req.params.index)};

  router.get('/:storeId/status',handle(async scope=>{
    const found=connections.source?await connections.source(scope):{address:await connections.address(scope),source:'GMAIL'};
    return {address:found.address,canManage:scope.manage,...(found.source==='MYWORKSTATION'?{source:'MYWORKSTATION'}:{})};
  }));
  router.put('/:storeId/connection',handle(async(scope,req)=>{
    manage(scope);const value=connection.parse(req.body||{});
    await mailbox(value,async()=>{});
    await connections.save(scope,value);
    return {address:value.address,canManage:true};
  }));
  router.delete('/:storeId/connection',handle(async scope=>{await connections.remove(manage(scope));return {address:null,canManage:true}}));
  router.get('/:storeId/messages',handle(async(scope,req)=>{
    const {before=null,attachments}=listQuery.parse(req.query);
    return inside(scope,(client,box,onlyTo)=>listMessages(client,box,{before,onlyFiles:attachments==='1',onlyTo}));
  }));
  router.get('/:storeId/messages/:messageId',handle(async(scope,req)=>inside(scope,(client,box,onlyTo)=>readMessage(client,box,req.params.messageId,onlyTo))));
  router.get('/:storeId/messages/:messageId/attachments/:index',handle(async(scope,req)=>{
    const index=attachmentIndex(req),file=await inside(scope,(client,box,onlyTo)=>readAttachment(client,box,req.params.messageId,index,onlyTo));
    return {filename:file.filename,data:file.bytes.toString('base64')};
  }));
  // Same inbox and same duplicate check as a manual upload. No purchase, payment or stock movement.
  router.post('/:storeId/messages/:messageId/attachments/:index/inbox',documents,handle(async(scope,req)=>{
    const index=attachmentIndex(req),{file,subject}=await inside(scope,async(client,box,onlyTo)=>{
      const file=await readAttachment(client,box,req.params.messageId,index,onlyTo);
      return {file,subject:(await readMessage(client,box,req.params.messageId,onlyTo)).subject};
    });
    const mime=invoiceMime(file.bytes),staff=scope.kind==='STAFF';
    const user=staff?{...req.user,storeId:scope.storeId}:{companyId:scope.companyId,id:scope.kind==='POS'?null:scope.actorId,fullName:scope.name};
    return upload(db,{user,get:name=>req.get(name),method:'POST',originalUrl:'/api/commerce/documents/inbox',staffGrant:req.staffGrant,query:{},body:{storeId:scope.storeId,note:`Από email: ${subject}`.slice(0,1000),
      ...(staff?{}:{responsibleName:scope.name}),file:{filename:file.filename,dataUrl:`data:${mime};base64,${file.bytes.toString('base64')}`}}});
  }));
  return router;
}
