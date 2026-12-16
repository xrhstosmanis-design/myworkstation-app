// Provider guidance (28 Aug 2026): seconds-sized numeric identifiers, rather
// than millisecond/nanosecond timestamps. Keep IDs within positive signed32-bit
// range and allocate durably, so concurrent cards never share a second-based ID.
export const NETLINK_PROVIDER_SEQUENCE_SQL='CREATE SEQUENCE IF NOT EXISTS "NetlinkPaidProviderRequestSeq" AS INTEGER MINVALUE 1 MAXVALUE 2147483647 START WITH 1790000000 NO CYCLE';
export function assertNetlinkProviderRequestId(value){
 const text=String(value||'');
 if(!/^[1-9][0-9]{0,9}$/.test(text)||Number(text)>2147483647)throw Object.assign(new Error('Η επιλογή της κάρτας χρησιμοποιεί παλιό κωδικό αιτήματος. Μην πληρώσεις ξανά ήδη πληρωμένη κάρτα.'),{status:409,code:'NETLINK_PROVIDER_REQUEST_ID_INVALID'});
 return text;
}
export async function nextNetlinkProviderRequestId(db){
 // A durable current-schema name alone is not sufficient after restore or
 // schema drift. Confirm the owner's sequence contract before allocating;
 // never repair/reset the sequence here. DBA high-water approval is separate.
 const rows=await db.$queryRaw`
  WITH owner AS MATERIALIZED (
    SELECT s.oid
    FROM pg_catalog.pg_class s
    JOIN pg_catalog.pg_namespace n ON n.oid=s.relnamespace
    JOIN pg_catalog.pg_sequence seq ON seq.seqrelid=s.oid
    WHERE n.nspname=pg_catalog.current_schema()
      AND s.relname='NetlinkPaidProviderRequestSeq'
      AND s.relkind='S' AND s.relpersistence='p'
      AND seq.seqtypid='pg_catalog.int4'::pg_catalog.regtype
      AND seq.seqmin=1 AND seq.seqmax=2147483647
      AND seq.seqstart=1790000000 AND seq.seqincrement=1
      AND seq.seqcache=1 AND NOT seq.seqcycle
      AND NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_depend dep
        WHERE dep.classid='pg_catalog.pg_class'::pg_catalog.regclass
          AND dep.objid=s.oid AND dep.refclassid='pg_catalog.pg_class'::pg_catalog.regclass
          AND dep.deptype IN ('a','i')
      )
  ), counter AS MATERIALIZED (
    SELECT oid,pg_catalog.pg_sequence_last_value(oid::pg_catalog.regclass) AS last_value
    FROM owner
  )
  SELECT pg_catalog.nextval(oid::pg_catalog.regclass)::text AS "requestId"
  FROM counter WHERE last_value IS NULL OR last_value>=1790000000`;
 // An uncalled sequence may have been RESTARTed below the owner floor;
 // PostgreSQL exposes NULL until first call. Never return such a new ID.
 const text=assertNetlinkProviderRequestId(rows[0]?.requestId);
 if(Number(text)<1790000000) return assertNetlinkProviderRequestId(undefined);
 return text;
}
