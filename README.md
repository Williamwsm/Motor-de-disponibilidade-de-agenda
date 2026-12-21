Motor de disponibilidade de agenda
Desafio técnico da Analu — vaga de Software Engineer Intern.
Stack: TypeScript · Bun · Hono · Drizzle ORM · PostgreSQL (testes de integração com PGlite).
A maioria dos sistemas de agendamento é um CRUD com uma grade de horários por cima. Este projeto inverte a prioridade: o coração é o motor de disponibilidade — a função que, dado um profissional, um serviço e uma data, responde quais horários podem ser agendados sem conflito, e por que os outros não podem. A API e a interface existem para expor esse motor, não o contrário.

1. O desafio
Uma clínica precisa agendar consultas sem nunca marcar duas pessoas no mesmo horário com o mesmo profissional. Parece simples até as regras entrarem:
cada profissional tem uma jornada própria por dia da semana (quem atende só à tarde não tem horário de manhã);
dentro da jornada há intervalo de almoço;
pode haver folga pontual num dia específico, mesmo sendo dia de trabalho;
cada serviço tem duração própria (uma consulta de 45 min e um retorno de 15 min ocupam a agenda de formas diferentes);
entre atendimentos pode ser exigido um buffer (tempo de respiro/preparo);
existe antecedência mínima: não se agenda para daqui a 5 minutos, nem para o passado;
os horários oferecidos seguem uma grade (passo fixo), não qualquer minuto solto;
tudo isso acontece num fuso (America/Sao_Paulo), com os instantes guardados em UTC;
cancelar libera o horário para outra pessoa;
e o requisito que separa um exercício de um sistema: duas requisições simultâneas para o mesmo horário não podem as duas vencer.
O desafio, então, não é desenhar uma tela bonita nem um CRUD completo. É modelar essas regras de forma correta, testável e defensável — e deixar claro o que ficou de fora e por quê (seção 8).
Como o motor responde
Para uma data e um serviço, o motor cruza jornada, almoço, folgas e agendamentos existentes e produz os horários de início válidos na grade. Cada horário recusado tem um motivo nomeado (fora da jornada, almoço, folga, conflito com agendamento existente, antecedência insuficiente, não cabe antes do fim do expediente etc.) — a recusa não é um false mudo, é uma explicação que a interface pode mostrar e o teste pode assertar.
A mesma lógica alimenta a visão do dia (montarDia): em vez de só listar slots livres, o dia é montado como uma sequência de blocos — livre, ocupado, almoço, folga — para a recepção enxergar o dia inteiro de uma vez, não apenas o que sobrou dele.

2. A interface
A UI (src/http/ui.html, servida pela própria API, sem build separado) foi desenhada como ferramenta de recepção, não como demonstração do motor:
Visão de dia em linha do tempo, uma coluna por profissional, com blocos proporcionais à duração e vazios clicáveis rotulados pelo que cabe neles. Horários ocupados continuam visíveis — sumir com eles esconde o dia real da clínica.
Fluxo guiado de agendamento: profissional → serviço → horário → confirmar, com resumo antes de gravar. Clicar num horário seleciona; nada é agendado sem confirmação explícita, e o paciente nunca vem pré-preenchido.
Visão de semana com navegação e seleção de dia, para responder "como está a semana?" sem abrir dia por dia.
Estados vazios e erros com nome: feriado (Natal, Confraternização Universal), folga/ausência (ex.: congresso), almoço e fora de expediente aparecem nomeados na linha do tempo, e o contador do dia diz quantas consultas, quantas vagas e qual o próximo horário livre.
Responsivo: no celular a agenda vira uma coluna por vez e a semana rola horizontalmente.
O que a interface deliberadamente não faz: campo livre de data/hora fora da grade (um "13:17" silencioso furaria a regra que o motor garante), status além de agendado/cancelado e lista de espera — ver seção 8.

