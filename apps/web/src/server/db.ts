import "server-only";
import { createDb, type Db } from "@viralforge/db";
import { env } from "./env";

const g = globalThis as unknown as { __vfDb?: Db };
/** One pool per server process (survives Next.js dev reloads). */
export const db: Db = (g.__vfDb ??= createDb(env.DATABASE_URL).db);
