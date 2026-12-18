import { Hono } from "hono";
import { checkSlotAvailability, REASONS } from "../../domain/availability-engine";
import { formatInZone, localToUtc } from "../../domain/timezone";
import {
  cancelAppointment, insertAppointment, isOverlapViolation, loadContext, loadScheduledAppointments, resolveDuration, SERVICE_REASONS,
} from "../../db/repository";
import { createAppointmentBody, describeIssues, uuidParam } from "../schemas";
import type { Deps } from "../app";

const MINUTE = 60_000;
const DAY_MS = 86_400_000;
const HAS_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;

export function appointmentsRoutes({ db, now }: Deps) {
  return new Hono()
    .post("/", async (c) => {
      const body = createAppointmentBody.safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(body.error) }, 400);
      const { professionalId, patientName, startsAt: rawStart, serviceId } = body.data;

      const ctx = await loadContext(db, professionalId);
      if (!ctx) return c.json({ error: "NOT_FOUND", reason: "profissional não encontrado" }, 404);
      const zone = ctx.clinic.timezone;
      const durationMinutes = await resolveDuration(db, serviceId, ctx.professional);
      if (durationMinutes === "not_found") return c.json({ error: "NOT_FOUND", reason: SERVICE_REASONS.not_found }, 404);
      if (durationMinutes === "not_offered") return c.json({ error: "SLOT_NOT_ALLOWED", reason: SERVICE_REASONS.not_offered }, 422);

      // Sem offset = hora local da clínica.
      const [datePart, timePart] = rawStart.split("T") as [string, string];
      const startAt = HAS_OFFSET.test(rawStart) ? new Date(rawStart) : localToUtc(datePart, timePart, zone);
      const endAt = new Date(startAt.getTime() + durationMinutes * MINUTE);

      const appointments = await loadScheduledAppointments(
        db, professionalId, new Date(startAt.getTime() - DAY_MS), new Date(endAt.getTime() + DAY_MS),
      );
      const result = checkSlotAvailability({ ...ctx, appointments, startAt, durationMinutes, now: now() });
      if (!result.available) {
        return result.reason === REASONS.occupied
          ? c.json({ error: "CONFLICT", reason: result.reason }, 409)
          : c.json({ error: "SLOT_NOT_ALLOWED", reason: result.reason }, 422);
      }

      // A checagem acima dá o motivo detalhado; a EXCLUDE constraint garante a corrida entre check e insert.
      const row = await insertAppointment(db, { professionalId, patientName, startsAt: startAt, endsAt: endAt, serviceId }).catch((err) => {
        if (isOverlapViolation(err)) return null;
        throw err;
      });
      if (!row) return c.json({ error: "CONFLICT", reason: REASONS.occupied }, 409);
      return c.json({
        id: row.id, professionalId, patientName, status: row.status, ...(row.serviceId ? { serviceId: row.serviceId } : {}),
        startsAt: formatInZone(row.startsAt, zone), endsAt: formatInZone(row.endsAt, zone),
      }, 201);
    })
    .delete("/:id", async (c) => {
      const id = uuidParam.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(id.error) }, 400);
      const row = await cancelAppointment(db, id.data);
      if (!row) return c.json({ error: "NOT_FOUND", reason: "consulta não encontrada" }, 404);
      return c.json({ id: row.id, status: row.status });
    });
}
