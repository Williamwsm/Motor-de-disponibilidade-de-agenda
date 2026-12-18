# Motor de Disponibilidade de Agenda

Motor de disponibilidade de agenda médica: regra de negócio pura e testável, API fina (Hono + Zod) e PostgreSQL + Drizzle ORM.

> Todos os dados usados no projeto (seed, testes, exemplos) são **100% fictícios**.

## Requisitos

- [Bun](https://bun.sh) 1.x

## Comandos

```bash
bun install          # dependências
bun run dev          # servidor em modo watch (porta 3000, ou PORT)
bun test             # testes
bun run typecheck    # checagem de tipos (tsc --noEmit)
```

Verificação rápida: `curl http://localhost:3000/health` → `{"status":"ok"}`.

*README completo na etapa final do projeto.*
