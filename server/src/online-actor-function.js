// The single reviewed definition of mws_preserve_online_transaction_actor().
// The store lifecycle guard (ops/backup/lifecycle/manifest.json, bodySha256 2306e1c6…)
// verifies this exact body at startup. 22/12/2026: online-transaction-actor-fix.js
// used to install a different body; when a deploy crashed between the two scripts
// the database kept that body and every later start failed the guard check.
// Keep this text byte-identical; changing it requires a reviewed manifest update.
export const ONLINE_ACTOR_FUNCTION_SQL=`
      CREATE OR REPLACE FUNCTION mws_preserve_online_transaction_actor()
      RETURNS trigger AS $$
      DECLARE order_no text; resolved_actor text;
      BEGIN
        order_no := substring(COALESCE(NEW."description",OLD."description",'') from '(KAT-[0-9]+)');
        IF order_no IS NOT NULL THEN
          SELECT a."actorId" INTO resolved_actor
          FROM "StoreOperatorAudit" a
          WHERE a."companyId"=NEW."companyId"
            AND a."storeId"=NEW."storeId"
            AND a."eventType"='ONLINE_SALE_COMPLETED'
            AND a."details"->>'orderNumber'=order_no
          ORDER BY a."createdAt" DESC LIMIT 1;
          IF resolved_actor IS NOT NULL THEN NEW."actorId":=resolved_actor; END IF;
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql
    `;
