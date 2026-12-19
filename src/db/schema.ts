import { sql } from "drizzle-orm";
import { check, date, index, integer, pgEnum, pgTable, primaryKey, smallint, text, time, timestamp, unique, uuid } from "drizzle-orm/pg-core";

export const appointmentStatus = pgEnum("appointment_status", ["SCHEDULED", "CANCELED"]);

export const clinics = pgTable("clinics", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull(),
  minAdvanceMinutes: integer("min_advance_minutes").notNull(),
  horizonDays: integer("horizon_days").notNull(),
}, (t) => [
  check("clinics_min_advance_non_negative", sql`${t.minAdvanceMinutes} >= 0`),
  check("clinics_horizon_positive", sql`${t.horizonDays} > 0`),
]);

export const professionals = pgTable("professionals", {
  id: uuid("id").primaryKey().defaultRandom(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  name: text("name").notNull(),
  specialty: text("specialty").notNull(),
  defaultDurationMinutes: integer("default_duration_minutes").notNull(),
}, (t) => [check("professionals_duration_positive", sql`${t.defaultDurationMinutes} > 0`)]);

/** Tipos de atendimento com duração própria (consulta, retorno, procedimento). */
export const services = pgTable("services", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
}, (t) => [check("services_duration_positive", sql`${t.durationMinutes} > 0`)]);

/** Quais serviços cada profissional atende. */
export const professionalServices = pgTable("professional_services", {
  professionalId: uuid("professional_id").notNull().references(() => professionals.id),
  serviceId: uuid("service_id").notNull().references(() => services.id),
}, (t) => [primaryKey({ columns: [t.professionalId, t.serviceId] })]);

/** Zero, um ou mais intervalos por dia da semana (`0` = domingo). */
export const workingHours = pgTable("working_hours", {
  id: uuid("id").primaryKey().defaultRandom(),
  professionalId: uuid("professional_id").notNull().references(() => professionals.id),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
}, (t) => [
  unique("working_hours_professional_weekday_start").on(t.professionalId, t.weekday, t.startTime),
  check("working_hours_weekday_range", sql`${t.weekday} between 0 and 6`),
  check("working_hours_start_before_end", sql`${t.startTime} < ${t.endTime}`),
]);

/** Bloqueio da clínica (feriado/recesso) ou do profissional (férias/reunião); dia inteiro se `start_time`/`end_time` nulos. */
export const blocks = pgTable("blocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  clinicId: uuid("clinic_id").references(() => clinics.id),
  professionalId: uuid("professional_id").references(() => professionals.id),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  startTime: time("start_time"),
  endTime: time("end_time"),
  reason: text("reason").notNull(),
}, (t) => [
  check("blocks_exactly_one_owner", sql`(${t.clinicId} is null) <> (${t.professionalId} is null)`),
  check("blocks_date_range", sql`${t.fromDate} <= ${t.toDate}`),
  check("blocks_time_pair", sql`(${t.startTime} is null) = (${t.endTime} is null) and (${t.startTime} is null or ${t.startTime} < ${t.endTime})`),
]);

/**
 * Marcação dupla é barrada pelo banco, não por este arquivo: o Drizzle não expressa EXCLUDE, então a constraint
 * `no_overlapping_scheduled_appointments` vive em `drizzle/0001_no_overlapping_appointments.sql`:
 *   EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status = 'SCHEDULED')
 */
export const appointments = pgTable("appointments", {
  id: uuid("id").primaryKey().defaultRandom(),
  professionalId: uuid("professional_id").notNull().references(() => professionals.id),
  patientName: text("patient_name").notNull(),
  /** Serviço marcado; nulo = duração padrão do profissional. */
  serviceId: uuid("service_id").references(() => services.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  status: appointmentStatus("status").notNull().default("SCHEDULED"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  check("appointments_ends_after_starts", sql`${t.endsAt} > ${t.startsAt}`),
  index("appointments_professional_starts_at").on(t.professionalId, t.startsAt),
]);
