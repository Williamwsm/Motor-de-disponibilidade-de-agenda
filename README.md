# Motor de Disponibilidade de Agenda

Solução do desafio [Motor de disponibilidade de agenda](https://github.com/JulioPeixoto/analu-jobs/blob/main/desafios/disponibilidade-agenda.md), da Analu, para a vaga de Software Engineer Intern.

**Stack:** TypeScript (strict) · Bun · Hono + Zod · PostgreSQL + Drizzle ORM · Luxon

A maioria dos sistemas de agendamento é um CRUD com uma grade de horários por cima. Este projeto inverte a prioridade: o centro é o **motor de disponibilidade**, a função que responde quais horários um profissional tem livres e, quando um horário não pode ser marcado, **por quê**. A API e a interface existem para expor esse motor.

> Todos os dados do projeto (clínica, profissionais, pacientes, testes e exemplos) são **fictícios**. Nenhum nome, telefone ou CPF real.

**Conteúdo:** [Como rodar](#1-como-rodar) · [O problema](#2-o-problema) · [Como o motor decide](#3-como-o-motor-decide) · [Decisões](#4-decisões-de-arquitetura) · [API e exemplos](#5-a-api) · [Interface](#6-a-interface) · [Testes](#7-testes) · [Estrutura](#8-estrutura) · [O que ficou de fora](#9-o-que-ficou-de-fora-e-por-quê)

---

## 1. Como rodar

**Pré-requisitos:** [Bun](https://bun.sh) 1.x e Docker com Docker Compose (no Windows, o Docker Desktop precisa do WSL 2 e da virtualização ativa).

Com o Docker aberto e rodando:

```bash
git clone https://github.com/Williamwsm/Motor-de-disponibilidade-de-agenda.git
cd Motor-de-disponibilidade-de-agenda

bun install
cp .env.example .env
docker compose up -d --wait   # PostgreSQL 16 na porta 5433; espera o banco ficar pronto
bun run db:migrate            # tabelas e constraint contra marcação dupla
bun run db:seed               # dados fictícios
bun run start                 # http://localhost:3000
```

Abra **http://localhost:3000** para usar a interface. Para desenvolver com recarga automática, use `bun run dev`.

**Testes e tipos** não precisam de Docker nem de banco instalado:

```bash
bun test
bun run typecheck
```

A porta do banco é 5433 para não colidir com um PostgreSQL já instalado na 5432. Para mudar, ajuste `docker-compose.yml` e `.env`.

### Dados do seed

| Quem | ID | Agenda |
| --- | --- | --- |
| Clínica Exemplo Saúde | `00000000-0000-4000-8000-000000000001` | `America/Sao_Paulo`, antecedência de 120 min, horizonte de 60 dias |
| Dra. Ana Fictícia | `00000000-0000-4000-8000-0000000000a1` | seg a sex, 08–12 e 14–18; consulta de 30 min |
| Dr. Bruno Exemplo | `00000000-0000-4000-8000-0000000000b1` | ter e qui, 13–20; sáb, 08–12; consulta de 45 min |

| Serviço | ID | Duração | Quem atende |
| --- | --- | --- | --- |
| Consulta | `00000000-0000-4000-8000-0000000000e1` | 30 min | Ana e Bruno |
| Retorno | `00000000-0000-4000-8000-0000000000e2` | 15 min | Ana e Bruno |
| Procedimento | `00000000-0000-4000-8000-0000000000e3` | 60 min | Ana |

- **Bloqueios da clínica:** Natal, Ano Novo e Carnaval (08 a 10/02/2027).
- **Bloqueios dos profissionais:** Reunião da Ana (13/01/2027, 14–16) e Congresso do Bruno (25 a 29/01/2027).
- **Consultas da Ana:** 11/01/2027 às 09:00 e às 10:00, e uma cancelada em 12/01/2027 às 08:00.
- **Consulta do Bruno:** 12/01/2027 às 14:00.

### Se você estiver rodando a partir de 11/01/2027

A API usa o relógio real, então as datas acima vencem. Nesse caso, gere o seed com datas relativas a hoje:

```bash
docker compose down -v        # apaga o banco local deste projeto
docker compose up -d --wait
bun run db:migrate
bun run db:seed -- --relative
```

As consultas, a reunião e o congresso andam um número inteiro de semanas, com o mesmo dia da semana e horário. O dia 11/01/2027 dos exemplos vira a segunda-feira **posterior à próxima segunda**. Os feriados não andam.

## 2. O problema

Uma clínica precisa marcar consultas sem nunca colocar dois pacientes no mesmo horário do mesmo profissional. Parece simples até as regras entrarem:

- cada profissional tem um expediente próprio por dia da semana, com um ou vários intervalos (ex.: 08–12 e 14–18);
- há bloqueios: feriados da clínica (Natal, Carnaval) e ausências do profissional (congresso, reunião), de dia inteiro ou de parte do dia;
- cada serviço tem duração própria: uma consulta de 30 min e um procedimento de 60 min ocupam a agenda de formas diferentes;
- existe antecedência mínima (não se marca para daqui a 5 minutos) e um horizonte (a agenda abre só alguns dias à frente);
- tudo acontece no fuso da clínica, com os instantes guardados em UTC;
- cancelar libera o horário na hora;
- e o requisito que separa um exercício de um sistema: **duas marcações simultâneas para o mesmo horário não podem ser aceitas as duas**.

## 3. Como o motor decide

Um horário é livre quando passa por todas as regras, avaliadas nesta ordem:

| # | Regra | Motivo da recusa |
| --- | --- | --- |
| 1 | Respeita a antecedência mínima da clínica | `antecedência mínima não atingida` |
| 2 | Está dentro do horizonte de agendamento | `fora do horizonte de agendamento` |
| 3 | O dia não está bloqueado por inteiro | `data indisponível: Carnaval` |
| 4 | A consulta **inteira** (início + duração) cabe num intervalo do expediente | `fora do horário de atendimento` |
| 5 | Não colide com bloqueio de parte do dia | `horário indisponível: Reunião` |
| 6 | Não se sobrepõe a uma consulta marcada (canceladas não contam) | `horário já ocupado` |

A lista de horários livres sai da mesma função: o motor percorre cada intervalo do expediente em passos do tamanho da consulta (08:00, 08:30, 09:00…) e testa cada candidato com as regras acima. A regra existe em um lugar só.

## 4. Decisões de arquitetura

**Domínio puro, sem I/O.** `src/domain/` não conhece banco, HTTP nem o relógio do sistema. `availability-engine.ts` decide horários e recusas; `day-schedule.ts` descreve a estrutura de cada dia para a linha do tempo da interface; `timezone.ts` concentra a conversão entre o fuso da clínica e UTC. Regra de negócio se testa chamando função, em milissegundos.

**Relógio injetável.** Antecedência, horizonte e "o que já passou" dependem de *agora*. O motor recebe `now` como parâmetro, e a aplicação aceita uma função `now()` ao ser criada. O servidor usa o relógio real; os testes fixam o instante e são determinísticos.

**Fuso horário explícito.** O banco guarda instantes em `timestamptz` (UTC), e a clínica tem um campo `timezone`. Expediente e bloqueios ("08:00", "2027-02-08") são interpretados no fuso da clínica, e a API devolve horários com offset (`2027-01-11T08:00:00-03:00`). Isso cobre a virada de dia: 22:30 em São Paulo já é o dia seguinte em UTC.

**Horário de verão.** O Brasil não adota desde 2019, mas o motor aceita qualquer fuso IANA e segue a política *compatible* do `Temporal` do JavaScript: uma hora que não existe (02:30 no início do horário de verão) avança pelo tamanho do salto, e uma hora que acontece duas vezes usa a primeira ocorrência. Assim, um expediente 00:00–04:00 vale 3 h reais no dia da ida e 5 h no dia da volta. Os testes cobrem as duas transições em `America/New_York`.

**A garantia final mora no banco.** Checar se está livre e depois gravar tem uma janela de corrida: duas requisições podem passar juntas pela checagem. Um lock em memória só protege um processo. Por isso a regra está numa *exclusion constraint* do PostgreSQL:

```sql
EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
WHERE (status = 'SCHEDULED')
```

O banco recusa de forma atômica qualquer sobreposição, venha de onde vier. O `[)` deixa consultas encostadas (09:00–09:30 e 09:30–10:00) coexistirem, e o `WHERE` faz a consulta cancelada deixar de ocupar o horário. A aplicação checa antes pelo motor, para devolver motivos como "Carnaval"; se o banco ainda assim recusar (erro `23P01`), a resposta é `409 horário já ocupado`. Sem a constraint, o teste de concorrência falha com marcações duplicadas; com ela, exatamente uma passa.

**HTTP fino e repositório isolado.** As rotas (Hono) validam a entrada com Zod, buscam os dados, chamam o motor e gravam. Nenhuma regra de agenda mora nelas. O acesso ao banco fica em `src/db/repository.ts`, que converte linhas do banco nos tipos do domínio.

**Seed idempotente.** Os dados fictícios usam IDs fixos e `ON CONFLICT DO NOTHING`: rodar o seed de novo não duplica nada.

**Interface em um arquivo, servida pela API.** Sem framework de front nem etapa de build: o desafio avalia o motor, e a interface precisa ser honesta e usável sem virar um segundo projeto.

## 5. A API

| Rota | O que faz |
| --- | --- |
| `GET /professionals/:id/availability?from&to&serviceId` | Horários livres por dia no período, e os já ocupados. Dia bloqueado ou sem expediente vem com o motivo. |
| `POST /appointments` | Marca uma consulta ou recusa com motivo. |
| `DELETE /appointments/:id` | Cancela; o horário volta a ficar livre. Repetir devolve o mesmo resultado. |
| `GET /professionals` | Profissionais, com a clínica e os serviços que cada um atende. |
| `GET /professionals/:id/appointments?from&to` | Consultas marcadas no período, em ordem. |
| `GET /professionals/:id/schedule?from&to` | Estrutura de cada dia: expediente, bloqueios com nome, dia fechado e trechos sem marcação. |

As três primeiras são as pedidas pelo desafio; as outras três alimentam a interface. O período é de no máximo 31 dias por requisição. `serviceId` é opcional: sem ele, vale a duração padrão do profissional.

As recusas têm sempre o formato `{ "error": "...", "reason": "..." }`:

| Status | `error` | Quando |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | entrada inválida (formato, data inexistente, período invertido ou maior que 31 dias, id inválido) |
| 404 | `NOT_FOUND` | profissional, serviço, consulta ou rota inexistente |
| 409 | `CONFLICT` | horário já ocupado (pelo motor ou pela constraint do banco) |
| 422 | `SLOT_NOT_ALLOWED` | antecedência, horizonte, expediente, bloqueio, ou serviço que o profissional não atende |

### Exemplos

Os comandos usam o seed padrão e a sintaxe de Bash (no Windows, use o Git Bash).

**Consultar horários livres**

```bash
curl "http://localhost:3000/professionals/00000000-0000-4000-8000-0000000000a1/availability?from=2027-01-10&to=2027-01-13"
```

`200 OK`, com as listas abreviadas por `…`:

```json
{
  "professionalId": "00000000-0000-4000-8000-0000000000a1",
  "timezone": "America/Sao_Paulo",
  "durationMinutes": 30,
  "days": [
    { "date": "2027-01-10", "slots": [], "reason": "fora do horário de atendimento" },
    {
      "date": "2027-01-11",
      "slots": ["2027-01-11T08:00:00-03:00", "2027-01-11T08:30:00-03:00", "2027-01-11T09:30:00-03:00", "…"],
      "occupied": ["2027-01-11T09:00:00-03:00", "2027-01-11T10:00:00-03:00"]
    },
    { "date": "2027-01-12", "slots": ["2027-01-12T08:00:00-03:00", "…"] },
    { "date": "2027-01-13", "slots": ["…", "2027-01-13T11:30:00-03:00", "2027-01-13T16:00:00-03:00", "…"] }
  ]
}
```

Dia 10 é domingo. No dia 11, 09:00 e 10:00 estão ocupados. No dia 12, 08:00 está livre porque a consulta foi cancelada. No dia 13, a Reunião tira os horários das 14:00 às 16:00.

**Marcar uma consulta**

```bash
curl -i -X POST http://localhost:3000/appointments \
  -H "content-type: application/json" \
  -d '{"professionalId":"00000000-0000-4000-8000-0000000000a1","patientName":"Paciente Fictício Exemplo","startsAt":"2027-01-11T11:00"}'
```

`201 Created`:

```json
{
  "id": "b8457c33-9ba0-45bd-9289-45ca38a4988c",
  "professionalId": "00000000-0000-4000-8000-0000000000a1",
  "patientName": "Paciente Fictício Exemplo",
  "status": "SCHEDULED",
  "startsAt": "2027-01-11T11:00:00-03:00",
  "endsAt": "2027-01-11T11:30:00-03:00"
}
```

`startsAt` aceita a hora local da clínica, como acima, ou um instante com offset (`2027-01-11T14:00:00Z`). Para usar a duração de um serviço, envie também `serviceId`.

**Recusas**, com o mesmo comando e outro `startsAt`:

| `startsAt` | Status | `reason` |
| --- | --- | --- |
| `2027-01-11T11:00` (repetido) | 409 | `horário já ocupado` |
| `2027-02-09T09:00` | 422 | `data indisponível: Carnaval` |
| `2027-01-13T14:30` | 422 | `horário indisponível: Reunião` |
| `2027-01-12T17:45` (terminaria às 18:15) | 422 | `fora do horário de atendimento` |

**Cancelar**, com o `id` devolvido na marcação:

```bash
curl -i -X DELETE http://localhost:3000/appointments/b8457c33-9ba0-45bd-9289-45ca38a4988c
```

`200 OK`:

```json
{ "id": "b8457c33-9ba0-45bd-9289-45ca38a4988c", "status": "CANCELED" }
```

## 6. A interface

A interface (`src/http/ui.html`) foi desenhada como ferramenta de recepção:

- **Dia em linha do tempo:** uma coluna por profissional, com blocos proporcionais à duração. Consultas, intervalos, bloqueios e trechos sem marcação aparecem com nome, e os trechos livres são clicáveis.
- **Semana:** resumo dos 7 dias, para responder "como está a semana?" sem abrir dia por dia.
- **Marcação guiada:** profissional, serviço, horário, paciente e confirmação. Nada é marcado sem confirmação explícita.
- **Recusas legíveis:** os motivos da API aparecem em português. Se o horário acabou de ser ocupado, a interface sugere o próximo livre.
- **Cancelamento confirmado:** o detalhe da consulta pede confirmação antes de cancelar.
- **Modo demonstração:** em **http://localhost:3000/?demo=1**, um botão no painel de marcação simula duas pessoas disputando o mesmo horário.

Horários, recusas e limites vêm todos da API.

## 7. Testes

São 64 testes em 5 arquivos, rodando no CI a cada push e pull request, junto com a checagem de tipos:

- `tests/domain/availability-engine.test.ts`: as regras do motor e seus casos de borda (consulta que começa no expediente e termina fora, bloqueio parcial, consulta cancelada liberando o horário, antecedência, horizonte, domingo, Carnaval, sobreposição parcial, virada de dia em UTC, durações diferentes e horário de verão).
- `tests/domain/day-schedule.test.ts`: a estrutura do dia e seus limites.
- `tests/integration/api.test.ts`: as rotas de ponta a ponta, com status e motivos de erro.
- `tests/integration/concurrency.test.ts`: marcações simultâneas no mesmo horário; exatamente uma vence.
- `tests/integration/seed.test.ts`: datas determinísticas, deslocamento das consultas e feriados fixos.

Os testes de integração usam [PGlite](https://pglite.dev), um PostgreSQL compilado para WebAssembly, com as mesmas migrations. Constraint, `btree_gist` e `timestamptz` são testados de verdade, não contra um mock. O PGlite tem uma conexão só, então ali a corrida acontece pela intercalação das requisições. A suíte também passa inteira contra o PostgreSQL 16 do `docker-compose.yml`, com conexões paralelas de verdade.

Para testar com conexões paralelas num PostgreSQL comum, use um banco **só de testes**, porque as tabelas são esvaziadas:

```bash
docker compose exec postgres createdb -U agenda agenda_test
TEST_DATABASE_URL=postgres://agenda:agenda@localhost:5433/agenda_test bun test
```

## 8. Estrutura

```text
src/
  domain/
    availability-engine.ts  motor: horários livres e recusas com motivo
    day-schedule.ts         estrutura de cada dia para a linha do tempo
    timezone.ts             conversão entre fuso da clínica e UTC
    types.ts
  db/
    schema.ts               tabelas
    repository.ts           acesso a dados (linhas -> tipos do domínio)
    seed.ts                 dados fictícios, idempotente
  http/
    app.ts                  aplicação Hono: rotas e interface
    schemas.ts              validação Zod
    ui.html                 interface
    routes/                 profissionais e consultas
drizzle/                    migrations SQL (a 0001 cria a constraint contra marcação dupla)
tests/
  domain/                   motor e estrutura do dia, sem banco
  integration/              API, concorrência e seed
```

## 9. O que ficou de fora, e por quê

O enunciado pede o básico bem feito antes dos bônus. Dos bônus, fiz a proteção contra concorrência e os serviços com durações diferentes. Ficaram de fora:

- **Encaixe fora das regras.** Não há como forçar uma consulta fora do expediente ou sobre um bloqueio; isso seria uma rota administrativa à parte, com registro de quem autorizou.
- **OpenAPI ou coleção do Postman.** Os exemplos da seção 5 cobrem as três rotas pedidas.
- **Autenticação e isolamento por clínica.** Não mudam a regra de disponibilidade, mas entrariam antes de qualquer uso real.
- **Intervalo (buffer) entre consultas.** Seria mais uma regra no motor, com seu próprio motivo de recusa.
- **Cadastro pela interface.** Clínicas, profissionais, expediente e bloqueios entram pelo seed.
- **Paciente como entidade, remarcação, recorrência e lista de espera.** Aqui o paciente é o nome na consulta, e remarcar é cancelar e marcar de novo.

### Limitações conhecidas

- **Erro 500 sob disputa intensa (teórico).** Com conexões paralelas, o PostgreSQL pode encerrar uma das marcações concorrentes por deadlock (`40P01`), que a API não trata: não haveria marcação dupla, mas essa requisição receberia `500` em vez de `409`. Não aconteceu em 10 execuções do teste de concorrência (10 marcações simultâneas) contra o PostgreSQL real.
- **Dia passado ou além do horizonte.** A consulta de disponibilidade devolve `slots: []` sem `reason`; o motivo aparece ao tentar marcar.
- **Horário fora da grade.** O `POST` aceita um início como 08:07, se a consulta couber e o horário estiver livre.
