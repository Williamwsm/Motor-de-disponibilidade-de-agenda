import { eachDate, formatInZone, localToUtc, toLocalDate, weekdayOf } from "./timezone";
import type {
  Appointment,
  Block,
  Clinic,
  DayAvailability,
  LocalDate,
  Professional,
  SlotCheckResult,
} from "./types";

// Motor puro: sem HTTP, sem banco, sem relógio real — `now` sempre injetado.

export const REASONS = {
  minAdvance: "antecedência mínima não atingida",
  horizon: "fora do horizonte de agendamento",
  outsideWorkingHours: "fora do horário de atendimento",
  occupied: "horário já ocupado",
  dateBlocked: (reason: string) => `data indisponível: ${reason}`,
  timeBlocked: (reason: string) => `horário indisponível: ${reason}`,
} as const;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface EngineInput {
  clinic: Clinic;
  professional: Professional;
  appointments: Appointment[];
  durationMinutes?: number;
  now: Date;
}

export interface CheckSlotInput extends EngineInput {
  startAt: Date;
}

export interface GetSlotsInput extends EngineInput {
  fromDate: LocalDate;
  toDate: LocalDate;
}

const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && bStart < aEnd;

function resolveDuration(input: EngineInput): number {
  const duration = input.durationMinutes ?? input.professional.defaultDurationMinutes;
  if (!Number.isInteger(duration) || duration <= 0) throw new RangeError(`duração inválida: ${duration}`);
  return duration;
}

function blocksOn(clinic: Clinic, professional: Professional, date: LocalDate): Block[] {
  return [...clinic.blocks, ...professional.blocks].filter((b) => b.from <= date && date <= b.to);
}

/** Motivo do dia inteiro estar indisponível, ou `undefined` se há expediente. */
function dayUnavailableReason(clinic: Clinic, professional: Professional, date: LocalDate): string | undefined {
  const fullDay = blocksOn(clinic, professional, date).find((b) => !b.start || !b.end);
  if (fullDay) return REASONS.dateBlocked(fullDay.reason);
  if (!professional.workingHours[weekdayOf(date)]?.length) return REASONS.outsideWorkingHours;
  return undefined;
}

export function checkSlotAvailability(input: CheckSlotInput): SlotCheckResult {
  const { clinic, professional, appointments, startAt, now } = input;
  const zone = clinic.timezone;
  const start = startAt.getTime();
  const end = start + resolveDuration(input) * MINUTE;

  if (start < now.getTime() + clinic.minAdvanceMinutes * MINUTE) return { available: false, reason: REASONS.minAdvance };
  if (start > now.getTime() + clinic.horizonDays * DAY) return { available: false, reason: REASONS.horizon };

  const { date, weekday } = toLocalDate(startAt, zone);
  const dayReason = dayUnavailableReason(clinic, professional, date);
  if (dayReason) return { available: false, reason: dayReason };

  const fitsInterval = (professional.workingHours[weekday] ?? []).some(
    (i) => localToUtc(date, i.start, zone).getTime() <= start && end <= localToUtc(date, i.end, zone).getTime(),
  );
  if (!fitsInterval) return { available: false, reason: REASONS.outsideWorkingHours };

  const partialBlock = blocksOn(clinic, professional, date).find(
    (b) => overlaps(start, end, localToUtc(date, b.start!, zone).getTime(), localToUtc(date, b.end!, zone).getTime()),
  );
  if (partialBlock) return { available: false, reason: REASONS.timeBlocked(partialBlock.reason) };

  const taken = appointments.some(
    (a) => a.status === "SCHEDULED" && overlaps(start, end, a.startsAt.getTime(), a.endsAt.getTime()),
  );
  if (taken) return { available: false, reason: REASONS.occupied };

  return { available: true };
}

/** Slots livres (e os ocupados por consulta) por dia local (fuso da clínica), em passos de `duração` a partir do início de cada intervalo. */
export function getAvailableSlots(input: GetSlotsInput): DayAvailability[] {
  const { clinic, professional, fromDate, toDate } = input;
  const zone = clinic.timezone;
  const duration = resolveDuration(input);

  return eachDate(fromDate, toDate).map((date) => {
    const reason = dayUnavailableReason(clinic, professional, date);
    if (reason) return { date, slots: [], reason };

    const slots: string[] = [];
    const occupied: string[] = [];
    for (const interval of professional.workingHours[weekdayOf(date)] ?? []) {
      const intervalEnd = localToUtc(date, interval.end, zone).getTime();
      for (let t = localToUtc(date, interval.start, zone).getTime(); t + duration * MINUTE <= intervalEnd; t += duration * MINUTE) {
        const startAt = new Date(t);
        const check = checkSlotAvailability({ ...input, startAt, durationMinutes: duration });
        if (check.available) slots.push(formatInZone(startAt, zone));
        else if (check.reason === REASONS.occupied) occupied.push(formatInZone(startAt, zone));
      }
    }
    return { date, slots, ...(occupied.length ? { occupied } : {}) };
  });
}
