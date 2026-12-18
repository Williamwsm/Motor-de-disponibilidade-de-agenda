import { describe, expect, test } from "bun:test";
import { checkSlotAvailability, getAvailableSlots } from "../../src/domain/availability-engine";
import type { Appointment, Clinic, Professional } from "../../src/domain/types";

// Dados 100% fictícios.
const clinic: Clinic = {
  id: "clinica-ficticia",
  name: "Clínica Exemplo Fictícia",
  timezone: "America/Sao_Paulo", // UTC-3, sem horário de verão
  minAdvanceMinutes: 120,
  horizonDays: 60,
  blocks: [{ from: "2027-02-15", to: "2027-02-17", reason: "Carnaval" }],
};

const professional: Professional = {
  id: "prof-ficticio",
  clinicId: clinic.id,
  name: "Dra. Exemplo Fictícia",
  specialty: "Clínica Geral",
  defaultDurationMinutes: 30,
  workingHours: {
    1: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }], // segunda
    2: [{ start: "18:00", end: "23:00" }], // terça (atravessa meia-noite UTC)
    3: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }], // quarta
    0: [], // domingo
  },
  blocks: [{ from: "2027-03-10", to: "2027-03-10", start: "14:00", end: "16:00", reason: "Reunião" }],
};

// Segunda, 2027-03-01 09:00 em São Paulo.
const now = new Date("2027-03-01T12:00:00Z");

const appt = (id: string, startsAt: string, endsAt: string, status: Appointment["status"] = "SCHEDULED"): Appointment => ({
  id,
  professionalId: professional.id,
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
  status,
});

const check = (startAt: string, appointments: Appointment[] = [], at: Date = now) =>
  checkSlotAvailability({ clinic, professional, appointments, startAt: new Date(startAt), now: at });

const slotsOf = (date: string, appointments: Appointment[] = [], at: Date = now) =>
  getAvailableSlots({ clinic, professional, appointments, fromDate: date, toDate: date, now: at })[0]!;

describe("checkSlotAvailability", () => {
  test("horário livre dentro do expediente é aceito", () => {
    expect(check("2027-03-10T11:00:00-03:00")).toEqual({ available: true });
  });

  test("1. começa dentro do expediente mas termina depois dele -> fora do horário", () => {
    expect(check("2027-03-10T11:45:00-03:00")).toEqual({ available: false, reason: "fora do horário de atendimento" });
    expect(check("2027-03-10T17:45:00-03:00")).toEqual({ available: false, reason: "fora do horário de atendimento" });
  });

  test("2. bloqueio de meio período: dentro recusado com motivo, fora livre", () => {
    expect(check("2027-03-10T14:00:00-03:00")).toEqual({ available: false, reason: "horário indisponível: Reunião" });
    expect(check("2027-03-10T15:30:00-03:00")).toEqual({ available: false, reason: "horário indisponível: Reunião" });
    expect(check("2027-03-10T16:00:00-03:00")).toEqual({ available: true });
  });

  test("2b. consulta que começa antes do bloqueio e o invade é recusada", () => {
    const withBlock = {
      ...professional,
      blocks: [{ from: "2027-03-08", to: "2027-03-08", start: "10:00", end: "11:00", reason: "Reunião" }],
    };
    const at = (startAt: string) =>
      checkSlotAvailability({ clinic, professional: withBlock, appointments: [], now, startAt: new Date(startAt) });
    expect(at("2027-03-08T09:45:00-03:00")).toEqual({ available: false, reason: "horário indisponível: Reunião" }); // 09:45–10:15
    expect(at("2027-03-08T10:45:00-03:00")).toEqual({ available: false, reason: "horário indisponível: Reunião" }); // 10:45–11:15
    expect(at("2027-03-08T09:30:00-03:00")).toEqual({ available: true }); // termina às 10:00, encosta
  });

  test("3. consulta cancelada libera o horário", () => {
    const start = "2027-03-10T09:00:00-03:00";
    const end = "2027-03-10T09:30:00-03:00";
    expect(check(start, [appt("a1", start, end)])).toEqual({ available: false, reason: "horário já ocupado" });
    expect(check(start, [appt("a1", start, end, "CANCELED")])).toEqual({ available: true });
  });

  test("4. antecedência mínima (120 min): tentativa daqui a 1h é recusada", () => {
    expect(check("2027-03-01T10:00:00-03:00")).toEqual({ available: false, reason: "antecedência mínima não atingida" });
    expect(check("2027-03-01T11:00:00-03:00")).toEqual({ available: true }); // exatamente 120 min
  });

  test("5. horizonte (60 dias): tentativa após o horizonte é recusada", () => {
    // now + 60 dias = 2027-04-30 09:00 SP (sexta). Segunda seguinte está fora.
    expect(check("2027-05-03T09:00:00-03:00")).toEqual({ available: false, reason: "fora do horizonte de agendamento" });
    expect(check("2027-04-28T09:00:00-03:00")).toEqual({ available: true });
  });

  test("6. domingo (sem atendimento) -> fora do horário", () => {
    expect(check("2027-03-07T09:00:00-03:00")).toEqual({ available: false, reason: "fora do horário de atendimento" });
  });

  test("7. bloqueio de vários dias (Carnaval) -> data indisponível", () => {
    const before = new Date("2027-02-01T12:00:00Z");
    for (const day of ["2027-02-15", "2027-02-16", "2027-02-17"]) {
      expect(check(`${day}T09:00:00-03:00`, [], before)).toEqual({ available: false, reason: "data indisponível: Carnaval" });
    }
  });

  test("8. sobreposição parcial com consulta existente -> horário já ocupado", () => {
    const existing = [appt("a1", "2027-03-10T09:00:00-03:00", "2027-03-10T09:30:00-03:00")];
    expect(check("2027-03-10T08:45:00-03:00", existing)).toEqual({ available: false, reason: "horário já ocupado" });
    expect(check("2027-03-10T09:15:00-03:00", existing)).toEqual({ available: false, reason: "horário já ocupado" });
    expect(check("2027-03-10T09:30:00-03:00", existing)).toEqual({ available: true }); // encosta, não sobrepõe
  });

  test("9. fuso: 22:30 em São Paulo (01:30 UTC do dia seguinte) pertence à terça local", () => {
    expect(check("2027-03-10T01:30:00Z")).toEqual({ available: true }); // terça 22:30 SP
    expect(check("2027-03-10T02:30:00Z")).toEqual({ available: false, reason: "fora do horário de atendimento" }); // 23:30 SP
  });
});

