CREATE TABLE IF NOT EXISTS "ManagementExpenseCategory" (
      "id" TEXT NOT NULL,
      "companyId" TEXT NOT NULL,
      "description" TEXT NOT NULL,
      "active" BOOLEAN NOT NULL DEFAULT true,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "ManagementExpenseCategory_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "ManagementExpenseCategory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );

CREATE UNIQUE INDEX IF NOT EXISTS "ManagementExpenseCategory_company_description_key" ON "ManagementExpenseCategory"("companyId",LOWER("description"));

CREATE INDEX IF NOT EXISTS "ManagementExpenseCategory_company_idx" ON "ManagementExpenseCategory"("companyId","active");

ALTER TABLE "StoreTransaction" ADD COLUMN IF NOT EXISTS "expenseCategoryId" TEXT;

CREATE INDEX IF NOT EXISTS "StoreTransaction_expense_category_idx" ON "StoreTransaction"("companyId","expenseCategoryId","occurredAt" DESC);

INSERT INTO "ManagementExpenseCategory" ("id", "companyId", "description")
SELECT 'standard-expense:' || company."id" || ':' || defaults.code, company."id", defaults.label
FROM "Company" company
CROSS JOIN (VALUES
  ('1', 'Καθαρισμός & υγιεινή'),
  ('2', 'Αναλώσιμα καταστήματος'),
  ('3', 'Συσκευασίες & αναλώσιμα καφέ'),
  ('4', 'Επισκευές & συντήρηση'),
  ('5', 'Αγορά εξοπλισμού'),
  ('6', 'Μεταφορικά & courier'),
  ('7', 'Προμήθειες τραπεζών & POS'),
  ('8', 'Προμήθειες πλατφορμών delivery'),
  ('9', 'Συνδρομές & λογισμικό'),
  ('10', 'Λογιστής & εξωτερικές υπηρεσίες'),
  ('11', 'Ασφάλιση & φύλαξη'),
  ('12', 'Διαφήμιση & έντυπα'),
  ('13', 'Άλλο έξοδο')
) AS defaults(code, label)
ON CONFLICT DO NOTHING;
