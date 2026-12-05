CREATE TABLE "CashPaperPosSubmission" (
    "id" TEXT PRIMARY KEY,
    "companyId" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "generation" TEXT NOT NULL,
    "cashDay" DATE NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE ("companyId", "storeId", "generation", "cashDay")
);

CREATE TABLE "CashPaperPosPhoto" (
    "id" TEXT PRIMARY KEY,
    "submissionId" TEXT NOT NULL REFERENCES "CashPaperPosSubmission" ("id") ON DELETE CASCADE,
    "position" INTEGER NOT NULL CHECK ("position" BETWEEN 1 AND 5),
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL CHECK ("mimeType" IN ('image/jpeg', 'image/png', 'image/webp')),
    "checksum" TEXT NOT NULL CHECK ("checksum" ~ '^[0-9a-f]{64}$'),
    "data" BYTEA NOT NULL CHECK (octet_length("data") BETWEEN 1 AND 3145728),
    UNIQUE ("submissionId", "position"),
    UNIQUE ("submissionId", "checksum")
);
