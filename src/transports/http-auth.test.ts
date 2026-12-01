import { describe, it, expect, afterEach, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { createHttpServer } from "./http.js";
import * as log from "../logger.js";
import { SERVER_VERSION } from "../version.js";

/**
 * HTTP mode serves every bexio tool. Without authentication, anyone who can reach
 * the port - and, through the permissive CORS policy, any web page open in the
 * user's browser - can read and write the company's books. BEXIO_HTTP_TOKEN turns
 * on bearer auth; without it the server still starts (non-breaking) but says loudly
 * what is exposed.
 */
const TOKEN = "s3cret-token-for-tests-0123456789";
const LIST = { jsonrpc: "2.0", id: 1, method: "tools/list" };
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});

describe("HTTP bearer auth (BEXIO_HTTP_TOKEN)", () => {
  it("rejects calls without the token, accepts the right one", async () => {
    app = await createHttpServer({ host: "127.0.0.1", port: 0, authToken: TOKEN });
    const none = await app.inject({ method: "POST", url: "/mcp", payload: LIST });
    const wrong = await app.inject({
      method: "POST",
      url: "/mcp",
      payload: LIST,
      headers: { authorization: "Bearer not-the-token" },
    });
    const right = await app.inject({
      method: "POST",
      url: "/mcp",
      payload: LIST,
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(none.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(right.statusCode).toBe(200);
    expect(right.json().result.tools.length).toBeGreaterThan(100);
  });

  it.each([
    ["POST", "/tools/call", { name: "ping" }],
    ["POST", "/n8n/call", { tool: "ping" }],
    ["GET", "/tools", undefined],
  ] as const)("protects %s %s", async (method, url, payload) => {
    app = await createHttpServer({ host: "127.0.0.1", port: 0, authToken: TOKEN });
    const res = await app.inject({ method, url, payload });
    expect(res.statusCode).toBe(401);
  });

  it("leaves the health check and CORS preflight (for allowed origins) open", async () => {
    app = await createHttpServer({
      host: "127.0.0.1",
      port: 0,
      authToken: TOKEN,
      env: { BEXIO_HTTP_CORS_ORIGINS: "https://n8n.example" },
    });
    const health = await app.inject({ method: "GET", url: "/" });
    expect(health.statusCode).toBe(200);
    expect(health.json().version).toBe(SERVER_VERSION); // was hard-coded "2.0.0"
    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/mcp",
      headers: { origin: "https://n8n.example", "access-control-request-method": "POST" },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("https://n8n.example");
  });

  it("sends no CORS headers for origins that were not allowed (default: none)", async () => {
    app = await createHttpServer({ host: "127.0.0.1", port: 0, authToken: TOKEN, env: {} });
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      payload: LIST,
      headers: { origin: "https://evil.example", authorization: `Bearer ${TOKEN}` },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("refuses to listen on a network interface without a token", async () => {
    await expect(createHttpServer({ host: "0.0.0.0", port: 0, env: {} })).rejects.toThrow(/BEXIO_HTTP_TOKEN/);
  });

  it("allows it when the operator opts in explicitly, and warns", async () => {
    const warn = vi.spyOn(log.logger, "warn");
    app = await createHttpServer({ host: "0.0.0.0", port: 0, env: { BEXIO_HTTP_ALLOW_UNAUTHENTICATED: "true" } });
    const res = await app.inject({ method: "POST", url: "/mcp", payload: LIST });
    expect(res.statusCode).toBe(200);
    expect(warn.mock.calls.flat().join(" ")).toMatch(/BEXIO_HTTP_TOKEN/);
  });

  it("without a token on loopback, rejects foreign Host headers (DNS rebinding)", async () => {
    app = await createHttpServer({ host: "127.0.0.1", port: 0, env: {} });
    const local = await app.inject({ method: "POST", url: "/mcp", payload: LIST, headers: { host: "localhost:8000" } });
    const rebound = await app.inject({ method: "POST", url: "/mcp", payload: LIST, headers: { host: "evil.example:8000" } });
    expect(local.statusCode).toBe(200);
    expect(rebound.statusCode).toBe(421);
  });

  it("limits JSON-RPC batch size", async () => {
    app = await createHttpServer({ host: "127.0.0.1", port: 0, authToken: TOKEN, env: {} });
    const res = await app.inject({
      method: "POST",
      url: "/mcp",
      payload: Array.from({ length: 51 }, (_, i) => ({ ...LIST, id: i })),
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.statusCode).toBe(413);
  });
});
