import { PrismaClient } from "@prisma/client";
import { withDdlLockTimeout } from "../src/ddl-lock-timeout.js";

// Never hold up the payments of the stores while a new version starts.
const prisma = withDdlLockTimeout(new PrismaClient());

try {
  await prisma.$executeRawUnsafe('ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "terminalRef" TEXT');
  console.log('[startup] POS return Payment compatibility ready');
} finally {
  await prisma.$disconnect();
}
