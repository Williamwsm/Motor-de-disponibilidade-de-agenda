# Motor de Disponibilidade de Agenda

Desafio técnico da [Analu](https://github.com/JulioPeixoto/analu-jobs/blob/main/desafios/disponibilidade-agenda.md), vaga de Software Engineer Intern.

**Stack:** TypeScript (strict) · Bun · Hono + Zod · PostgreSQL + Drizzle ORM · Luxon

A maioria dos sistemas de agendamento é um CRUD com uma grade de horários por cima. Este projeto inverte a prioridade: o centro é o **motor de disponibilidade**, a função que responde quais horários um profissional tem livres e, quando um horário não pode ser marcado, **por quê**. A API e a interface existem para expor esse motor.

> Todos os dados do projeto (clínica, profissionais, pacientes, testes e exemplos) são **fictícios**. Nenhum nome, telefone ou CPF real.

---

## 1. O problema

Uma clínica precisa marcar consultas sem nunca colocar dois pacientes no mesmo horário do mesmo profissional. Parece simples até as regras entrarem:

- cada profissional tem um expediente próprio por dia da semana, com um ou vários intervalos (ex.: 08–12 e 14–18);
- há bloqueios: feriados da clínica (Natal, Carnaval) e ausências do profissional (congresso, reunião), de dia inteiro ou de parte do dia;
- cada serviço tem duração própria: uma consulta de 30 min e um procedimento de 60 min ocupam a agenda de formas diferentes;
- existe antecedência mínima (não se marca para daqui a 5 minutos) e um horizonte (a agenda abre só alguns dias à frente);
- tudo acontece no fuso da clínica, com os instantes guardados em UTC;
- cancelar libera o horário na hora;
- e o requisito que separa um exercício de um sistema: **duas marcações simultâneas para o mesmo horário não podem ser aceitas as duas**.

## 2. Como o motor decide

Um horário é livre quando, nesta ordem:

| # | Regra | Motivo da recusa |
| --- | --- | --- |
| 1 | Respeita a antecedência mínima da clínica | `antecedência mínima não atingida` |
| 2 | Está dentro do horizonte de agendamento | `fora do horizonte de agendamento` |
| 3 | O dia não está bloqueado por inteiro | `data indisponível: Carnaval` |
| 4 | A consulta **inteira** (início + duração) cabe num intervalo do expediente | `fora do horário de atendimento` |
| 5 | Não colide com bloqueio de parte do dia | `horário indisponível: Reunião` |
| 6 | Não se sobrepõe a uma consulta marcada (canceladas não contam) | `horário já ocupado` |

A recusa nunca é um `false` mudo: é um motivo em português, que a interface mostra e o teste confere.

A lista de horários livres sai da mesma função: o motor percorre cada intervalo do expediente em passos do tamanho da consulta (08:00, 08:30, 09:00…) e testa cada candidato com a regra acima. A regra existe em um lugar só.

## 3. Decisões de arquitetura

**Domínio puro, sem I/O.** `src/domain/` não conhece banco, HTTP nem o relógio do sistema. `availability-engine.ts` decide horários e recusas; `day-schedule.ts` descreve a estrutura de cada dia para a linha do tempo da interface; `timezone.ts` é o único arquivo que converte datas. Regra de negócio se testa chamando função, em milissegundos.

**Relógio injetável.** Antecedência, horizonte e "o que já passou" dependem de *agora*. O motor recebe `now` como parâmetro, e a aplicação recebe uma função `now()` ao ser criada. Só o ponto de entrada do servidor usa o relógio real; os testes fixam o instante e são determinísticos.

**Fuso horário explícito.** O banco guarda instantes em `timestamptz` (UTC), e a clínica tem um campo `timezone`. Expediente e bloqueios ("08:00", "2027-02-08") são interpretados no fuso da clínica, e a API devolve horários com offset (`2027-01-11T08:00:00-03:00`). Isso cobre a virada de dia (22:30 em São Paulo já é o dia seguinte em UTC).

**Horário de verão.** O Brasil não adota desde 2019, mas o motor aceita qualquer fuso IANA e segue a política *compatible* do `Temporal` do JavaScript: uma hora que não existe (02:30 no início do horário de verão) avança pelo tamanho do salto, e uma hora que acontece duas vezes usa a primeira ocorrência. Assim, um expediente 00:00–04:00 vale 3 h reais no dia da ida e 5 h no dia da volta, sem horário fantasma. Os testes cobrem as duas transições em `America/New_York`.

**A garantia final mora no banco.** Checar se está livre e depois gravar tem uma janela de corrida: duas requisições podem passar juntas pela checagem. Um lock em memória só protege um processo. Por isso a regra está numa *exclusion constraint* do PostgreSQL:

```sql
EXCLUDE USING gist (professional_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
WHERE (status = 'SCHEDULED')
```

O banco recusa de forma atômica qualquer sobreposição, venha de onde vier. O `[)` deixa consultas encostadas (09:00–09:30 e 09:30–10:00) coexistirem, e o `WHERE` faz a consulta cancelada deixar de ocupar o horário. A aplicação checa antes pelo motor, para devolver motivos como "Carnaval"; se o banco ainda assim recusar (erro `23P01`), a resposta é `409 horário já ocupado`. Há teste de concorrência provando isso: sem a constraint ele falha com marcações duplicadas, e com ela exatamente uma passa.

**HTTP fino e repositório isolado.** As rotas (Hono) validam a entrada com Zod, buscam os dados, chamam o motor e gravam. Nenhuma regra de agenda mora nelas. O acesso ao banco fica em `src/db/repository.ts`, que converte linhas do banco nos tipos do domínio.

**Seed idempotente.** Os dados fictícios usam IDs fixos e `ON CONFLICT DO NOTHING`: rodar o seed de novo não duplica nada. Para demonstração, as consultas podem ser deslocadas para a semana seguinte à data atual, enquanto os feriados ficam nas datas reais.

**Interface em um arquivo, servida pela API.** Sem framework de front nem etapa de build: o desafio avalia o motor, e a interface precisa ser honesta e usável sem virar um segundo projeto.

## 4. A API

Todas as respostas de erro têm o mesmo formato, `{ "error": "...", "reason": "..." }`:

| Status | `error` | Quando |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | entrada inválida (formato, data inexistente, período invertido ou maior que 31 dias, id inválido) |
| 404 | `NOT_FOUND` | profissional, serviço, consulta ou rota inexistente |
| 409 | `CONFLICT` | horário já ocupado (pelo motor ou pela constraint do banco) |
| 422 | `SLOT_NOT_ALLOWED` | antecedência, horizonte, expediente, bloqueio, ou serviço que o profissional não atende |

| Rota | O que faz |
| --- | --- |
| `GET /professionals/:id/availability?from&to&serviceId` | Horários livres por dia no período, e os já ocupados. Dia bloqueado ou sem expediente vem com o motivo. |
| `POST /appointments` | Marca uma consulta ou recusa com motivo. Aceita hora local da clínica ou instante com offset. |
| `DELETE /appointments/:id` | Cancela; o horário volta a ficar livre na hora. Repetir devolve o mesmo resultado. |
| `GET /professionals` | Profissionais, com a clínica e os serviços que cada um atende. |
| `GET /professionals/:id/appointments?from&to` | Consultas marcadas no período, em ordem. |
| `GET /professionals/:id/schedule?from&to` | Estrutura de cada dia: expediente, bloqueios com nome, dia fechado e trechos sem marcação (passado, antecedência, fim da janela). |

As três primeiras são as pedidas pelo desafio; as outras três alimentam a interface. `serviceId` é opcional: sem ele, vale a duração padrão do profissional.

Exemplo de recusa, ao tentar marcar no Carnaval:

```json
{ "error": "SLOT_NOT_ALLOWED", "reason": "data indisponível: Carnaval" }
```

## 5. A interface

A interface (`src/http/ui.html`) foi desenhada como ferramenta de recepção:

- **Dia em linha do tempo:** uma coluna por profissional, com blocos proporcionais à duração. Consultas, intervalos, bloqueios ("Reunião", "Natal — clínica fechada") e trechos sem marcação ("Horário já passado", "Antecedência mínima", "Agenda ainda não aberta") aparecem com nome. Os trechos livres são clicáveis e dizem quantas vagas cabem neles.
- **Semana:** resumo dos 7 dias, para responder "como está a semana?" sem abrir dia por dia.
- **Marcação guiada:** profissional, serviço, horário, paciente e confirmação, com resumo antes de gravar. Escolher um horário só seleciona; nada é marcado sem confirmação explícita, e o nome do paciente nunca vem preenchido.
- **Recusas legíveis:** os motivos da API aparecem em português, junto ao campo quando é o caso. Se o horário acabou de ser ocupado, a interface sugere o próximo livre.
- **Cancelamento confirmado:** o detalhe da consulta pede confirmação antes de cancelar.
- **Responsiva e acessível:** ocupa a tela inteira no desktop, mostra um profissional por vez no celular, tem tema claro e escuro e pode ser usada pelo teclado.
- **Modo demonstração:** um botão opcional simula duas pessoas disputando o mesmo horário e mostra que só uma consegue.

A interface não repete nenhuma regra: horários, recusas e limites vêm todos da API.

## 6. Testes

São 64 testes em 5 arquivos, rodando no CI a cada push e pull request, junto com a checagem de tipos:

- `tests/domain/availability-engine.test.ts`: as regras do motor e seus casos de borda (consulta que começa no expediente e termina fora, bloqueio parcial, consulta cancelada liberando o horário, antecedência, horizonte, domingo, Carnaval, sobreposição parcial, virada de dia em UTC, durações diferentes e horário de verão).
- `tests/domain/day-schedule.test.ts`: a estrutura do dia e seus limites (hora atual, antecedência que atravessa a meia-noite, fim da janela).
- `tests/integration/api.test.ts`: as rotas de ponta a ponta, com status e motivos de erro.
- `tests/integration/concurrency.test.ts`: marcações simultâneas no mesmo horário; exatamente uma vence.
- `tests/integration/seed.test.ts`: datas determinísticas, deslocamento das consultas e feriados fixos.

Os testes de integração usam [PGlite](https://pglite.dev), um PostgreSQL de verdade compilado para WebAssembly, com as mesmas migrations: constraint, `btree_gist` e `timestamptz` são testados contra o banco real, não contra um mock. O PGlite tem uma conexão só, então ali a corrida acontece pela intercalação das requisições; os testes também podem apontar para um PostgreSQL comum, com conexões paralelas de verdade.

## 7. Estrutura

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
drizzle/                    migrations SQL (a 0001 cria a constraint anti-marcação-dupla)
tests/
  domain/                   motor e estrutura do dia, sem banco
  integration/              API, concorrência e seed, com PostgreSQL em memória
```

## 8. O que ficou de fora, e por quê

Escopo foi uma decisão, não um esquecimento:

- **Autenticação e multi-clínica.** Sem isso o projeto não vai para produção, mas nada disso muda a regra de disponibilidade. Entraria antes de qualquer uso real, com isolamento por clínica em todas as consultas.
- **Intervalo (buffer) entre consultas.** A grade não reserva tempo de preparo entre atendimentos; seria mais uma regra no motor, com seu próprio motivo de recusa.
- **Cadastro pela interface.** Clínicas, profissionais, expediente e bloqueios entram pelo seed; o desafio pede as rotas de agenda.
- **Status além de marcada e cancelada.** Confirmada, chegou, faltou e concluída são operação da recepção e não mudam a disponibilidade.
- **Remarcação, recorrência e lista de espera.** Remarcar é cancelar e marcar de novo; recorrência ("toda terça às 14h") e lista de espera multiplicam os casos de conflito e merecem desenho próprio.
- **Paciente como entidade.** Aqui o paciente é o nome na consulta. Cadastro, histórico e contato seriam o próximo passo natural.
- **Encaixe fora das regras.** Não há como forçar uma consulta fora do expediente ou sobre um bloqueio; isso seria uma rota administrativa à parte.

## 9. Uso de IA

IA foi usada como ferramenta de desenvolvimento. As decisões de arquitetura, as regras do motor e a revisão do código final são do autor, que consegue explicar cada parte: domínio puro, relógio injetável, constraint de exclusão e estratégia de testes.
