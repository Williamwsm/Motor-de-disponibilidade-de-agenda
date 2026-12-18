import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Db } from "../../src/db/repository";
import { seed } from "../../src/db/seed";

/** Postgres em memória (PGlite/WASM) com as migrations reais e o seed fictício — sem Docker. */
export async function createTestDb(): Promise<Db> {
  const db = drizzle(new PGlite({ extensions: { btree_gist } }));
  await migrate(db, { migrationsFolder: `${import.meta.dir}/../../drizzle` });
  await seed(db);
  return db;
}

// IDs fixos do seed (src/db/seed.ts).
export const ANA = "00000000-0000-4000-8000-0000000000a1";
export const BRUNO = "00000000-0000-4000-8000-0000000000b1";
