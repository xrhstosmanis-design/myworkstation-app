// 22/12/2026: ΕΝΑ σώμα για τη συνάρτηση mws_preserve_online_transaction_actor (ίδιο byte-προς-byte με το
// kat-online-ordering-bootstrap.js και με το bodySha256 του reviewed lifecycle manifest: 2306e1c6…).
// Το online-transaction-actor-fix.js είχε σημασιολογικά ίδιο σώμα με άλλη στοίχιση (dd0da5e1…)· όποιο έτρεχε
// τελευταίο άλλαζε το hash και ο έλεγχος «Changed reviewed database guard» πριν από την εκκίνηση απέτυχε (deploys 21–22/12).
import {createHash} from "crypto";
export const ONLINE_ACTOR_FUNCTION_BODY="\n      DECLARE order_no text; resolved_actor text;\n      BEGIN\n        order_no := substring(COALESCE(NEW.\"description\",OLD.\"description\",'') from '(KAT-[0-9]+)');\n        IF order_no IS NOT NULL THEN\n          SELECT a.\"actorId\" INTO resolved_actor\n          FROM \"StoreOperatorAudit\" a\n          WHERE a.\"companyId\"=NEW.\"companyId\"\n            AND a.\"storeId\"=NEW.\"storeId\"\n            AND a.\"eventType\"='ONLINE_SALE_COMPLETED'\n            AND a.\"details\"->>'orderNumber'=order_no\n          ORDER BY a.\"createdAt\" DESC LIMIT 1;\n          IF resolved_actor IS NOT NULL THEN NEW.\"actorId\":=resolved_actor; END IF;\n        END IF;\n        RETURN NEW;\n      END;\n      ";
export const ONLINE_ACTOR_FUNCTION_SHA256=createHash("sha256").update(ONLINE_ACTOR_FUNCTION_BODY).digest("hex");
export const ONLINE_ACTOR_FUNCTION_SQL=`CREATE OR REPLACE FUNCTION mws_preserve_online_transaction_actor()
    RETURNS trigger AS $$${ONLINE_ACTOR_FUNCTION_BODY}$$ LANGUAGE plpgsql`;
// Μόνο αν η συνάρτηση υπάρχει με άλλο σώμα: CREATE OR REPLACE (δεν κλειδώνει τον "StoreTransaction").
export async function syncOnlineActorFunction(db){
  const rows=await db.$queryRawUnsafe(`SELECT p.prosrc FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE p.proname='mws_preserve_online_transaction_actor' AND n.nspname=current_schema() LIMIT 1`);
  if(!rows.length)return "missing";
  if(createHash("sha256").update(rows[0].prosrc).digest("hex")===ONLINE_ACTOR_FUNCTION_SHA256)return "same";
  await db.$executeRawUnsafe(ONLINE_ACTOR_FUNCTION_SQL);
  return "replaced";
}
