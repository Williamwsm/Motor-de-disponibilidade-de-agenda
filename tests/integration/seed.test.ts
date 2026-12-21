import { describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { asc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { seed } from "../../src/db/seed";
import { appointments, blocks } from "../../src/db/schema";
import { DB_SETUP_TIMEOUT } from "./test-db";

const freshDb = async () => {
  const db = drizzle(new PGlite({ extensions: { btree_gist } }));
  await migrate(db, { migrationsFolder: `${import.meta.dir}/../../drizzle` });
  return db;
};

describe("seed", () => {
  test("padrão: datas fixas (determinístico)", async () => {
    const db = await freshDb();
    await seed(db);
    const [first] = await db.select().from(appointments).orderBy(asc(appointments.startsAt));
    expect(first!.startsAt.toISOString()).toBe("2027-01-11T12:00:00.000Z"); // 09:00 SP
  }, DB_SETUP_TIMEOUT);

  test("baseDate: datas andam semanas inteiras para depois da base, mantendo dia da semana e hora", async () => {
    const db = await freshDb();
    await seed(db, { baseDate: new Date("2027-06-16T15:00:00Z") }); // quarta
    const [first] = await db.select().from(appointments).orderBy(asc(appointments.startsAt));
    expect(first!.startsAt.toISOString()).toBe("2027-06-28T12:00:00.000Z"); // segunda, ao menos 1 semana após a base, 09:00 SP
    const carnaval = (await db.select().from(blocks)).find((b) => b.reason === "Carnaval")!;
    expect([carnaval.fromDate, carnaval.toDate]).toEqual(["2027-02-08", "2027-02-10"]); // feriado: data real, não anda
  }, DB_SETUP_TIMEOUT);

  test("Natal e Ano Novo ficam nas datas reais, com ou sem baseDate", async () => {
    const holidays = async (options?: { baseDate: Date }) => {
      const db = await freshDb();
      await seed(db, options);
      const rows = await db.select().from(blocks);
      return rows.filter((b) => ["Natal", "Ano Novo"].includes(b.reason)).map((b) => `${b.fromDate} ${b.reason}`).sort();
    };
    expect(await holidays()).toEqual(["2026-01-01 Ano Novo", "2026-12-25 Natal", "2027-01-01 Ano Novo"]);
    expect(await holidays({ baseDate: new Date("2028-12-20T15:00:00Z") })).toEqual(["2028-01-01 Ano Novo", "2028-12-25 Natal", "2029-01-01 Ano Novo"]);
  }, DB_SETUP_TIMEOUT);
});
