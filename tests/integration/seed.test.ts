import { describe, expect, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { asc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { seed } from "../../src/db/seed";
import { appointments, blocks } from "../../src/db/schema";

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
  });

  test("baseDate: datas andam semanas inteiras para depois da base, mantendo dia da semana e hora", async () => {
    const db = await freshDb();
    await seed(db, { baseDate: new Date("2027-06-16T15:00:00Z") }); // quarta
    const [first] = await db.select().from(appointments).orderBy(asc(appointments.startsAt));
    expect(first!.startsAt.toISOString()).toBe("2027-06-28T12:00:00.000Z"); // segunda, ao menos 1 semana após a base, 09:00 SP
    const carnaval = (await db.select().from(blocks)).find((b) => b.reason === "Carnaval")!;
    expect([carnaval.fromDate, carnaval.toDate]).toEqual(["2027-07-26", "2027-07-28"]); // seg–qua, mesmo deslocamento
  });
});
