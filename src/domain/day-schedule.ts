import { eachDate, localToUtc, toLocalDate, weekdayOf } from "./timezone";
import type { Clinic, LocalDate, LocalTime, Professional, TimeInterval } from "./types";

// Função pura (como o motor): descreve a estrutura de cada dia para a linha do tempo, sem decidir vaga.

export interface DaySchedule {
  date: LocalDate;
  /** Expediente do profissional no dia; `[]` = sem expediente. */
  hours: TimeInterval[];
  /** Bloqueios de trecho do dia (ex.: Reunião), com o motivo. */
  breaks: (TimeInterval & { reason: string })[];
  /** Bloqueio de dia inteiro e de quem é (o da clínica vence, como no motor). */
  closed?: { reason: string; by: "clinic" | "professional" };
  /** Dia inteiro antes de hoje, ou que começa depois do horizonte de agendamento. */
  period?: "past" | "not_open";
}

const DAY_MS = 86_400_000;

export function describeDays(input: {
  clinic: Clinic; professional: Professional; fromDate: LocalDate; toDate: LocalDate; now: Date;
}): DaySchedule[] {
  const { clinic, professional, now } = input;
  const today = toLocalDate(now, clinic.timezone).date;
  const horizonEnd = now.getTime() + clinic.horizonDays * DAY_MS;
  const owned = [
    ...clinic.blocks.map((b) => ({ ...b, by: "clinic" as const })),
    ...professional.blocks.map((b) => ({ ...b, by: "professional" as const })),
  ];

  return eachDate(input.fromDate, input.toDate).map((date) => {
    const blocks = owned.filter((b) => b.from <= date && date <= b.to);
    const fullDay = blocks.find((b) => !b.start || !b.end);
    const period = date < today ? "past" : localToUtc(date, "00:00", clinic.timezone).getTime() > horizonEnd ? "not_open" : undefined;
    return {
      date,
      hours: professional.workingHours[weekdayOf(date)] ?? [],
      breaks: blocks.filter((b) => b.start && b.end)
        .map((b) => ({ start: b.start as LocalTime, end: b.end as LocalTime, reason: b.reason }))
        .sort((a, b) => a.start.localeCompare(b.start)),
      ...(fullDay ? { closed: { reason: fullDay.reason, by: fullDay.by } } : {}),
      ...(period ? { period } : {}),
    };
  });
}
