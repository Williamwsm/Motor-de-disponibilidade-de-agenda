import { z } from "zod";
import { isValidLocalDate } from "../domain/timezone";

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use o formato YYYY-MM-DD").refine(isValidLocalDate, "data inexistente no calendário");

export const MAX_RANGE_DAYS = 31;

const serviceId = z.uuid("serviceId inválido (esperado UUID)").optional();

export const availabilityQuery = z
  .object({ from: localDate, to: localDate, serviceId })
  .refine((q) => q.from <= q.to, { message: "'from' deve ser menor ou igual a 'to'", path: ["from"] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < MAX_RANGE_DAYS, {
    message: `intervalo máximo de ${MAX_RANGE_DAYS} dias`, path: ["to"],
  });

export const uuidParam = z.uuid("id inválido (esperado UUID)");

/** `startsAt` com offset (`2027-01-11T11:00:00-03:00`) ou hora local da clínica sem offset (`2027-01-11T11:00`). */
export const createAppointmentBody = z.object({
  professionalId: z.uuid("professionalId inválido (esperado UUID)"),
  patientName: z.string().trim().min(1, "patientName obrigatório").max(200),
  startsAt: z.iso.datetime({ offset: true, local: true, message: "startsAt deve ser data/hora ISO 8601" }),
  serviceId,
});

/** Junta as mensagens do Zod num motivo legível. */
export const describeIssues = (error: z.ZodError) =>
  error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
