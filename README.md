# Motor de Disponibilidade de Agenda

> Todos os dados do projeto (seed, testes e exemplos) são **100% fictícios**. Nenhum nome, telefone ou CPF real.

## 1. O que é e qual desafio resolve

Solução do desafio [**Disponibilidade de Agenda**](https://github.com/JulioPeixoto/analu-jobs/blob/main/desafios/disponibilidade-agenda.md) da Analu: um motor que responde **quais horários um profissional de saúde tem livres** e **se um horário pode ser marcado**, explicando o motivo quando não pode.

Um horário é livre quando:

1. respeita a **antecedência mínima** da clínica (ex.: 120 min);
2. está dentro do **horizonte de agendamento** (ex.: 60 dias);
3. a consulta **inteira** (início + duração) cabe num intervalo de trabalho do profissional naquele dia da semana (um dia pode ter zero, um ou vários intervalos);
4. não colide com **bloqueios** da clínica (feriado, Carnaval) nem do profissional (férias, reunião), de dia inteiro ou de parte do dia;
5. não se sobrepõe a outra consulta **marcada** (consultas canceladas liberam o horário).

Toda recusa vem com motivo: `"antecedência mínima não atingida"`, `"fora do horizonte de agendamento"`, `"fora do horário de atendimento"`, `"data indisponível: Carnaval"`, `"horário indisponível: Reunião"` ou `"horário já ocupado"`.

**Stack:** TypeScript (strict) · Bun (runtime e testes) · Hono + Zod · PostgreSQL 16 + Drizzle ORM · Luxon (fuso horário).

## 2. Como rodar do zero

**Pré-requisitos:** [Bun](https://bun.sh) 1.x e Docker (com Docker Compose).

```bash
bun install
cp .env.example .env
docker compose up -d    # PostgreSQL 16 na porta 5433 do host; aguarde "healthy" em `docker compose ps`
bun run db:migrate      # cria tabelas, btree_gist e a constraint anti-marcação-dupla
bun run db:seed -- --relative   # dados fictícios com datas a partir de hoje (recomendado para os curl)
bun run start           # interface e API em http://localhost:3000 (ou `bun run dev`, com watch)
```

Abra **http://localhost:3000** para usar a interface web, uma agenda de recepção com tema claro/escuro automático. A visão **Dia** mostra os profissionais lado a lado numa linha do tempo proporcional à duração: consultas reais do banco (clicar abre o detalhe, com cancelamento sempre confirmado), faixas com nome (intervalo, fora do expediente, "Reunião", "Natal — clínica fechada", "Congresso") e trechos livres clicáveis ("Livre — 3 vagas de consulta"). A visão **Semana** resume os 7 dias e abre o dia ao clicar. Na lateral ficam o mini-calendário (hoje, feriados e pontos nos dias com consulta), os interruptores de profissionais (no celular, um por vez) e as regras da clínica. "+ Nova consulta" ou um trecho livre abrem o painel de marcação: serviço, horários livres sugeridos pela API, paciente e confirmação. Fechar o painel (Esc, "Voltar" ou "×") descarta o nome digitado; trocar profissional ou serviço revalida o horário escolhido; se o horário acabou de ser ocupado, o painel sugere o próximo livre. O topo resume o período ("3 consultas · 13 vagas · próximo livre …"). Com **http://localhost:3000/?demo=1** (modo demonstração) o painel ganha o botão que simula a disputa de um horário. É um HTML único (`src/http/ui.html`), sem build e sem recurso externo, que só consome a API: vagas vêm do motor (`/availability`), consultas de `/appointments` e a estrutura do dia de `/schedule` (seção 5). Na linha do tempo, vagas e trechos livres usam o primeiro serviço de cada profissional (Consulta); o painel de marcação mostra os horários de qualquer serviço.

Testes e tipos (**não precisam de Docker**: os testes de integração usam PostgreSQL em memória via [PGlite](https://pglite.dev), com as mesmas migrations):

```bash
bun test
bun run typecheck
```

> A porta do host é **5433** para não colidir com um PostgreSQL já instalado na 5432. Para mudar, ajuste `docker-compose.yml` e `.env`.

**Dados do seed** (IDs fixos, usados nos exemplos abaixo):

| Quem | ID | Agenda |
| --- | --- | --- |
| Clínica Exemplo Saúde | `00000000-0000-4000-8000-000000000001` | `America/Sao_Paulo`, antecedência 120 min, horizonte 60 dias, **Carnaval** 08–10/02/2027, **Natal** 25/12/2026 e **Ano Novo** 01/01/2027 |
| Dra. Ana Fictícia | `00000000-0000-4000-8000-0000000000a1` | seg–sex 08–12 e 14–18, consultas de 30 min, **Reunião** 13/01/2027 14–16 |
| Dr. Bruno Exemplo | `00000000-0000-4000-8000-0000000000b1` | ter e qui 13–20, sáb 08–12, consultas de 45 min, **Congresso** 25–29/01/2027 |
| Serviço Consulta | `00000000-0000-4000-8000-0000000000e1` | 30 min |
| Serviço Retorno | `00000000-0000-4000-8000-0000000000e2` | 15 min |
| Serviço Procedimento | `00000000-0000-4000-8000-0000000000e3` | 60 min |

Consultas do seed (Dra. Ana): 11/01/2027 às 09:00 e 10:00 (marcadas) e 12/01/2027 às 08:00 (cancelada). Essas são as datas do seed fixo (`bun run db:seed`, o mesmo dos testes).

**Datas nos exemplos.** A API usa o relógio real, então datas fixas vencem. Com `bun run db:seed -- --relative`, todas as datas da tabela e dos exemplos andam o mesmo número de semanas, mantendo dia da semana e horário. Nos `curl`, troque assim:

| Data no exemplo | Com `--relative` |
| --- | --- |
| 11/01/2027 (segunda) | a segunda-feira **seguinte à próxima segunda** (próxima segunda + 7 dias) |
| 10, 12, 13 e 14/01/2027 | o domingo anterior e a terça, quarta e quinta dessa mesma semana |
| 09/02/2027 (Carnaval) | a terça-feira 4 semanas depois da terça dessa semana |

Exemplo: rodando o seed em 19/12/2026 (sábado), 11/01/2027 vira 28/12/2026. Natal (25/12) e Ano Novo (01/01) não andam: ficam nas datas reais do ano em que o seed roda. O seed não altera um banco já populado (IDs fixos); para trocar de datas, recrie o banco local com `docker compose down -v` (apaga os dados dele) e repita os passos acima.

Serviços por profissional: a Dra. Ana atende Consulta, Retorno e Procedimento; o Dr. Bruno atende Consulta e Retorno.

### Estrutura

```text
src/domain/   motor puro: types.ts, timezone.ts, availability-engine.ts
src/db/       schema Drizzle, conexão, repository (linhas -> tipos do domínio), seed
src/http/     app Hono (createApp({ db, now })), schemas Zod, rotas, ui.html (interface web em GET /)
drizzle/      migrations SQL (0001 = btree_gist + EXCLUDE constraint, 0002 = services, 0003 = vínculo profissional × serviço e service_id na consulta)
tests/        domain/ (motor, sem banco) e integration/ (API e concorrência)
```

## 3. Decisões técnicas e trade-offs

**Motor como função pura.** `checkSlotAvailability` e `getAvailableSlots` (`src/domain/availability-engine.ts`) recebem tudo por parâmetro (clínica, profissional, consultas, `now`) e não importam Hono, Drizzle nem banco. As regras são testadas isoladamente, em milissegundos. A camada HTTP só valida a entrada (Zod), busca os dados, chama o motor e grava. `getAvailableSlots` reaproveita `checkSlotAvailability` para cada horário candidato, então a regra existe em um lugar só.

**Fuso horário explícito.** O banco guarda instantes em `timestamptz` (UTC) e a clínica tem um campo `timezone`. Toda conversão fica em `src/domain/timezone.ts` (único arquivo que usa Luxon): expediente e bloqueios ("08:00", "2027-02-08") são interpretados no fuso da clínica, e os horários saem da API com offset (`2027-01-11T08:00:00-03:00`). Isso cobre a virada de dia (22:30 em São Paulo já é o dia seguinte em UTC). No `POST`, `startsAt` aceita hora local da clínica (`2027-01-11T11:00`) ou um instante com offset (`2027-01-11T14:00:00Z`).

**Horário de verão.** O Brasil não o adota desde 2019, mas o motor aceita qualquer fuso IANA e segue a política "compatible" do `Temporal` do JavaScript. Um horário local que não existe (início do horário de verão, 02:30 em Nova York) avança pelo tamanho do salto (03:30). Um horário ambíguo (fim do horário de verão, 01:30 acontece duas vezes) usa a **primeira** ocorrência. Com isso, um expediente 00:00–04:00 vira 3h reais no dia da ida e 5h no dia da volta, sem slot fantasma. Os testes cobrem `America/New_York` nas duas transições de 2027.

**Relógio injetável.** Antecedência e horizonte dependem de "agora". O motor recebe `now: Date` e a API recebe `now: () => Date` em `createApp({ db, now })`. Só o entrypoint usa o relógio real, e os testes fixam o instante, por isso são determinísticos.

**Marcação dupla barrada no banco (`EXCLUDE USING gist`).** Checar se está livre e depois gravar tem uma janela de corrida: duas requisições podem passar pela checagem antes de qualquer gravação. Um lock em memória só protege um processo; com duas instâncias da API (ou um script que grava direto no banco) ele não serve. A constraint fica no PostgreSQL, a fonte da verdade:

```sql
EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
WHERE (status = 'SCHEDULED')
```

O banco recusa atomicamente qualquer sobreposição, de qualquer origem. O `[)` deixa consultas encostadas (09:00–09:30 e 09:30–10:00) coexistirem, e o `WHERE` faz uma consulta cancelada deixar de ocupar o horário. A API checa primeiro pelo motor (para devolver motivos como "Carnaval") e, se o `INSERT` falhar com `23P01` (`exclusion_violation`), responde `409 "horário já ocupado"`. O teste `tests/integration/concurrency.test.ts` dispara requisições simultâneas; sem a constraint ele falha (consultas duplicadas), com ela exatamente uma passa.

**Outros trade-offs.**
- Os testes de integração usam PGlite (PostgreSQL compilado para WASM) em vez de Docker: o `bun test` roda em qualquer máquina, com Postgres de verdade (constraints, `btree_gist`, `timestamptz`). Como o PGlite tem uma conexão só, a corrida acontece pela intercalação das requisições entre o `SELECT` e o `INSERT`, e não por conexões em paralelo. Para rodar os testes de integração num Postgres real, com conexões paralelas de verdade, defina `TEST_DATABASE_URL` apontando para um banco **só de testes** (as tabelas são esvaziadas): `TEST_DATABASE_URL=postgres://agenda:agenda@localhost:5433/agenda_test bun test`.
- Os slots são gerados em passos da duração da consulta a partir do início de cada intervalo. Um horário fora dessa grade (ex.: 08:07) é aceito no `POST` se couber e estiver livre.
- Com `serviceId`, a grade de slots usa a duração do serviço (retorno de 15 min gera slots a cada 15 min). A constraint anti-marcação-dupla independe da duração, porque compara os instantes reais de início e fim.
- `GET availability` aceita no máximo 31 dias por requisição, para limitar o custo de uma única chamada.
- Em `GET availability`, o `reason` do dia é reservado para bloqueio de dia inteiro e dia sem expediente. Um dia de expediente normal que já passou ou está além do horizonte volta com `slots: []` e sem `reason`; o motivo específico aparece ao tentar marcar (`POST`).

## 4. O que foi feito vs. o que ficou de fora

**Feito:**
- motor puro com as 5 regras e motivos claros;
- as 3 rotas (disponibilidade, marcação, cancelamento) com validação Zod e erros no formato `{ error, reason }`;
- interface web em `GET /` (linha do tempo Dia/Semana, mini-calendário, painéis de marcação e detalhe, tema claro/escuro), com o catálogo `GET /professionals`, as consultas do período `GET /professionals/:id/appointments` e a estrutura do dia `GET /professionals/:id/schedule`;
- PostgreSQL + Drizzle com migrations e constraints de integridade;
- seed fictício e idempotente;
- **bônus:** serviços com durações diferentes (`serviceId` opcional; sem ele vale a duração padrão do profissional), com vínculo de quais serviços cada profissional atende e o serviço gravado na consulta (`service_id`);
- horário de verão com regra explícita e testada (ver seção 3);
- proteção contra marcação dupla no banco, com teste de concorrência;
- testes do motor (casos de borda: fim de expediente, bloqueio parcial, cancelada, antecedência, horizonte, domingo, Carnaval, sobreposição parcial, fuso) e da API.

**Ficou de fora, de propósito:**
- **Autenticação e autorização.** Fora do escopo do desafio; em produção, a API estaria atrás de login e com permissão por clínica.
- **Encaixe fora das regras.** Não há como "forçar" uma consulta fora do expediente ou sobre um bloqueio; seria uma rota administrativa à parte.
- **CRUD de clínicas, profissionais, expediente e bloqueios.** Os dados entram pelo seed; o desafio pede só as 3 rotas.
- **Reagendamento e dados do paciente além do nome.** Reagendar = cancelar + marcar.
- **Intervalo (buffer) entre consultas e paginação.** A grade não reserva folga entre consultas, e o período consultado é limitado a 31 dias em vez de paginado.

## 5. Exemplos (`curl` + resposta)

As respostas abaixo são reais, geradas pela API sobre o seed de datas fixas. Os `id` gerados variam a cada execução. Se você usou `--relative`, ajuste as datas conforme a [tabela da seção 2](#2-como-rodar-do-zero).

### Disponibilidade: `GET /professionals/:id/availability?from&to`

```bash
curl "http://localhost:3000/professionals/00000000-0000-4000-8000-0000000000a1/availability?from=2027-01-10&to=2027-01-13"
```

`200 OK` (resumido). 09:00 e 10:00 do dia 11 estão ocupados, 08:00 do dia 12 aparece livre (consulta cancelada) e 14:00–16:00 do dia 13 somem por causa da Reunião:

```json
{
  "professionalId": "00000000-0000-4000-8000-0000000000a1",
  "timezone": "America/Sao_Paulo",
  "durationMinutes": 30,
  "days": [
    { "date": "2027-01-10", "slots": [], "reason": "fora do horário de atendimento" },
    { "date": "2027-01-11", "slots": ["2027-01-11T08:00:00-03:00", "2027-01-11T08:30:00-03:00", "2027-01-11T09:30:00-03:00", "2027-01-11T10:30:00-03:00", "…", "2027-01-11T17:30:00-03:00"], "occupied": ["2027-01-11T09:00:00-03:00", "2027-01-11T10:00:00-03:00"] },
    { "date": "2027-01-12", "slots": ["2027-01-12T08:00:00-03:00", "2027-01-12T08:30:00-03:00", "…", "2027-01-12T17:30:00-03:00"] },
    { "date": "2027-01-13", "slots": ["2027-01-13T08:00:00-03:00", "…", "2027-01-13T11:30:00-03:00", "2027-01-13T16:00:00-03:00", "2027-01-13T16:30:00-03:00", "2027-01-13T17:00:00-03:00", "2027-01-13T17:30:00-03:00"] }
  ]
}
```

`occupied` (opcional) traz os horários da mesma grade já tomados por consulta marcada; ele some do dia que não tem nenhum.

### Marcação: `POST /appointments`

```bash
curl -i -X POST http://localhost:3000/appointments \
  -H "content-type: application/json" \
  -d '{"professionalId":"00000000-0000-4000-8000-0000000000a1","patientName":"Paciente Fictício Exemplo","startsAt":"2027-01-11T11:00"}'
```

`201 Created`:

```json
{
  "id": "4dd4422a-f6e8-40d0-9ddd-61a7281bc84b",
  "professionalId": "00000000-0000-4000-8000-0000000000a1",
  "patientName": "Paciente Fictício Exemplo",
  "status": "SCHEDULED",
  "startsAt": "2027-01-11T11:00:00-03:00",
  "endsAt": "2027-01-11T11:30:00-03:00"
}
```

**Recusas com motivo.** Repetir o mesmo `POST` gera `409 Conflict`:

```json
{ "error": "CONFLICT", "reason": "horário já ocupado" }
```

Com `"startsAt":"2027-02-09T09:00"` (Carnaval), `422 Unprocessable Entity`:

```json
{ "error": "SLOT_NOT_ALLOWED", "reason": "data indisponível: Carnaval" }
```

Com `"startsAt":"2027-01-13T14:30"` (Reunião), `422`:

```json
{ "error": "SLOT_NOT_ALLOWED", "reason": "horário indisponível: Reunião" }
```

Payload inválido (`"patientName":""`, `"startsAt":"amanhã"`), `400 Bad Request`:

```json
{ "error": "VALIDATION_ERROR", "reason": "patientName: patientName obrigatório; startsAt: startsAt deve ser data/hora ISO 8601" }
```

| Status | `error` | Quando |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | entrada inválida (formato, data inexistente, `from > to`, intervalo > 31 dias, id não-UUID) |
| 404 | `NOT_FOUND` | profissional, serviço, consulta ou rota inexistente |
| 409 | `CONFLICT` | horário já ocupado (pelo motor ou pela constraint do banco) |
| 422 | `SLOT_NOT_ALLOWED` | antecedência, horizonte, expediente, bloqueio ou serviço que o profissional não atende |

### Serviços com durações diferentes: `serviceId` opcional

Nas duas rotas, `serviceId` troca a duração padrão do profissional pela do serviço. Um retorno de 15 min encaixa entre as consultas de 09:00 e 10:00 do seed:

```bash
curl "http://localhost:3000/professionals/00000000-0000-4000-8000-0000000000a1/availability?from=2027-01-12&to=2027-01-12&serviceId=00000000-0000-4000-8000-0000000000e3"
# 200: "durationMinutes": 60 e slots 08:00, 09:00, 10:00, 11:00, 14:00 … 17:00

curl -i -X POST http://localhost:3000/appointments \
  -H "content-type: application/json" \
  -d '{"professionalId":"00000000-0000-4000-8000-0000000000a1","patientName":"Paciente Fictício Retorno","startsAt":"2027-01-11T09:30","serviceId":"00000000-0000-4000-8000-0000000000e2"}'
# 201: "startsAt": "2027-01-11T09:30:00-03:00", "endsAt": "2027-01-11T09:45:00-03:00"
```

Com `serviceId`, o `201` devolve também `"serviceId"`, que fica gravado na consulta. `serviceId` inexistente gera `404 { "error": "NOT_FOUND", "reason": "serviço não encontrado" }`; um serviço que o profissional não atende gera `422 { "error": "SLOT_NOT_ALLOWED", "reason": "profissional não atende este serviço" }`.

### Consultas e estrutura do dia (usadas pela linha do tempo)

`GET /professionals/:id/appointments?from&to`: consultas `SCHEDULED` do profissional no período, em ordem, no fuso da clínica (`serviceId`/`serviceName` são `null` quando a consulta usou a duração padrão). Mesma validação e mesmos erros (`400`, `404`) da disponibilidade.

```bash
curl "http://localhost:3000/professionals/00000000-0000-4000-8000-0000000000a1/appointments?from=2027-01-11&to=2027-01-12"
```

```json
[
  { "id": "00000000-0000-4000-8000-0000000000d1", "professionalId": "00000000-0000-4000-8000-0000000000a1", "patientName": "Paciente Fictício 1", "serviceId": null, "serviceName": null, "startsAt": "2027-01-11T09:00:00-03:00", "endsAt": "2027-01-11T09:30:00-03:00", "status": "SCHEDULED" },
  { "id": "00000000-0000-4000-8000-0000000000d2", "professionalId": "00000000-0000-4000-8000-0000000000a1", "patientName": "Paciente Fictício 2", "serviceId": null, "serviceName": null, "startsAt": "2027-01-11T10:00:00-03:00", "endsAt": "2027-01-11T10:30:00-03:00", "status": "SCHEDULED" }
]
```

`GET /professionals/:id/schedule?from&to`: por dia, o expediente (`hours`), os bloqueios de trecho com nome (`breaks`), o bloqueio de dia inteiro e de quem é (`closed: { reason, by: "clinic" | "professional" }`) e `period: "past" | "not_open"` (dia antes de hoje ou além do horizonte). Vem de uma função pura à parte (`src/domain/day-schedule.ts`, com `now` injetado); o motor e a rota de disponibilidade não mudaram.

```bash
curl "http://localhost:3000/professionals/00000000-0000-4000-8000-0000000000a1/schedule?from=2027-01-12&to=2027-01-13"
```

```json
{
  "professionalId": "00000000-0000-4000-8000-0000000000a1",
  "timezone": "America/Sao_Paulo",
  "days": [
    { "date": "2027-01-12", "hours": [{ "start": "08:00", "end": "12:00" }, { "start": "14:00", "end": "18:00" }], "breaks": [] },
    { "date": "2027-01-13", "hours": [{ "start": "08:00", "end": "12:00" }, { "start": "14:00", "end": "18:00" }], "breaks": [{ "start": "14:00", "end": "16:00", "reason": "Reunião" }] }
  ]
}
```

### Cancelamento: `DELETE /appointments/:id`

```bash
curl -i -X DELETE http://localhost:3000/appointments/4dd4422a-f6e8-40d0-9ddd-61a7281bc84b
```

`200 OK`. O horário volta na hora a aparecer em `GET availability`:

```json
{ "id": "4dd4422a-f6e8-40d0-9ddd-61a7281bc84b", "status": "CANCELED" }
```

A operação é idempotente: repetir o `DELETE` no mesmo `id` devolve o mesmo `200` com `"status": "CANCELED"`.

### Concorrência: duas marcações simultâneas no mesmo horário

```bash
for i in 1 2; do
  curl -s -o /dev/null -w "%{http_code}\n" -X POST http://localhost:3000/appointments \
    -H "content-type: application/json" \
    -d '{"professionalId":"00000000-0000-4000-8000-0000000000a1","patientName":"Paciente Fictício '$i'","startsAt":"2027-01-14T09:00"}' &
done; wait
```

Saída: um `201` e um `409`, em qualquer ordem. A perdedora recebe:

```json
{ "error": "CONFLICT", "reason": "horário já ocupado" }
```
