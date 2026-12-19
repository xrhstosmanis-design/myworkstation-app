
// Platform-level alert when the platform's own AI provider account cannot serve
// requests (no credit, quota exhausted or rejected key). This is separate from
// each owner's AI wallet: the provider refuses every tenant at once.
// Never logs or mails the API key, request body or raw provider response.
const THROTTLE_MS=3*60*60*1000;
const labels={
  QUOTA:'Ο λογαριασμός OpenAI δεν έχει υπόλοιπο ή εξαντλήθηκε το όριο χρήσης.',
  AUTH:'Ο λογαριασμός OpenAI απέρριψε το κλειδί API.'
};

export function classifyProviderFailure(httpStatus,raw){
  const code=typeof raw?.error?.code==='string'?raw.error.code:typeof raw?.error?.type==='string'?raw.error.type:null;
  if(code==='insufficient_quota'||code==='billing_hard_limit_reached'||code==='billing_not_active')return {kind:'QUOTA',code};
  if(httpStatus===401||code==='invalid_api_key')return {kind:'AUTH',code};
  return null;
}

export function createProviderAccountAlert({
  db=null,
  env=process.env,
  now=()=>Date.now(),
  log=(...args)=>console.error(...args),
  send=async({to,subject,text})=>{
    const [{default:nodemailer},{getMailConfig}]=await Promise.all([import('nodemailer'),import('./mail.js')]);
    const config=getMailConfig(env);
    if(!config.host||!config.user||!config.password||!config.from)throw new Error('SMTP_NOT_CONFIGURED');
    const transport=nodemailer.createTransport({host:config.host,port:config.port,secure:config.secure,auth:{user:config.user,pass:config.password},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
    try{return await transport.sendMail({from:`MyWorkStation <${config.from}>`,to,subject,text})}finally{transport.close()}
  }
}={}){
  const last=new Map();
  async function recipients(){
    const configured=String(env.PLATFORM_AI_ALERT_EMAILS||'').split(',').map(v=>v.trim()).filter(v=>/^[^\s@]+@[^\s@]+$/.test(v));
    if(configured.length)return configured;
    if(!db)return [];
    const rows=await db.$queryRaw`SELECT DISTINCT "email" FROM "User" WHERE "role"='SUPER_ADMIN' AND "email" IS NOT NULL`;
    return rows.map(row=>row.email).filter(Boolean);
  }
  return async function noteProviderFailure({httpStatus,raw,feature}){
    const failure=classifyProviderFailure(httpStatus,raw);
    if(!failure)return null;
    log('AI_PROVIDER_ACCOUNT_UNAVAILABLE',JSON.stringify({kind:failure.kind,httpStatus:httpStatus??null,code:failure.code,feature:feature||null}));
    const at=now();
    if(last.has(failure.kind)&&at-last.get(failure.kind)<THROTTLE_MS)return {...failure,mailed:false};
    last.set(failure.kind,at);
    try{
      const to=await recipients();
      if(!to.length)return {...failure,mailed:false};
      await send({to:to.join(','),subject:'MyWorkStation · Διακοπή λειτουργιών AI σε όλα τα καταστήματα',
        text:`${labels[failure.kind]}\n\nΑπό τώρα αποτυγχάνουν για όλους τους πελάτες: ανάγνωση τιμολογίων με AI, ανάγνωση χειρογράφων ταμείων και οι βοηθοί AI.\nΟι πωλήσεις, τα ταμεία και το υπόλοιπο πρόγραμμα συνεχίζουν κανονικά.\nΟι ιδιοκτήτες δεν χρεώνονται για τις αποτυχημένες αναγνώσεις.\n\nΤι να κάνεις: πρόσθεσε υπόλοιπο στον λογαριασμό OpenAI (Billing) και μετά ξαναδοκίμασε τις αναγνώσεις που απέτυχαν.\nΛειτουργία που εντόπισε το πρόβλημα: ${feature||'—'} · κωδικός ${failure.code||httpStatus||'—'}.\nΤο επόμενο μήνυμα για το ίδιο πρόβλημα στέλνεται μετά από 3 ώρες.`});
      return {...failure,mailed:true};
    }catch{
      // A failed alert must never change the original request outcome.
      return {...failure,mailed:false};
    }
  };
}

let shared=null;
export function providerAccountAlert(){
  if(!shared)shared=createProviderAccountAlert();
  return shared;
}
export function configureProviderAccountAlert(options){shared=createProviderAccountAlert(options);return shared;}
