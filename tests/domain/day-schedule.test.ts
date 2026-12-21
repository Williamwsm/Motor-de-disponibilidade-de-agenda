import { describe, expect, test } from "bun:test";
import { describeDays } from "../../src/domain/day-schedule";
import type { Clinic, Professional } from "../../src/domain/types";

// Dados 100% fictícios.
const clinic: Clinic = {
  id: "clinica-ficticia", name: "Clínica Exemplo Fictícia", timezone: "America/Sao_Paulo",
  minAdvanceMinutes: 120, horizonDays: 10,
  blocks: [{ from: "2027-03-12", to: "2027-03-12", reason: "Feriado fictício" }],
};
const professional: Professional = {
  id: "prof-ficticio", clinicId: clinic.id, name: "Dra. Exemplo Fictícia", specialty: "Clínica Geral", defaultDurationMinutes: 30,
  workingHours: { 3: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }], 5: [{ start: "08:00", end: "12:00" }] },
  blocks: [
    { from: "2027-03-10", to: "2027-03-10", start: "16:00", end: "17:00", reason: "Reunião" },
    { from: "2027-03-10", to: "2027-03-10", start: "08:00", end: "09:00", reason: "Estudo de caso" },
    { from: "2027-03-12", to: "2027-03-19", reason: "Congresso" },
  ],
};
// Terça, 2027-03-09 10:00 em São Paulo.
const now = new Date("2027-03-09T13:00:00Z");
const days = (fromDate: string, toDate = fromDate) => describeDays({ clinic, professional, fromDate, toDate, now });

describe("describeDays (estrutura do dia para a linha do tempo)", () => {
  test("expediente do dia e pausas nomeadas em ordem", () => {
    expect(days("2027-03-10")).toEqual([{
      date: "2027-03-10",
      hours: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }],
      breaks: [{ start: "08:00", end: "09:00", reason: "Estudo de caso" }, { start: "16:00", end: "17:00", reason: "Reunião" }],
    }]);
  });

  test("sem expediente: hours vazio, sem motivo de fechamento", () => {
    expect(days("2027-03-11")[0]).toEqual({ date: "2027-03-11", hours: [], breaks: [] });
  });

  test("dia inteiro bloqueado: o da clínica vence o do profissional", () => {
    expect(days("2027-03-12")[0]!.closed).toEqual({ reason: "Feriado fictício", by: "clinic" });
    expect(days("2027-03-15")[0]!.closed).toEqual({ reason: "Congresso", by: "professional" });
  });

  test("passado e além do horizonte usam o now injetado", () => {
    expect(days("2027-03-08")[0]!.period).toBe("past");
    expect(days("2027-03-09")[0]!.period).toBeUndefined(); // hoje
    expect(days("2027-03-19")[0]!.period).toBeUndefined(); // 00:00 do dia 19 ainda dentro de 10 dias
    expect(days("2027-03-20")[0]!.period).toBe("not_open");
  });
});
