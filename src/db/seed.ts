import type { Db } from "./repository";
import { appointments, blocks, clinics, professionals, professionalServices, services, workingHours } from "./schema";

// Dados 100% fictícios. IDs fixos + ON CONFLICT DO NOTHING tornam o seed idempotente.
const CLINIC = "00000000-0000-4000-8000-000000000001";
const ANA = "00000000-0000-4000-8000-0000000000a1";
const BRUNO = "00000000-0000-4000-8000-0000000000b1";

const CONSULTA = "00000000-0000-4000-8000-0000000000e1";
const RETORNO = "00000000-0000-4000-8000-0000000000e2";
const PROCEDIMENTO = "00000000-0000-4000-8000-0000000000e3";

const DAY_MS = 86_400_000;
/** Segunda-feira anterior à primeira semana com dados do seed (consultas a partir de 11/01/2027). */
const REFERENCE_MONDAY = Date.parse("2027-01-04T00:00:00Z");

/**
 * Sem `baseDate`: datas fixas (jan–fev/2027), determinístico para os testes.
 * Com `baseDate`: todas as datas andam um número inteiro de semanas para a primeira semana após `baseDate`,
 * preservando dia da semana e hora local (São Paulo não tem horário de verão).
 * Feriados não andam: Natal e Ano Novo ficam nas datas reais do ano de `baseDate`, e o Carnaval em 08–10/02/2027.
 */
export async function seed(db: Db, { baseDate }: { baseDate?: Date } = {}): Promise<void> {
  const shiftDays = baseDate ? Math.ceil((baseDate.getTime() - REFERENCE_MONDAY) / (7 * DAY_MS)) * 7 : 0;
  const day = (d: string) => new Date(Date.parse(d) + shiftDays * DAY_MS).toISOString().slice(0, 10);
  const holidayYear = baseDate?.getUTCFullYear() ?? 2026;
  const at = (iso: string) => new Date(Date.parse(iso) + shiftDays * DAY_MS);

  await db.transaction(async (tx) => {
    await tx.insert(clinics).values({
      id: CLINIC, name: "Clínica Exemplo Saúde", timezone: "America/Sao_Paulo", minAdvanceMinutes: 120, horizonDays: 60,
    }).onConflictDoNothing();

    await tx.insert(professionals).values([
      { id: ANA, clinicId: CLINIC, name: "Dra. Ana Fictícia", specialty: "Clínica Geral", defaultDurationMinutes: 30 },
      { id: BRUNO, clinicId: CLINIC, name: "Dr. Bruno Exemplo", specialty: "Pediatria", defaultDurationMinutes: 45 },
    ]).onConflictDoNothing();

    await tx.insert(services).values([
      { id: CONSULTA, name: "Consulta", durationMinutes: 30 },
      { id: RETORNO, name: "Retorno", durationMinutes: 15 },
      { id: PROCEDIMENTO, name: "Procedimento", durationMinutes: 60 },
    ]).onConflictDoNothing();

    // Ana atende os três; Bruno não faz procedimento.
    await tx.insert(professionalServices).values([
      { professionalId: ANA, serviceId: CONSULTA },
      { professionalId: ANA, serviceId: RETORNO },
      { professionalId: ANA, serviceId: PROCEDIMENTO },
      { professionalId: BRUNO, serviceId: CONSULTA },
      { professionalId: BRUNO, serviceId: RETORNO },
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
      { id: "00000000-0000-4000-8000-0000000000c4", clinicId: CLINIC, fromDate: `${holidayYear}-12-25`, toDate: `${holidayYear}-12-25`, reason: "Natal" },
      // Os dois 1º de janeiro: o seed pode rodar no próprio feriado ou no fim do ano.
      ...[holidayYear, holidayYear + 1].map((year, i) => ({
        id: `00000000-0000-4000-8000-0000000000c${5 + i}`, clinicId: CLINIC, fromDate: `${year}-01-01`, toDate: `${year}-01-01`, reason: "Ano Novo",
      })),
      { id: "00000000-0000-4000-8000-0000000000c2", professionalId: ANA, fromDate: day("2027-01-13"), toDate: day("2027-01-13"), startTime: "14:00", endTime: "16:00", reason: "Reunião" },
      { id: "00000000-0000-4000-8000-0000000000c3", professionalId: BRUNO, fromDate: day("2027-01-25"), toDate: day("2027-01-29"), reason: "Congresso" },
    ]).onConflictDoNothing();

    // Instantes em UTC (-03:00 = horário de São Paulo).
    await tx.insert(appointments).values([
      { id: "00000000-0000-4000-8000-0000000000d1", professionalId: ANA, patientName: "Paciente Fictício 1", startsAt: at("2027-01-11T09:00:00-03:00"), endsAt: at("2027-01-11T09:30:00-03:00") },
      { id: "00000000-0000-4000-8000-0000000000d2", professionalId: ANA, patientName: "Paciente Fictício 2", startsAt: at("2027-01-11T10:00:00-03:00"), endsAt: at("2027-01-11T10:30:00-03:00") },
      { id: "00000000-0000-4000-8000-0000000000d3", professionalId: ANA, patientName: "Paciente Fictício 3", startsAt: at("2027-01-12T08:00:00-03:00"), endsAt: at("2027-01-12T08:30:00-03:00"), status: "CANCELED" },
      { id: "00000000-0000-4000-8000-0000000000d4", professionalId: BRUNO, patientName: "Paciente Fictício 4", startsAt: at("2027-01-12T14:00:00-03:00"), endsAt: at("2027-01-12T14:45:00-03:00") },
    ]).onConflictDoNothing();
  });
}

if (import.meta.main) {
  const { db, client } = await import("./index");
  // `bun run db:seed -- --relative`: datas a partir da próxima semana (para testar via curl com o relógio real).
  await seed(db, process.argv.includes("--relative") ? { baseDate: new Date() } : {});
  await client.end();
  console.log("seed concluído (dados fictícios)");
}