3. As regras do motor
Regra
Comportamento
Jornada
Por profissional e dia da semana; fora dela, nenhum horário é oferecido.
Almoço
Intervalo dentro da jornada que bloqueia inícios e também serviços que invadiriam o intervalo.
Folga pontual
Bloqueia o dia inteiro daquele profissional, mesmo em dia de jornada.
Duração do serviço
O horário só é válido se o serviço inteiro cabe antes do próximo bloqueio (almoço, agendamento, fim da jornada).
Buffer
Tempo mínimo entre o fim de um atendimento e o início do próximo, quando configurado.
Antecedência mínima
Inícios no passado ou perto demais do "agora" são recusados com motivo.
Grade
Inícios apenas nos passos da grade configurada — nada de minutos arbitrários.
Fuso
Regras avaliadas em America/Sao_Paulo; instantes persistidos em UTC (timestamptz). Viradas de horário de verão são cobertas por teste.
Cancelamento
Libera o intervalo imediatamente para novos agendamentos.
Concorrência
Dupla marcação é impossível mesmo sob requisições simultâneas — ver seção 5.
O relógio é injetável: o motor recebe o "agora" como parâmetro em vez de ler o relógio do sistema. É isso que torna antecedência, passado e DST testáveis sem esperar o tempo passar nem mockar o mundo.

4. A API
Base local: http://localhost:3000. Erros seguem um formato único, com código HTTP coerente: 400 validação, 404 recurso inexistente, 409 conflito de horário, 422 regra de negócio recusada com motivo.
Rota
O que faz
GET /professionals
Lista profissionais e seus serviços.
GET /professionals/:id/availability?date=AAAA-MM-DD&serviceId=...
Horários de início válidos para o serviço na data.
GET /professionals/:id/schedule?date=AAAA-MM-DD
O dia montado em blocos (livre, ocupado, almoço, folga) para a UI.
POST /appointments
Cria agendamento; recusa com motivo se o horário não for válido.
DELETE /appointments/:id
Cancela e libera o horário.
GET /appointments
Lista agendamentos.
Exemplos (use uma data futura em dia útil — a antecedência mínima recusa o passado, então exemplos com data fixa expiram; abaixo, uma segunda-feira):
# disponibilidade
curl "http://localhost:3000/professionals/<id>/availability?date=2027-01-11&serviceId=<id>"

# dia montado para a interface
curl "http://localhost:3000/professionals/<id>/schedule?date=2027-01-11"

# criar agendamento
curl -X POST http://localhost:3000/appointments \
  -H "Content-Type: application/json" \
  -d '{"professionalId":"<id>","serviceId":"<id>","patientName":"Paciente Exemplo","startsAt":"2027-01-11T14:00:00-03:00"}'

5. Decisões de arquitetura
Domínio puro, sem I/O. src/domain/availability-engine.ts (disponibilidade e recusas), src/domain/day-schedule.ts (montarDia, os blocos do dia) e src/domain/timezone.ts não conhecem banco, HTTP nem relógio do sistema. Regra de negócio se testa chamando função, não subindo servidor.
A garantia final mora no banco. Antes de gravar, a aplicação faz uma pré-checagem amigável para devolver um erro explicável. Mas quem impede a dupla marcação de verdade é uma constraint de exclusão no PostgreSQL (EXCLUDE USING gist sobre profissional + intervalo): mesmo que duas requisições passem juntas pela pré-checagem, o banco aceita uma e rejeita a outra. Há teste de concorrência provando isso — não é uma promessa, é um comportamento verificado.
Repositório isolando o ORM. src/db/repository.ts concentra o acesso via Drizzle; domínio e HTTP não montam query. Trocar o ORM ou o banco não toca nas regras.
HTTP fino. Hono só valida entrada com Zod (src/http/schemas.ts), chama domínio/repositório e traduz resultado em status. Nenhuma regra de agenda mora na rota.
Seed idempotente. bun run db:seed pode rodar duas vezes sem duplicar profissionais/serviços (upsert por nome, com teste). Quem clona o projeto não precisa pensar em ordem de execução nem limpar o banco para recomeçar.
UI em um arquivo, servida pela API. Sem framework de front nem etapa de build: o desafio avalia o motor, e a interface precisa ser honesta e usável sem virar um segundo projeto para manter.

