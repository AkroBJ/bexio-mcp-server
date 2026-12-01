import { describe, it, expect, beforeAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { companyManager } from "./company-manager.js";
import { BexioMcpServer } from "./server.js";

/**
 * End to end through the real MCP SDK: tools/list advertises the parameters, and
 * tools/call delivers the client's arguments to the handler and on to the bexio
 * request (#2 regression guard; also covers the zod 4 upgrade of the arg parsing).
 */
const calls: Array<{ method: string; endpoint: string; params?: unknown; data?: unknown }> = [];
let client: Client;

beforeAll(async () => {
  companyManager.init({ baseUrl: "https://api.bexio.com/2.0", tokens: [{ label: "default", token: "t" }] });
  const bexio = companyManager.getActiveClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (bexio as any).makeRequest = async (method: string, endpoint: string, params?: unknown, data?: unknown) => {
    calls.push({ method, endpoint, params, data });
    return { id: 99, ok: true };
  };
  const server = new BexioMcpServer();
  server.initialize();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (server as any).server.connect(serverTransport);
  client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);
});

describe("MCP SDK end to end", () => {
  it("advertises parameters and annotations", async () => {
    const { tools } = await client.listTools();
    const contact = tools.find((t) => t.name === "get_contact")!;
    expect(contact.inputSchema.properties).toHaveProperty("contact_id");
    expect(contact.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "delete_contact")!.annotations?.destructiveHint).toBe(true);
  });

  it("delivers arguments (incl. stringified numbers) to the bexio request", async () => {
    calls.length = 0;
    const res = await client.callTool({ name: "get_contact", arguments: { contact_id: "170" } });
    expect(res.isError).toBeFalsy();
    expect(calls[0]).toMatchObject({ method: "GET", endpoint: "/contact/170" });
  });

  it("passes nested free-form objects through", async () => {
    calls.length = 0;
    await client.callTool({
      name: "create_note",
      arguments: { user_id: 1, event_start: "2026-01-01 10:00:00", subject: "Hi", contact_id: 8 },
    });
    expect(calls[0]).toMatchObject({ method: "POST", endpoint: "/note" });
    expect(calls[0]!.data).toMatchObject({ user_id: 1, subject: "Hi", contact_id: 8 });
  });

  it("reports validation errors as tool errors, not protocol crashes", async () => {
    const res = await client.callTool({ name: "get_contact", arguments: {} });
    expect(res.isError).toBe(true);
  });
});
