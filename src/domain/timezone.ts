import { DateTime } from "luxon";
import type { LocalDate, LocalTime } from "./types";

/**
 * Converte data + hora locais no fuso `zone` para o instante UTC correspondente.
 * Horário de verão (mesma política "compatible" do Temporal):
 * - hora inexistente (início do horário de verão) avança pelo tamanho do salto: 02:30 -> 03:30;
 * - hora ambígua (fim do horário de verão) usa a PRIMEIRA ocorrência (offset de verão).
 */
export function localToUtc(date: LocalDate, time: LocalTime, zone: string): Date {
  const dt = DateTime.fromISO(`${date}T${time}`, { zone });
  if (!dt.isValid) throw new RangeError(`data/hora/fuso inválido: ${date} ${time} ${zone} (${dt.invalidExplanation})`);
  // Luxon resolve a hora ambígua pela segunda ocorrência; se a mesma hora local existiu antes com o offset anterior, usa ela.
  const previousOffset = DateTime.fromMillis(dt.toMillis() - 86_400_000, { zone }).offset;
  if (previousOffset > dt.offset) {
    const earlier = DateTime.fromMillis(dt.toMillis() - (previousOffset - dt.offset) * 60_000, { zone });
    if (earlier.toISO({ includeOffset: false }) === dt.toISO({ includeOffset: false })) return earlier.toJSDate();
  }
  return dt.toJSDate();
}

/** Data local (`YYYY-MM-DD`) e dia da semana (`0` = domingo) de um instante no fuso `zone`. */
export function toLocalDate(instant: Date, zone: string): { date: LocalDate; weekday: number } {
  const dt = DateTime.fromJSDate(instant, { zone });
  if (!dt.isValid) throw new RangeError(`instante/fuso inválido: ${zone} (${dt.invalidExplanation})`);
  return { date: dt.toISODate()!, weekday: dt.weekday % 7 };
}

/** Formata um instante em ISO 8601 com o offset do fuso `zone`, ex.: `2027-03-10T09:00:00-03:00`. */
export function formatInZone(instant: Date, zone: string): string {
  return DateTime.fromJSDate(instant, { zone }).toISO({ suppressMilliseconds: true })!;
}

/** `true` se `YYYY-MM-DD` é uma data de calendário existente (recusa `2027-02-31`). */
export function isValidLocalDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && DateTime.fromISO(date, { zone: "UTC" }).isValid;
}

/** Dia da semana (`0` = domingo) de uma data local. */
export function weekdayOf(date: LocalDate): number {
  return DateTime.fromISO(date, { zone: "UTC" }).weekday % 7;
}

/** Lista as datas locais de `from` até `to`, inclusive. */
export function eachDate(from: LocalDate, to: LocalDate): LocalDate[] {
  const end = DateTime.fromISO(to, { zone: "UTC" });
  const dates: LocalDate[] = [];
  for (let d = DateTime.fromISO(from, { zone: "UTC" }); d <= end; d = d.plus({ days: 1 })) {
    dates.push(d.toISODate()!);
  }
  return dates;
}
