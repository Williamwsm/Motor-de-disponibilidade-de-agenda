/** Data local no fuso da clínica, formato `YYYY-MM-DD`. */
export type LocalDate = string;
/** Hora local no fuso da clínica, formato `HH:mm`. */
export type LocalTime = string;

export interface TimeInterval {
  start: LocalTime;
  end: LocalTime;
}

/** Dia da semana `0` (domingo) .. `6` (sábado) -> intervalos de trabalho. Dia ausente ou `[]` = sem expediente. */
export type WorkingHours = Partial<Record<number, TimeInterval[]>>;

/** Bloqueio de dia inteiro (sem `start`/`end`) ou de trecho do dia (com `start` e `end`, aplicado a cada dia de `from` a `to`). */
export interface Block {
  from: LocalDate;
  to: LocalDate;
  start?: LocalTime;
  end?: LocalTime;
  reason: string;
}

export interface Clinic {
  id: string;
  name: string;
  /** IANA, ex.: `America/Sao_Paulo`. */
  timezone: string;
  minAdvanceMinutes: number;
  horizonDays: number;
  blocks: Block[];
}

export interface Professional {
  id: string;
  clinicId: string;
  name: string;
  specialty: string;
  defaultDurationMinutes: number;
  workingHours: WorkingHours;
  blocks: Block[];
}

export type AppointmentStatus = "SCHEDULED" | "CANCELED";

export interface Appointment {
  id: string;
  professionalId: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
}

export type SlotCheckResult = { available: true } | { available: false; reason: string };

export interface DayAvailability {
  date: LocalDate;
  /** Inícios dos slots livres em ISO 8601 com offset do fuso da clínica. */
  slots: string[];
  /** Horários da mesma grade já tomados por consulta marcada. Ausente quando não há nenhum. */
  occupied?: string[];
  /** Presente quando o dia inteiro está indisponível (bloqueio ou sem expediente). */
  reason?: string;
}
