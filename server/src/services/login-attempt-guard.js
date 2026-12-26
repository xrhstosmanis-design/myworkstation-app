// 26/12/2026 — Κλείδωμα εισόδου με email και 2FA μετά από πολλές λανθασμένες προσπάθειες.
// Χρησιμοποιεί τον υπάρχοντα πίνακα BackofficeStaffLoginGuard (κλειδιά HMAC, χωρίς email ή IP σε καθαρή μορφή).
// - ίδιο email από την ίδια σύνδεση: 8 λάθη → 15 λεπτά
// - ίδιο email από οπουδήποτε: 25 λάθη → 15 λεπτά, εκτός από σύνδεση που έχει ήδη μπει σωστά σε αυτόν τον
//   λογαριασμό, ώστε κανείς τρίτος να μη μπορεί να αφήσει τον ιδιοκτήτη απ' έξω
// - ίδια σύνδεση, πολλά email: 60 λάθη → 15 λεπτά
// - κωδικός 2FA: 8 λάθη ανά λογαριασμό → 15 λεπτά
// Μετρώνται μόνο αποτυχίες. Αν ο πίνακας δεν απαντά, η είσοδος συνεχίζει κανονικά (μόνο log).
import {createHmac} from 'node:crypto';

export const LOGIN_LIMITS=Object.freeze({pair:8,email:25,ip:60,totp:8});
export const LOGIN_LOCK_MESSAGE='Πολλές λανθασμένες προσπάθειες. Δοκίμασε ξανά σε 15 λεπτά.';

// Πίσω από το Render η πραγματική διεύθυνση έρχεται στο cf-connecting-ip, που ο επισκέπτης δεν μπορεί να ορίσει.
// Το πρώτο στοιχείο του x-forwarded-for μπορεί να το γράψει ο ίδιος, άρα δεν χρησιμοποιείται για όρια.
export function guardIp(req){
  const direct=req.headers?.['cf-connecting-ip'];
  if(typeof direct==='string'&&direct.trim())return direct.trim().slice(0,120);
  const forwarded=req.headers?.['x-forwarded-for'];
  if(typeof forwarded==='string'&&forwarded.trim())return forwarded.split(',').at(-1).trim().slice(0,120);
  return String(req.ip||req.socket?.remoteAddress||'unknown').slice(0,120);
}

export function createLoginAttemptGuard({db,secret=()=>process.env.JWT_SECRET,log=console}){
  const key=(kind,value)=>`login-${kind}:`+createHmac('sha256',String(secret())).update(`${kind}\0${value}`).digest('hex');
  const keysFor=({email,ip,userId})=>userId
    ?[{kind:'totp',key:key('totp',userId),limit:LOGIN_LIMITS.totp}]
    :[{kind:'pair',key:key('pair',`${email}\0${ip}`),limit:LOGIN_LIMITS.pair},
      {kind:'email',key:key('email',email),limit:LOGIN_LIMITS.email},
      {kind:'ip',key:key('ip',ip),limit:LOGIN_LIMITS.ip}];
  const safely=async(work,fallback)=>{try{return await work()}catch(error){log.error('login-attempt-guard',error?.code||error?.name||'error');return fallback}};
  const knownDevice=async(email,ip)=>(await db.$queryRaw`
    SELECT 1 FROM "UserSession" s JOIN "User" u ON u."id"=s."userId"
    WHERE u."email"=${email} AND s."ipAddress"=${ip} AND s."createdAt">NOW()-INTERVAL '60 days' LIMIT 1`).length>0;
  return {
    blocked:subject=>safely(async()=>{
      const keys=keysFor(subject);
      const rows=await db.$queryRaw`SELECT "key" FROM "BackofficeStaffLoginGuard"
        WHERE "key"=ANY(${keys.map(row=>row.key)}::text[]) AND "blockedUntil">NOW()`;
      const kinds=keys.filter(row=>rows.some(hit=>hit.key===row.key)).map(row=>row.kind);
      if(!kinds.length)return false;
      if(kinds.length===1&&kinds[0]==='email')return !(await knownDevice(subject.email,subject.ip));
      return true;
    },false),
    failed:subject=>safely(async()=>{
      for(const row of keysFor(subject))await db.$executeRaw`
        INSERT INTO "BackofficeStaffLoginGuard" AS g ("key","attempts","windowStartedAt") VALUES (${row.key},1,NOW())
        ON CONFLICT ("key") DO UPDATE SET
          "attempts"=CASE WHEN g."windowStartedAt"<NOW()-INTERVAL '15 minutes' THEN 1 ELSE g."attempts"+1 END,
          "windowStartedAt"=CASE WHEN g."windowStartedAt"<NOW()-INTERVAL '15 minutes' THEN NOW() ELSE g."windowStartedAt" END,
          "blockedUntil"=CASE WHEN g."windowStartedAt">=NOW()-INTERVAL '15 minutes' AND g."attempts"+1>=${row.limit}
            THEN NOW()+INTERVAL '15 minutes' WHEN g."blockedUntil">NOW() THEN g."blockedUntil" ELSE NULL END`;
    },undefined),
    succeeded:subject=>safely(async()=>{
      const keys=keysFor(subject).filter(row=>row.kind==='pair'||row.kind==='totp').map(row=>row.key);
      await db.$executeRaw`DELETE FROM "BackofficeStaffLoginGuard" WHERE "key"=ANY(${keys}::text[])`;
    },undefined)
  };
}
