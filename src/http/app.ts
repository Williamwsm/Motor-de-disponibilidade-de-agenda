import { Hono } from "hono";
import type { Db } from "../db/repository";
import { appointmentsRoutes } from "./routes/appointments";
import { professionalsRoutes } from "./routes/professionals";

export interface Deps {
  db: Db;
  /** Relógio injetável (testes passam um instante fixo). */
  now: () => Date;
}

const ui = Bun.file(new URL("./ui.html", import.meta.url));

// Sem bind de porta: testado via app.request().
export function createApp({ db, now = () => new Date() }: { db: Db; now?: () => Date }) {
  const deps: Deps = { db, now };
  return new Hono()
    .get("/", () => new Response(ui))
    .get("/health", (c) => c.json({ status: "ok" }))
    .route("/professionals", professionalsRoutes(deps))
    .route("/appointments", appointmentsRoutes(deps))
    .notFound((c) => c.json({ error: "NOT_FOUND", reason: "rota não encontrada" }, 404))
    .onError((err, c) => {
      console.error(err);
      return c.json({ error: "INTERNAL_ERROR", reason: "erro interno ao processar a requisição" }, 500);
    });
}