6. Testes
62 testes em 5 arquivos, rodando no CI a cada push/PR (typecheck + bun test, sem precisar subir Postgres):
tests/domain/availability-engine.test.ts — as regras do motor: jornada, almoço, folga, duração que não cabe, buffer, antecedência, grade, cancelamento liberando horário e viradas de DST.
tests/domain/day-schedule.test.ts — a montagem dos blocos do dia.
tests/integration/api.test.ts — rotas de ponta a ponta com PGlite (Postgres em memória), incluindo códigos e motivos de erro.
tests/integration/concurrency.test.ts — duas tentativas simultâneas no mesmo horário: exatamente uma vence.
tests/integration/seed.test.ts — seed rodado duas vezes não duplica.
bun test          # suíte completa
bun run typecheck # tsc --noEmit
A estratégia é proporcional ao risco: regra pura ganha teste unitário rápido; o que só o banco garante (constraint, concorrência, seed) ganha teste de integração contra um Postgres de verdade em memória, não contra mock.

7. Como rodar
Pré-requisitos: Bun e Docker (ou um PostgreSQL existente).
docker compose up -d        # Postgres local
cp .env.example .env        # ajuste DATABASE_URL se necessário
bun install
bun run db:migrate
bun run db:seed             # dados fictícios; pode rodar de novo sem duplicar
bun run dev                 # ou: bun run start
Abra http://localhost:3000 — a interface e a API são servidas pelo mesmo processo. Sem Docker, aponte DATABASE_URL no .env para um PostgreSQL existente e rode os mesmos comandos a partir de bun install.
Todos os dados semeados são fictícios (profissionais, serviços e pacientes de exemplo).

8. O que ficou de fora — e por quê
Escopo foi uma decisão, não um esquecimento. Cada item abaixo foi considerado e cortado para o motor ficar correto e defensável dentro do desafio:
Autenticação/autorização e multi-clínica (tenant) — sem isso o projeto não vai para produção, mas nada disso muda a regra de disponibilidade; entraria antes de qualquer uso real, com isolamento por clínica em todas as consultas.
Ciclo de vida completo de status (confirmada, chegou, em atendimento, concluída, faltou) — hoje só agendado/cancelado, que é o que afeta disponibilidade. Os demais status são operação da recepção e pedem guardas de tempo próprias.
Lista de espera e notificações/lembretes (WhatsApp etc.) — dependem de canal e consentimento do paciente; simular envio numa tela seria fingir uma integração que não existe.
Recorrência (toda terça às 14h) — multiplica os casos de conflito e exceção; merece desenho próprio, não um campo a mais.
Pagamento — fora do problema de agenda.
Fusos além de America/Sao_Paulo — o motor já separa regra local de instante UTC, mas jornada por fuso do profissional é outra camada de produto.
Paciente como entidade completa (cadastro, histórico, contato) — aqui o paciente é o nome no agendamento; transformar em entidade é o próximo passo natural junto com busca e histórico.
O horizonte, se o projeto continuasse: paciente como entidade, status com guardas, remarcação atômica, calendário de exceções da clínica editável, lista de espera casando especialidade/turno, e autenticação com tenant antes de qualquer dado real.

9. Uso de IA
IA foi usada como ferramenta de desenvolvimento, com divisão explícita do que foi delegado e do que foi revisado/decidido manualmente — o plano detalhado está registrado no histórico do repositório. As decisões de arquitetura, as regras do motor e a revisão do código final são do autor, que consegue explicar cada parte: domínio puro, constraint de exclusão, relógio injetável e a estratégia de testes.

Estrutura
src/
  domain/
    availability-engine.ts  # motor: horários válidos e recusas com motivo
    day-schedule.ts         # montarDia: blocos do dia para a UI
    timezone.ts             # conversão fuso local <-> UTC
    types.ts
  db/
    schema.ts               # tabelas e a constraint anti-dupla-marcação
    repository.ts           # acesso a dados (Drizzle isolado aqui)
    seed.ts                 # dados fictícios, idempotente
    index.ts
  http/
    app.ts                  # Hono: rotas + UI
    schemas.ts              # validação Zod
    ui.html                 # interface (dia, semana, fluxo guiado)
    routes/
      professionals.ts      # disponibilidade e dia montado
      appointments.ts       # criar, cancelar, listar
  index.ts                  # entrada do servidor
tests/
  domain/                   # motor e montagem do dia, sem banco
  integration/              # API, concorrência e seed com PGlite
drizzle/                    # migrações versionadas
