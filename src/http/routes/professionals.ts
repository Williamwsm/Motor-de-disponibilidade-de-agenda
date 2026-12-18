import { Hono } from "hono";
import { getAvailableSlots } from "../../domain/availability-engine";
import { localToUtc } from "../../domain/timezone";
import { loadContext, loadScheduledAppointments, resolveDuration } from "../../db/repository";
import { availabilityQuery, describeIssues, uuidParam } from "../schemas";
import type { Deps } from "../app";

const DAY_MS = 86_400_000;

export function professionalsRoutes({ db, now }: Deps) {
  return new Hono().get("/:id/availability", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(id.error) }, 400);
    const query = availabilityQuery.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(query.error) }, 400);

    const ctx = await loadContext(db, id.data);
    if (!ctx) return c.json({ error: "NOT_FOUND", reason: "profissional não encontrado" }, 404);

    const { from, to, serviceId } = query.data;
    const durationMinutes = await resolveDuration(db, serviceId, ctx.professional);
    if (durationMinutes === null) return c.json({ error: "NOT_FOUND", reason: "serviço não encontrado" }, 404);

    const zone = ctx.clinic.timezone;
    const appointments = await loadScheduledAppointments(
      db, id.data, localToUtc(from, "00:00", zone), new Date(localToUtc(to, "00:00", zone).getTime() + DAY_MS),
    );
    const days = getAvailableSlots({ ...ctx, appointments, fromDate: from, toDate: to, durationMinutes, now: now() });
    return c.json({ professionalId: id.data, timezone: zone, durationMinutes, days });
  });
}
