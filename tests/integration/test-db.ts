import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import type { Db } from "../../src/db/repository";
import { seed } from "../../src/db/seed";

// Subir o PGlite com as migrations passa dos 5 s padrão do Bun em máquina carregada.
export const DB_SETUP_TIMEOUT = 30_000;

const migrationsFolder = `${import.meta.dir}/../../drizzle`;

/**
 * Banco de teste com as migrations reais e o seed fictício.
 * Padrão: Postgres em memória (PGlite/WASM), sem Docker.
 * Com `TEST_DATABASE_URL`: Postgres real via postgres.js, com pool de conexões paralelas de verdade.
 * ATENÇÃO: nesse modo as tabelas do banco apontado são esvaziadas (TRUNCATE); use um banco só de testes.
 */
export async function createTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const db = drizzlePglite(new PGlite({ extensions: { btree_gist } }));
    await migratePglite(db, { migrationsFolder });
    await seed(db);
    return db;
  }

  // idle_timeout: libera as conexões ao fim dos testes para o processo encerrar.
  const db = drizzlePostgres(postgres(url, { max: 10, idle_timeout: 1, onnotice: () => {} }));
  await migratePostgres(db, { migrationsFolder });
  await db.execute(sql`TRUNCATE appointments, professional_services, blocks, working_hours, services, professionals, clinics CASCADE`);
  await seed(db);
  return db;
}

// IDs fixos do seed (src/db/seed.ts).
export const ANA = "00000000-0000-4000-8000-0000000000a1";
export const BRUNO = "00000000-0000-4000-8000-0000000000b1";
