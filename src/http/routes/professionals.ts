import { Hono, type Context } from "hono";
import { getAvailableSlots } from "../../domain/availability-engine";
import { describeDays } from "../../domain/day-schedule";
import { formatInZone, localToUtc } from "../../domain/timezone";
import {
  listProfessionals, listScheduledAppointments, loadContext, loadScheduledAppointments, resolveDuration, SERVICE_REASONS,
} from "../../db/repository";
import { availabilityQuery, describeIssues, uuidParam } from "../schemas";
import type { Deps } from "../app";

const DAY_MS = 86_400_000;

export function professionalsRoutes({ db, now }: Deps) {
  /** Valida `:id` e `from`/`to`, carrega o profissional e o intervalo UTC dos dias pedidos; ou devolve a resposta de erro. */
  async function load(c: Context) {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(id.error) }, 400);
    const query = availabilityQuery.safeParse(c.req.query());
    if (!query.success) return c.json({ error: "VALIDATION_ERROR", reason: describeIssues(query.error) }, 400);
    const ctx = await loadContext(db, id.data);
    if (!ctx) return c.json({ error: "NOT_FOUND", reason: "profissional não encontrado" }, 404);
    const { from, to } = query.data;
    const zone = ctx.clinic.timezone;
    const range = [localToUtc(from, "00:00", zone), new Date(localToUtc(to, "00:00", zone).getTime() + DAY_MS)] as const;
    return { id: id.data, query: query.data, ctx, zone, range };
  }

  return new Hono()
    .get("/", async (c) => c.json(await listProfessionals(db)))
    .get("/:id/availability", async (c) => {
      const r = await load(c);
      if (r instanceof Response) return r;
      const { id, query: { from, to, serviceId }, ctx, zone, range } = r;
      const durationMinutes = await resolveDuration(db, serviceId, ctx.professional);
      if (durationMinutes === "not_found") return c.json({ error: "NOT_FOUND", reason: SERVICE_REASONS.not_found }, 404);
      if (durationMinutes === "not_offered") return c.json({ error: "SLOT_NOT_ALLOWED", reason: SERVICE_REASONS.not_offered }, 422);

      const appointments = await loadScheduledAppointments(db, id, ...range);
      const days = getAvailableSlots({ ...ctx, appointments, fromDate: from, toDate: to, durationMinutes, now: now() });
      return c.json({ professionalId: id, timezone: zone, durationMinutes, days });
    })
    .get("/:id/appointments", async (c) => {
      const r = await load(c);
      if (r instanceof Response) return r;
      const rows = await listScheduledAppointments(db, r.id, ...r.range);
      return c.json(rows.map((a) => ({ ...a, startsAt: formatInZone(a.startsAt, r.zone), endsAt: formatInZone(a.endsAt, r.zone) })));
    })
    .get("/:id/schedule", async (c) => {
      const r = await load(c);
      if (r instanceof Response) return r;
      const days = describeDays({ ...r.ctx, fromDate: r.query.from, toDate: r.query.to, now: now() });
      return c.json({ professionalId: r.id, timezone: r.zone, days });
    });
}
