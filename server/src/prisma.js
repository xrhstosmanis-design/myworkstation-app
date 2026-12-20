import { PrismaClient } from "@prisma/client";
import {withLifecyclePrisma} from "./services/store-lifecycle-context.js";
import {withDdlLockTimeout} from "./ddl-lock-timeout.js";
const rawPrisma = globalThis.prisma || new PrismaClient();
export const prisma = withDdlLockTimeout(withLifecyclePrisma(rawPrisma));
if (process.env.NODE_ENV !== "production") globalThis.prisma = rawPrisma;
