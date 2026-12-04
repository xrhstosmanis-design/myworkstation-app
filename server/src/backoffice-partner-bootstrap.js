// Additive upgrade of the two known v1 checks; retains every old accepted value.
// Called inside the staff schema transaction/advisory lock, never from a sandbox.
export async function upgradeBackofficePartnerSchema(tx) {
  await tx.$executeRawUnsafe(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"BackofficeStaffAccount"'::regclass AND conname='BackofficeStaffAccount_username_v2_check') THEN
      ALTER TABLE "BackofficeStaffAccount" ADD CONSTRAINT "BackofficeStaffAccount_username_v2_check" CHECK (
        "username" ~ '^[a-z0-9][a-z0-9._-]{2,79}$' OR
        (length("username") BETWEEN 3 AND 254 AND "username" = lower("username") AND "username" ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
      );
      ALTER TABLE "BackofficeStaffAccount" DROP CONSTRAINT IF EXISTS "BackofficeStaffAccount_username_check";
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='"BackofficeStaffGrant"'::regclass AND conname='BackofficeStaffGrant_profile_v2_check') THEN
      ALTER TABLE "BackofficeStaffGrant" ADD CONSTRAINT "BackofficeStaffGrant_profile_v2_check" CHECK ("profile" IN ('MANAGER','STOCKTAKER','AUDITOR','PARTNER'));
      ALTER TABLE "BackofficeStaffGrant" DROP CONSTRAINT IF EXISTS "BackofficeStaffGrant_profile_check";
    END IF;
  END $$`);
}
