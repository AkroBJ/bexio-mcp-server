import { describe, it, expect, vi, afterEach } from "vitest";

/**
 * BEXIO_READ_ONLY / BEXIO_ALLOW_TOOLS / BEXIO_DENY_TOOLS (upstream PR #37) are read at
 * module load, so each case loads a fresh copy of the registry.
 */
async function loadRegistry(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import("./tools/index.js");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("tool filters", () => {
  it("read-only: no write tool is announced or callable, also over HTTP", async () => {
    const reg = await loadRegistry({ BEXIO_READ_ONLY: "1" });
    const names = reg.getAllToolDefinitions().map((d) => d.name);
    expect(names).toContain("list_invoices");
    expect(names).not.toContain("create_invoice");
    expect(reg.getHandler("create_invoice")).toBeUndefined();
    const http = reg.createHandlerRegistry();
    expect(http.has("list_invoices")).toBe(true);
    // Was served: createHandlerRegistry iterated every handler, ignoring the filters.
    expect(http.has("create_invoice")).toBe(false);
    expect(http.has("create_outgoing_payment")).toBe(false);
    expect(http.has("delete_contact")).toBe(false);
  });

  it("read-only + allow list grants exactly the named writes", async () => {
    const reg = await loadRegistry({ BEXIO_READ_ONLY: "true", BEXIO_ALLOW_TOOLS: "create_invoice" });
    const http = reg.createHandlerRegistry();
    expect(http.has("create_invoice")).toBe(true);
    expect(http.has("send_invoice")).toBe(false);
  });

  it("deny list wins everywhere", async () => {
    const reg = await loadRegistry({ BEXIO_DENY_TOOLS: "send_invoice, create_outgoing_payment" });
    expect(reg.getAllToolDefinitions().some((d) => d.name === "send_invoice")).toBe(false);
    expect(reg.getHandler("send_invoice")).toBeUndefined();
    const http = reg.createHandlerRegistry();
    expect(http.has("send_invoice")).toBe(false);
    expect(http.has("create_outgoing_payment")).toBe(false);
    expect(http.has("create_invoice")).toBe(true);
  });

  it("every announced tool has a handler and every handler is announced", async () => {
    const reg = await loadRegistry({});
    const defs = reg.getAllToolDefinitions().map((d) => d.name);
    const http = [...reg.createHandlerRegistry().keys()];
    expect(new Set(defs).size).toBe(defs.length); // no duplicate names
    expect(http.sort()).toEqual([...defs].sort());
  });
});
