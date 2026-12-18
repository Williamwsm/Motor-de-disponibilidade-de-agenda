# Motor de Disponibilidade de Agenda

Motor de disponibilidade de agenda médica: regra de negócio pura e testável, API fina (Hono + Zod) e PostgreSQL + Drizzle ORM.

> Todos os dados usados no projeto (seed, testes, exemplos) são **100% fictícios**.

## Requisitos

- [Bun](https://bun.sh) 1.x
- Docker (para o PostgreSQL 16 local)

## Comandos

```bash
bun install          # dependências
bun run dev          # servidor em modo watch (porta 3000, ou PORT)
bun test             # testes
bun run typecheck    # checagem de tipos (tsc --noEmit)
```

Banco de dados (PostgreSQL 16 na porta **5433** do host, para não colidir com um Postgres local na 5432):

```bash
cp .env.example .env
docker compose up -d   # aguarde o healthcheck ficar "healthy"
bun run db:migrate     # aplica as migrations de drizzle/
bun run db:seed        # dados 100% fictícios; idempotente (pode rodar mais de uma vez)
```

Verificação rápida: `curl http://localhost:3000/health` → `{"status":"ok"}`.

*README completo na etapa final do projeto.*
