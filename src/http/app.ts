import { Hono } from "hono";

// Exportado sem bind de porta para ser testado via app.request().
export const app = new Hono();

app.get("/health", (c) => c.json({ status: "ok" }));
