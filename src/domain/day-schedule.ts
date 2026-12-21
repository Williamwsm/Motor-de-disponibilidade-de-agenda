import { eachDate, formatInZone, localToUtc, toLocalDate, weekdayOf } from "./timezone";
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
  /** Hoje: hora local de `now`; antes dela o horário já passou. */
  pastUntil?: LocalTime;
  /** Fim da antecedência mínima neste dia (de `now`, ou de 00:00, até aqui não se marca); "24:00" = até o fim do dia. */
  advanceUntil?: LocalTime;
  /** Dia em que a janela de agendamento fecha: a partir desta hora, além do horizonte. */
  notOpenFrom?: LocalTime;
}

const DAY_MS = 86_400_000;

export function describeDays(input: {
  clinic: Clinic; professional: Professional; fromDate: LocalDate; toDate: LocalDate; now: Date;
}): DaySchedule[] {
  const { clinic, professional, now } = input;
  const today = toLocalDate(now, clinic.timezone).date;
  const horizonEnd = now.getTime() + clinic.horizonDays * DAY_MS;
  const advanceEnd = now.getTime() + clinic.minAdvanceMinutes * 60_000;
  const local = (instant: number) => formatInZone(new Date(instant), clinic.timezone).slice(11, 16);
  const owned = [
    ...clinic.blocks.map((b) => ({ ...b, by: "clinic" as const })),
    ...professional.blocks.map((b) => ({ ...b, by: "professional" as const })),
  ];

  return eachDate(input.fromDate, input.toDate).map((date) => {
    const blocks = owned.filter((b) => b.from <= date && date <= b.to);
    const fullDay = blocks.find((b) => !b.start || !b.end);
    const dayStart = localToUtc(date, "00:00", clinic.timezone).getTime();
    const dayEnd = localToUtc(new Date(Date.parse(date) + DAY_MS).toISOString().slice(0, 10), "00:00", clinic.timezone).getTime();
    const period = date < today ? "past" : dayStart > horizonEnd ? "not_open" : undefined;
    // Trechos do dia sem marcação, nos mesmos cortes do motor (antecedência e horizonte medidos a partir de `now`).
    const limits = period ? {} : {
      ...(dayStart < now.getTime() && now.getTime() < dayEnd ? { pastUntil: local(now.getTime()) } : {}),
      ...(advanceEnd > dayStart && now.getTime() < dayEnd ? { advanceUntil: advanceEnd >= dayEnd ? "24:00" : local(advanceEnd) } : {}),
      ...(horizonEnd < dayEnd ? { notOpenFrom: local(horizonEnd) } : {}),
    };
    return {
      date,
      hours: professional.workingHours[weekdayOf(date)] ?? [],
      breaks: blocks.filter((b) => b.start && b.end)
        .map((b) => ({ start: b.start as LocalTime, end: b.end as LocalTime, reason: b.reason }))
        .sort((a, b) => a.start.localeCompare(b.start)),
      ...(fullDay ? { closed: { reason: fullDay.reason, by: fullDay.by } } : {}),
      ...(period ? { period } : {}),
      ...limits,
    };
  });
}
