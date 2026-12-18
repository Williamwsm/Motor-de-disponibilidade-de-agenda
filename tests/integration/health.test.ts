import { describe, expect, test } from "bun:test";
import { app } from "../../src/http/app";

describe("GET /health", () => {
  test("responde 200 com status ok", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});
