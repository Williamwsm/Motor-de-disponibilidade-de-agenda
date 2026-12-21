import { beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { Db } from "../../src/db/repository";
import { insertAppointment, isOverlapViolation } from "../../src/db/repository";
import { appointments } from "../../src/db/schema";
import { createApp } from "../../src/http/app";
import { ANA, BRUNO, createTestDb, DB_SETUP_TIMEOUT } from "./test-db";

// Segunda, 2027-01-04 09:00 em São Paulo. Quinta 2027-01-14: Ana 08–12 (30 min), Bruno 13–20 (45 min).
const NOW = new Date("2027-01-04T12:00:00Z");
let db: Db;
let app: ReturnType<typeof createApp>;

beforeAll(async () => {
  db = await createTestDb();
  app = createApp({ db, now: () => NOW });
}, DB_SETUP_TIMEOUT);

let n = 0;
const book = (professionalId: string, startsAt: string) =>
  app.request("/appointments", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ professionalId, patientName: `Paciente Fictício ${++n}`, startsAt }),
  });

const scheduledCount = async (professionalId: string) =>
  (await db.select().from(appointments).where(and(eq(appointments.professionalId, professionalId), eq(appointments.status, "SCHEDULED"))))
    .filter((a) => a.startsAt.toISOString().startsWith("2027-01-14")).length;

const statuses = (responses: Response[]) => responses.map((r) => r.status).sort();

describe("marcação dupla simultânea", () => {
  test("dois POST simultâneos no mesmo horário: exatamente um 201 e um 409", async () => {
    const responses = await Promise.all([book(ANA, "2027-01-14T09:00"), book(ANA, "2027-01-14T09:00")]);
    expect(statuses(responses)).toEqual([201, 409]);
    const conflict = responses.find((r) => r.status === 409)!;
    expect(await conflict.json()).toEqual({ error: "CONFLICT", reason: "horário já ocupado" });
    expect(await scheduledCount(ANA)).toBe(1);
  });

  test("sobreposição parcial simultânea (14:00–14:45 x 14:30–15:15): um 201 e um 409", async () => {
    const responses = await Promise.all([book(BRUNO, "2027-01-14T14:00"), book(BRUNO, "2027-01-14T14:30")]);
    expect(statuses(responses)).toEqual([201, 409]);
    expect(await scheduledCount(BRUNO)).toBe(1);
  });

  test("rajada de 10 POST simultâneos no mesmo horário: só 1 é gravado", async () => {
    const responses = await Promise.all(Array.from({ length: 10 }, () => book(ANA, "2027-01-14T10:00")));
    expect(statuses(responses)).toEqual([201, ...Array(9).fill(409)]);
    expect(await scheduledCount(ANA)).toBe(2); // 09:00 do primeiro teste + 10:00
  });

  test("o banco recusa sobreposição mesmo sem passar pelo motor (23P01)", async () => {
    const err = await insertAppointment(db, {
      professionalId: ANA, patientName: "Paciente Fictício Direto",
      startsAt: new Date("2027-01-14T09:15:00-03:00"), endsAt: new Date("2027-01-14T09:45:00-03:00"),
    }).catch((e: unknown) => e);
    expect(isOverlapViolation(err)).toBe(true);
  });

  test("cancelar libera o horário para nova marcação (WHERE status = 'SCHEDULED')", async () => {
    const [winner] = await db.select().from(appointments).where(and(
      eq(appointments.professionalId, ANA),
      eq(appointments.startsAt, new Date("2027-01-14T09:00:00-03:00")),
      eq(appointments.status, "SCHEDULED"),
    ));
    expect((await app.request(`/appointments/${winner!.id}`, { method: "DELETE" })).status).toBe(200);
    expect((await book(ANA, "2027-01-14T09:00")).status).toBe(201);
  });
});
