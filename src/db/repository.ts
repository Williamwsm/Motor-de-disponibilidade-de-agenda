import { and, eq, gt, lt, or } from "drizzle-orm";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import type { Appointment, Block, Clinic, Professional, WorkingHours } from "../domain/types";
import { appointments, blocks, clinics, professionals, services, workingHours } from "./schema";

/** Qualquer banco Drizzle/Postgres (postgres.js em produção, PGlite nos testes). */
export type Db = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;

const hhmm = (t: string) => t.slice(0, 5); // coluna `time` vem como "HH:mm:ss"

/** Clínica + profissional já no formato do domínio, ou `null` se o profissional não existe. */
export async function loadContext(db: Db, professionalId: string): Promise<{ clinic: Clinic; professional: Professional } | null> {
  const [row] = await db
    .select({ p: professionals, c: clinics })
    .from(professionals)
    .innerJoin(clinics, eq(clinics.id, professionals.clinicId))
    .where(eq(professionals.id, professionalId));
  if (!row) return null;

  const [hours, blockRows] = await Promise.all([
    db.select().from(workingHours).where(eq(workingHours.professionalId, professionalId)),
    db.select().from(blocks).where(or(eq(blocks.clinicId, row.c.id), eq(blocks.professionalId, professionalId))),
  ]);

  const toBlock = (b: typeof blockRows[number]): Block => ({
    from: b.fromDate, to: b.toDate, reason: b.reason,
    ...(b.startTime && b.endTime ? { start: hhmm(b.startTime), end: hhmm(b.endTime) } : {}),
  });
  const schedule: WorkingHours = {};
  for (const h of hours) (schedule[h.weekday] ??= []).push({ start: hhmm(h.startTime), end: hhmm(h.endTime) });

  return {
    clinic: { ...row.c, blocks: blockRows.filter((b) => b.clinicId).map(toBlock) },
    professional: { ...row.p, workingHours: schedule, blocks: blockRows.filter((b) => b.professionalId).map(toBlock) },
  };
}

/** Duração do serviço, ou a padrão do profissional se `serviceId` não veio; `null` se o serviço não existe. */
export async function resolveDuration(db: Db, serviceId: string | undefined, professional: Professional): Promise<number | null> {
  if (!serviceId) return professional.defaultDurationMinutes;
  const [row] = await db.select({ d: services.durationMinutes }).from(services).where(eq(services.id, serviceId));
  return row?.d ?? null;
}

/** Consultas SCHEDULED do profissional que tocam o intervalo [from, to). */
export async function loadScheduledAppointments(db: Db, professionalId: string, from: Date, to: Date): Promise<Appointment[]> {
  return db.select().from(appointments).where(and(
    eq(appointments.professionalId, professionalId),
    eq(appointments.status, "SCHEDULED"),
    lt(appointments.startsAt, to),
    gt(appointments.endsAt, from),
  ));
}

/** `23P01` (exclusion_violation): outra consulta SCHEDULED sobreposta foi gravada no meio do caminho. */
export function isOverlapViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === "23P01" || e?.cause?.code === "23P01"; // drizzle embrulha o erro do driver em `cause`
}

export async function insertAppointment(db: Db, data: { professionalId: string; patientName: string; startsAt: Date; endsAt: Date }) {
  const [row] = await db.insert(appointments).values(data).returning();
  return row!;
}

/** Marca como CANCELED; `null` se a consulta não existe. */
export async function cancelAppointment(db: Db, id: string) {
  const [row] = await db.update(appointments).set({ status: "CANCELED" }).where(eq(appointments.id, id)).returning();
  return row ?? null;
}
