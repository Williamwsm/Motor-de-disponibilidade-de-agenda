import type { Db } from "./repository";
import { appointments, blocks, clinics, professionals, services, workingHours } from "./schema";

// Dados 100% fictícios. IDs fixos + ON CONFLICT DO NOTHING tornam o seed idempotente.
const CLINIC = "00000000-0000-4000-8000-000000000001";
const ANA = "00000000-0000-4000-8000-0000000000a1";
const BRUNO = "00000000-0000-4000-8000-0000000000b1";

export async function seed(db: Db): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.insert(clinics).values({
      id: CLINIC, name: "Clínica Exemplo Saúde", timezone: "America/Sao_Paulo", minAdvanceMinutes: 120, horizonDays: 60,
    }).onConflictDoNothing();

    await tx.insert(professionals).values([
      { id: ANA, clinicId: CLINIC, name: "Dra. Ana Fictícia", specialty: "Clínica Geral", defaultDurationMinutes: 30 },
      { id: BRUNO, clinicId: CLINIC, name: "Dr. Bruno Exemplo", specialty: "Pediatria", defaultDurationMinutes: 45 },
    ]).onConflictDoNothing();

    await tx.insert(services).values([
      { id: "00000000-0000-4000-8000-0000000000e1", name: "Consulta", durationMinutes: 30 },
      { id: "00000000-0000-4000-8000-0000000000e2", name: "Retorno", durationMinutes: 15 },
      { id: "00000000-0000-4000-8000-0000000000e3", name: "Procedimento", durationMinutes: 60 },
    ]).onConflictDoNothing();

    const weekdays = [1, 2, 3, 4, 5];
    await tx.insert(workingHours).values([
      // Ana: seg–sex, manhã e tarde.
      ...weekdays.flatMap((weekday) => [
        { professionalId: ANA, weekday, startTime: "08:00", endTime: "12:00" },
        { professionalId: ANA, weekday, startTime: "14:00", endTime: "18:00" },
      ]),
      // Bruno: ter e qui à tarde/noite, sáb de manhã.
      { professionalId: BRUNO, weekday: 2, startTime: "13:00", endTime: "20:00" },
      { professionalId: BRUNO, weekday: 4, startTime: "13:00", endTime: "20:00" },
      { professionalId: BRUNO, weekday: 6, startTime: "08:00", endTime: "12:00" },
    ]).onConflictDoNothing();

    await tx.insert(blocks).values([
      { id: "00000000-0000-4000-8000-0000000000c1", clinicId: CLINIC, fromDate: "2027-02-08", toDate: "2027-02-10", reason: "Carnaval" },
      { id: "00000000-0000-4000-8000-0000000000c2", professionalId: ANA, fromDate: "2027-01-13", toDate: "2027-01-13", startTime: "14:00", endTime: "16:00", reason: "Reunião" },
      { id: "00000000-0000-4000-8000-0000000000c3", professionalId: BRUNO, fromDate: "2027-01-25", toDate: "2027-01-29", reason: "Congresso" },
    ]).onConflictDoNothing();

    // Instantes em UTC (-03:00 = horário de São Paulo).
    await tx.insert(appointments).values([
      { id: "00000000-0000-4000-8000-0000000000d1", professionalId: ANA, patientName: "Paciente Fictício 1", startsAt: new Date("2027-01-11T09:00:00-03:00"), endsAt: new Date("2027-01-11T09:30:00-03:00") },
      { id: "00000000-0000-4000-8000-0000000000d2", professionalId: ANA, patientName: "Paciente Fictício 2", startsAt: new Date("2027-01-11T10:00:00-03:00"), endsAt: new Date("2027-01-11T10:30:00-03:00") },
      { id: "00000000-0000-4000-8000-0000000000d3", professionalId: ANA, patientName: "Paciente Fictício 3", startsAt: new Date("2027-01-12T08:00:00-03:00"), endsAt: new Date("2027-01-12T08:30:00-03:00"), status: "CANCELED" },
      { id: "00000000-0000-4000-8000-0000000000d4", professionalId: BRUNO, patientName: "Paciente Fictício 4", startsAt: new Date("2027-01-12T14:00:00-03:00"), endsAt: new Date("2027-01-12T14:45:00-03:00") },
    ]).onConflictDoNothing();
  });
}

if (import.meta.main) {
  const { db, client } = await import("./index");
  await seed(db);
  await client.end();
  console.log("seed concluído (dados fictícios)");
}
