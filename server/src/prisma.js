import { PrismaClient } from "@prisma/client";
import {withLifecyclePrisma} from "./services/store-lifecycle-context.js";
import {withDdlLockTimeout} from "./ddl-lock-timeout.js";
const rawPrisma = globalThis.prisma || new PrismaClient();
const lifecyclePrisma = withLifecyclePrisma(rawPrisma);
// Production only: the guard needs a real database transaction per schema
// statement; test doubles of prisma keep their existing call shapes.
const ddlGuard = process.env.NODE_ENV === "production" && process.env.DDL_LOCK_GUARD !== "off";
if (ddlGuard) console.log("DDL_LOCK_GUARD active (lock_timeout 5s, retries)");
export const prisma = ddlGuard ? withDdlLockTimeout(lifecyclePrisma) : lifecyclePrisma;
if (process.env.NODE_ENV !== "production") globalThis.prisma = rawPrisma;
