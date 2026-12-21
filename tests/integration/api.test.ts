import { beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { Db } from "../../src/db/repository";
import { appointments } from "../../src/db/schema";
import { createApp } from "../../src/http/app";
import { ANA, BRUNO, createTestDb, DB_SETUP_TIMEOUT } from "./test-db";

// Segunda, 2027-01-04 09:00 em São Paulo. Seed: Ana seg–sex 08–12/14–18 (30 min);
// 11/01 consultas 09:00 e 10:00; 12/01 08:00 CANCELED; 13/01 Reunião 14–16; Carnaval 08–10/02.
const NOW = new Date("2027-01-04T12:00:00Z");
let app: ReturnType<typeof createApp>;
let db: Db;

beforeAll(async () => {
  db = await createTestDb();
  app = createApp({ db, now: () => NOW });
}, DB_SETUP_TIMEOUT);

const get = (path: string) => app.request(path);
const post = (body: unknown) =>
  app.request("/appointments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const del = (id: string) => app.request(`/appointments/${id}`, { method: "DELETE" });
const times = (slots: string[]) => slots.map((s) => s.slice(11, 16));

type DaysBody = { timezone: string; days: { date: string; slots: string[]; occupied?: string[]; reason?: string }[] };
const availability = async (id: string, from: string, to = from) =>
  (await (await get(`/professionals/${id}/availability?from=${from}&to=${to}`)).json()) as DaysBody;

describe("GET /health", () => {
  test("200 ok", async () => {
    const res = await get("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("interface web", () => {
  test("GET / serve a página HTML", async () => {
    const res = await get("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain("<!doctype html>");
    for (const technical of ["<pre", "bun run", "CONFLICT", "VALIDATION_ERROR"]) expect(html).not.toContain(technical);
  });

  test("GET /professionals lista profissionais com clínica e só os serviços que atendem", async () => {
    const res = await get("/professionals");
    expect(res.status).toBe(200);
    const clinic = {
      id: "00000000-0000-4000-8000-000000000001", name: "Clínica Exemplo Saúde",
      timezone: "America/Sao_Paulo", minAdvanceMinutes: 120, horizonDays: 60,
    };
    const consulta = { id: "00000000-0000-4000-8000-0000000000e1", name: "Consulta", durationMinutes: 30 };
    const retorno = { id: "00000000-0000-4000-8000-0000000000e2", name: "Retorno", durationMinutes: 15 };
    const procedimento = { id: "00000000-0000-4000-8000-0000000000e3", name: "Procedimento", durationMinutes: 60 };
    expect(await res.json()).toEqual([
      { id: BRUNO, name: "Dr. Bruno Exemplo", specialty: "Pediatria", defaultDurationMinutes: 45, clinic, services: [consulta, retorno] },
      { id: ANA, name: "Dra. Ana Fictícia", specialty: "Clínica Geral", defaultDurationMinutes: 30, clinic, services: [consulta, procedimento, retorno] },
    ]);
  });
});

describe("GET /professionals/:id/availability", () => {
  test("slots por dia no fuso da clínica, sem ocupadas, com canceladas livres e sem bloqueio parcial", async () => {
    const res = await get(`/professionals/${ANA}/availability?from=2027-01-11&to=2027-01-13`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as DaysBody;
    expect(body.timezone).toBe("America/Sao_Paulo");
    const [mon, tue, wed] = body.days;
    expect(mon!.slots[0]).toBe("2027-01-11T08:00:00-03:00");
    expect(times(mon!.slots)).not.toContain("09:00");
    expect(times(mon!.slots)).not.toContain("10:00");
    expect(times(mon!.occupied!)).toEqual(["09:00", "10:00"]);
    expect(times(tue!.slots)).toContain("08:00"); // consulta cancelada libera
    expect(tue!.occupied).toBeUndefined();
    expect(wed!.occupied).toBeUndefined(); // bloqueio (Reunião) não é "ocupado"
    expect(times(wed!.slots)).toEqual([
      "08:00", "08:30", "09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "16:00", "16:30", "17:00", "17:30",
    ]);
  });

  test("dia sem expediente e Carnaval trazem o motivo do dia", async () => {
    const { days } = await availability(ANA, "2027-02-07", "2027-02-08");
    expect(days).toEqual([
      { date: "2027-02-07", slots: [], reason: "fora do horário de atendimento" },
      { date: "2027-02-08", slots: [], reason: "data indisponível: Carnaval" },
    ]);
  });

  test("Natal e Ano Novo fecham a clínica para todos os profissionais", async () => {
    const beforeHolidays = createApp({ db, now: () => new Date("2026-12-19T12:00:00Z") });
    for (const id of [ANA, BRUNO]) {
      const res = await beforeHolidays.request(`/professionals/${id}/availability?from=2026-12-25&to=2027-01-01`);
      const { days } = (await res.json()) as DaysBody;
      expect(days[0]).toEqual({ date: "2026-12-25", slots: [], reason: "data indisponível: Natal" });
      expect(days.at(-1)).toEqual({ date: "2027-01-01", slots: [], reason: "data indisponível: Ano Novo" });
    }
  });

  test("bloqueio do profissional (Congresso) só afeta ele", async () => {
    const { days } = await availability(BRUNO, "2027-01-26");
    expect(days[0]).toEqual({ date: "2027-01-26", slots: [], reason: "data indisponível: Congresso" });
    expect((await availability(ANA, "2027-01-26")).days[0]!.slots.length).toBeGreaterThan(0);
  });

  test("404 para profissional inexistente", async () => {
    const res = await get("/professionals/00000000-0000-4000-8000-00000000ffff/availability?from=2027-01-11&to=2027-01-11");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND", reason: "profissional não encontrado" });
  });

  test("400 com motivo para query inválida", async () => {
    const cases: [string, string][] = [
      [`from=2027-01-13&to=2027-01-11`, "'from' deve ser menor ou igual a 'to'"],
      [`from=2027-01-01&to=2027-03-01`, "intervalo máximo de 31 dias"],
      [`from=11/01/2027&to=2027-01-11`, "YYYY-MM-DD"],
      [`to=2027-01-11`, "from"],
      [`from=2027-02-31&to=2027-03-01`, "data inexistente no calendário"],
    ];
    for (const [qs, reason] of cases) {
      const res = await get(`/professionals/${ANA}/availability?${qs}`);
      expect(res.status).toBe(400);
      const body = (await res.json()) as { error: string; reason: string };
      expect(body.error).toBe("VALIDATION_ERROR");
      expect(body.reason).toContain(reason);
    }
    const badId = await get(`/professionals/abc/availability?from=2027-01-11&to=2027-01-11`);
    expect(badId.status).toBe(400);
  });
});

describe("GET /professionals/:id/appointments", () => {
  type Listed = { id: string; patientName: string; serviceId: string | null; serviceName: string | null; startsAt: string; endsAt: string; status: string };
  const list = async (id: string, from: string, to = from) => (await (await get(`/professionals/${id}/appointments?from=${from}&to=${to}`)).json()) as Listed[];

  test("só SCHEDULED do profissional, em ordem, no fuso da clínica", async () => {
    const appts = await list(ANA, "2027-01-11", "2027-01-12"); // 12/01 08:00 é CANCELED; Bruno tem 12/01 14:00
    expect(appts.map((a) => [a.patientName, a.startsAt, a.endsAt, a.status, a.serviceId, a.serviceName])).toEqual([
      ["Paciente Fictício 1", "2027-01-11T09:00:00-03:00", "2027-01-11T09:30:00-03:00", "SCHEDULED", null, null],
      ["Paciente Fictício 2", "2027-01-11T10:00:00-03:00", "2027-01-11T10:30:00-03:00", "SCHEDULED", null, null],
    ]);
  });

  test("traz o nome do serviço e entra em ordem mesmo marcada depois", async () => {
    const later = await post({ professionalId: ANA, patientName: "Paciente Fictício Lista B", startsAt: "2027-01-20T11:00" });
    const earlier = await post({ professionalId: ANA, patientName: "Paciente Fictício Lista A", startsAt: "2027-01-20T08:00", serviceId: "00000000-0000-4000-8000-0000000000e2" });
    expect([later.status, earlier.status]).toEqual([201, 201]);
    const appts = await list(ANA, "2027-01-20");
    expect(appts.map((a) => [a.patientName, a.serviceName])).toEqual([["Paciente Fictício Lista A", "Retorno"], ["Paciente Fictício Lista B", null]]);
    await del(appts[1]!.id);
    expect((await list(ANA, "2027-01-20")).length).toBe(1); // cancelada sai da lista
  });

  test("404 e 400 como na disponibilidade", async () => {
    const missing = await get("/professionals/00000000-0000-4000-8000-00000000ffff/appointments?from=2027-01-11&to=2027-01-11");
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "NOT_FOUND", reason: "profissional não encontrado" });
    const inverted = await get(`/professionals/${ANA}/appointments?from=2027-01-13&to=2027-01-11`);
    expect(inverted.status).toBe(400);
    expect(((await inverted.json()) as { reason: string }).reason).toContain("'from' deve ser menor ou igual a 'to'");
    expect((await get(`/professionals/abc/appointments?from=2027-01-11&to=2027-01-11`)).status).toBe(400);
  });
});

describe("GET /professionals/:id/schedule", () => {
  test("expediente, pausas nomeadas, dia fechado e período por dia", async () => {
    const res = await get(`/professionals/${ANA}/schedule?from=2027-01-03&to=2027-01-13`);
    expect(res.status).toBe(200);
    const { timezone, days } = (await res.json()) as { timezone: string; days: { date: string; hours: unknown[]; breaks: unknown[]; period?: string }[] };
    expect(timezone).toBe("America/Sao_Paulo");
    expect(days[0]).toEqual({ date: "2027-01-03", hours: [], breaks: [], period: "past" }); // domingo, antes do NOW
    expect(days.at(-1)).toEqual({
      date: "2027-01-13",
      hours: [{ start: "08:00", end: "12:00" }, { start: "14:00", end: "18:00" }],
      breaks: [{ start: "14:00", end: "16:00", reason: "Reunião" }],
    });
    const bruno = (await (await get(`/professionals/${BRUNO}/schedule?from=2027-01-26&to=2027-01-26`)).json()) as { days: { closed?: unknown }[] };
    expect(bruno.days[0]!.closed).toEqual({ reason: "Congresso", by: "professional" });
    expect((await get(`/professionals/${ANA}/schedule?from=2027-01-13&to=2027-01-11`)).status).toBe(400);
  });
});

describe("POST /appointments e DELETE /appointments/:id", () => {
  test("cria (hora local), recusa duplicada (409), cancela e o horário volta a ficar livre", async () => {
    const created = await post({ professionalId: ANA, patientName: "Paciente Fictício Teste", startsAt: "2027-01-11T11:00" });
    expect(created.status).toBe(201);
    const appt = (await created.json()) as { id: string; startsAt: string; endsAt: string; status: string };
    expect(appt).toMatchObject({ startsAt: "2027-01-11T11:00:00-03:00", endsAt: "2027-01-11T11:30:00-03:00", status: "SCHEDULED" });
    expect(times((await availability(ANA, "2027-01-11")).days[0]!.slots)).not.toContain("11:00");

    // Sobreposição parcial (11:15 local) enviada com offset UTC.
    const dup = await post({ professionalId: ANA, patientName: "Paciente Fictício Dois", startsAt: "2027-01-11T14:15:00Z" });
    expect(dup.status).toBe(409);
    expect(await dup.json()).toEqual({ error: "CONFLICT", reason: "horário já ocupado" });

    const canceled = await del(appt.id);
    expect(canceled.status).toBe(200);
    expect(await canceled.json()).toEqual({ id: appt.id, status: "CANCELED" });
    expect(times((await availability(ANA, "2027-01-11")).days[0]!.slots)).toContain("11:00");
  });

  test("422 com motivo para cada regra do motor", async () => {
    const cases: [string, string][] = [
      ["2027-01-13T14:30", "horário indisponível: Reunião"],
      ["2027-02-09T09:00", "data indisponível: Carnaval"],
      ["2027-01-04T10:00", "antecedência mínima não atingida"],
      ["2027-03-08T09:00", "fora do horizonte de agendamento"],
      ["2027-01-11T11:45", "fora do horário de atendimento"],
      ["2027-01-10T09:00", "fora do horário de atendimento"],
    ];
    for (const [startsAt, reason] of cases) {
      const res = await post({ professionalId: ANA, patientName: "Paciente Fictício", startsAt });
      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({ error: "SLOT_NOT_ALLOWED", reason });
    }
  });

  test("400 com motivo para payload inválido e 404 para profissional inexistente", async () => {
    const bad = await post({ professionalId: ANA, patientName: "", startsAt: "amanhã" });
    expect(bad.status).toBe(400);
    const body = (await bad.json()) as { error: string; reason: string };
    expect(body.error).toBe("VALIDATION_ERROR");
    expect(body.reason).toContain("patientName");
    expect(body.reason).toContain("startsAt");

    const notJson = await app.request("/appointments", { method: "POST", body: "x" });
    expect(notJson.status).toBe(400);

    const missing = await post({ professionalId: "00000000-0000-4000-8000-00000000ffff", patientName: "Paciente Fictício", startsAt: "2027-01-11T11:00" });
    expect(missing.status).toBe(404);
  });

  test("DELETE: 404 para inexistente e 400 para id inválido", async () => {
    expect((await del("00000000-0000-4000-8000-00000000ffff")).status).toBe(404);
    expect((await del("nao-e-uuid")).status).toBe(400);
  });
});

describe("serviços com durações diferentes (serviceId)", () => {
  const RETORNO = "00000000-0000-4000-8000-0000000000e2"; // 15 min
  const PROCEDIMENTO = "00000000-0000-4000-8000-0000000000e3"; // 60 min
  const UNKNOWN = "00000000-0000-4000-8000-00000000ffff";

  test("GET com serviceId gera slots na duração do serviço", async () => {
    const res = await get(`/professionals/${ANA}/availability?from=2027-01-12&to=2027-01-12&serviceId=${PROCEDIMENTO}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as DaysBody & { durationMinutes: number };
    expect(body.durationMinutes).toBe(60);
    expect(times(body.days[0]!.slots)).toEqual(["08:00", "09:00", "10:00", "11:00", "14:00", "15:00", "16:00", "17:00"]);
  });

  test("sem serviceId mantém a duração padrão do profissional", async () => {
    const body = (await (await get(`/professionals/${ANA}/availability?from=2027-01-12&to=2027-01-12`)).json()) as { durationMinutes: number };
    expect(body.durationMinutes).toBe(30);
  });

  test("POST: retorno de 15 min encaixa entre consultas; procedimento de 60 min sobreposto é recusado", async () => {
    // Seed: 11/01 09:00–09:30 e 10:00–10:30 marcadas.
    const retorno = await post({ professionalId: ANA, patientName: "Paciente Fictício Retorno", startsAt: "2027-01-11T09:30", serviceId: RETORNO });
    expect(retorno.status).toBe(201);
    expect(await retorno.json()).toMatchObject({ startsAt: "2027-01-11T09:30:00-03:00", endsAt: "2027-01-11T09:45:00-03:00" });

    const proc = await post({ professionalId: ANA, patientName: "Paciente Fictício Procedimento", startsAt: "2027-01-11T09:45", serviceId: PROCEDIMENTO });
    expect(proc.status).toBe(409);
    expect(await proc.json()).toEqual({ error: "CONFLICT", reason: "horário já ocupado" });
  });

  test("serviceId inexistente -> 404 com motivo; inválido -> 400", async () => {
    const avail = await get(`/professionals/${ANA}/availability?from=2027-01-12&to=2027-01-12&serviceId=${UNKNOWN}`);
    expect(avail.status).toBe(404);
    expect(await avail.json()).toEqual({ error: "NOT_FOUND", reason: "serviço não encontrado" });

    const created = await post({ professionalId: ANA, patientName: "Paciente Fictício", startsAt: "2027-01-12T15:00", serviceId: UNKNOWN });
    expect(created.status).toBe(404);
    expect(await created.json()).toEqual({ error: "NOT_FOUND", reason: "serviço não encontrado" });

    const bad = await post({ professionalId: ANA, patientName: "Paciente Fictício", startsAt: "2027-01-12T15:00", serviceId: "x" });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { reason: string }).reason).toContain("serviceId");
  });

  test("profissional que não atende o serviço -> 422 com motivo (Bruno não faz procedimento)", async () => {
    const avail = await get(`/professionals/${BRUNO}/availability?from=2027-01-12&to=2027-01-12&serviceId=${PROCEDIMENTO}`);
    expect(avail.status).toBe(422);
    expect(await avail.json()).toEqual({ error: "SLOT_NOT_ALLOWED", reason: "profissional não atende este serviço" });

    const created = await post({ professionalId: BRUNO, patientName: "Paciente Fictício", startsAt: "2027-01-14T15:00", serviceId: PROCEDIMENTO });
    expect(created.status).toBe(422);
    expect(await created.json()).toEqual({ error: "SLOT_NOT_ALLOWED", reason: "profissional não atende este serviço" });

    expect((await post({ professionalId: BRUNO, patientName: "Paciente Fictício", startsAt: "2027-01-14T15:00", serviceId: RETORNO })).status).toBe(201);
  });

  test("service_id é gravado na consulta e devolvido no 201; sem serviço fica nulo", async () => {
    const withService = await post({ professionalId: ANA, patientName: "Paciente Fictício Serviço", startsAt: "2027-01-15T08:00", serviceId: PROCEDIMENTO });
    expect(withService.status).toBe(201);
    const a = (await withService.json()) as { id: string; serviceId?: string; endsAt: string };
    expect(a.serviceId).toBe(PROCEDIMENTO);
    expect(a.endsAt).toBe("2027-01-15T09:00:00-03:00");
    const [row] = await db.select().from(appointments).where(eq(appointments.id, a.id));
    expect(row!.serviceId).toBe(PROCEDIMENTO);

    const without = await post({ professionalId: ANA, patientName: "Paciente Fictício Padrão", startsAt: "2027-01-15T10:00" });
    const b = (await without.json()) as { id: string; serviceId?: string };
    expect(b.serviceId).toBeUndefined();
    const [rowB] = await db.select().from(appointments).where(eq(appointments.id, b.id));
    expect(rowB!.serviceId).toBeNull();
  });
});