describe("getAvailableSlots", () => {
  test("6. domingo -> nenhum slot e motivo do dia", () => {
    expect(slotsOf("2027-03-07")).toEqual({ date: "2027-03-07", slots: [], reason: "fora do horário de atendimento" });
  });

  test("7. Carnaval -> nenhum slot no período com motivo", () => {
    const days = getAvailableSlots({
      clinic, professional, appointments: [], fromDate: "2027-02-15", toDate: "2027-02-17",
      now: new Date("2027-02-01T12:00:00Z"),
    });
    expect(days.map((d) => d.date)).toEqual(["2027-02-15", "2027-02-16", "2027-02-17"]);
    for (const d of days) expect(d).toMatchObject({ slots: [], reason: "data indisponível: Carnaval" });
  });

  test("1/2/3/8. slots respeitam fim do expediente, bloqueio, ocupadas e canceladas", () => {
    const { slots } = slotsOf("2027-03-10", [
      appt("a1", "2027-03-10T09:00:00-03:00", "2027-03-10T09:30:00-03:00"),
      appt("a2", "2027-03-10T10:00:00-03:00", "2027-03-10T10:30:00-03:00", "CANCELED"),
    ]);
    const times = slots.map((s) => s.slice(11, 16));
    expect(times).toEqual([
      "08:00", "08:30", "09:30", "10:00", "10:30", "11:00", "11:30",
      "16:00", "16:30", "17:00", "17:30",
    ]);
    expect(times).not.toContain("12:00"); // último slot termina exatamente às 12:00
  });

  test("4. antecedência: no próprio dia só aparecem slots a partir de now + 120 min", () => {
    const { slots } = slotsOf("2027-03-01");
    expect(slots[0]).toBe("2027-03-01T11:00:00-03:00");
  });

  test("5. dia além do horizonte não tem slots", () => {
    expect(slotsOf("2027-05-03").slots).toEqual([]);
  });

  test("9. fuso: slots saem em America/Sao_Paulo e agrupados pela data local", () => {
    const day = slotsOf("2027-03-09");
    expect(day.slots[0]).toBe("2027-03-09T18:00:00-03:00");
    expect(day.slots.at(-1)).toBe("2027-03-09T22:30:00-03:00"); // = 2027-03-10T01:30Z, ainda dia 09 local
    expect(new Date(day.slots.at(-1)!).toISOString()).toBe("2027-03-10T01:30:00.000Z");
    expect(day.slots).toHaveLength(10);
  });
});

describe("durações diferentes (serviços)", () => {
  const RETORNO = 15;
  const PROCEDIMENTO = 60;
  // Quarta 2027-03-10: livre só 09:00–09:15 de manhã.
  const busy = [
    appt("a1", "2027-03-10T08:00:00-03:00", "2027-03-10T09:00:00-03:00"),
    appt("a2", "2027-03-10T09:15:00-03:00", "2027-03-10T12:00:00-03:00"),
  ];
  const at = (startAt: string, durationMinutes: number, appointments: Appointment[] = busy) =>
    checkSlotAvailability({ clinic, professional, appointments, startAt: new Date(startAt), durationMinutes, now });

  test("retorno de 15 min encaixa onde procedimento de 60 min não cabe", () => {
    expect(at("2027-03-10T09:00:00-03:00", RETORNO)).toEqual({ available: true });
    expect(at("2027-03-10T09:00:00-03:00", PROCEDIMENTO)).toEqual({ available: false, reason: "horário já ocupado" });
  });

  test("fim do expediente: 11:45 cabe para 15 min, não para 60 min", () => {
    expect(at("2027-03-10T11:45:00-03:00", RETORNO, [])).toEqual({ available: true });
    expect(at("2027-03-10T11:45:00-03:00", PROCEDIMENTO, [])).toEqual({ available: false, reason: "fora do horário de atendimento" });
  });

  test("slots seguem a duração do serviço", () => {
    const [day] = getAvailableSlots({
      clinic, professional, appointments: busy, fromDate: "2027-03-10", toDate: "2027-03-10", durationMinutes: RETORNO, now,
    });
    expect(day!.slots.filter((s) => s < "2027-03-10T12")).toEqual(["2027-03-10T09:00:00-03:00"]);
    const [procDay] = getAvailableSlots({
      clinic, professional, appointments: [], fromDate: "2027-03-08", toDate: "2027-03-08", durationMinutes: PROCEDIMENTO, now,
    });
    expect(procDay!.slots.map((s) => s.slice(11, 16))).toEqual(["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"]);
  });
});
