import { describe, it, expect } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BexioClient } from "./bexio-client.js";
import { registerUIResources } from "./ui-resources.js";

/** Invoices in every kb_item_status_id bexio uses (7 Draft … 31 Unpaid). */
const INVOICES = [
  { id: 1, kb_item_status_id: 7, total: "100.00", is_valid_to: "2000-01-01" },
  { id: 2, kb_item_status_id: 8, total: "200.00", total_remaining_payments: "200.00", is_valid_to: "2000-01-01" },
  { id: 3, kb_item_status_id: 9, total: "300.00", is_valid_to: "2000-01-01" },
  { id: 4, kb_item_status_id: 16, total: "400.00", total_remaining_payments: "150.00", is_valid_to: "2999-01-01" },
  { id: 5, kb_item_status_id: 19, total: "500.00", is_valid_to: "2000-01-01" },
  { id: 6, kb_item_status_id: 31, total: "600.00", is_valid_to: "2000-01-01" },
];

function clientWith(invoices: unknown[]): BexioClient {
  const c = Object.create(BexioClient.prototype) as BexioClient;
  (c as unknown as { listAllInvoices: () => Promise<unknown[]> }).listAllInvoices = async () => invoices;
  return c;
}

describe("open / overdue invoices (seen live: drafts were counted as receivables)", () => {
  it("treats only issued, not fully paid invoices as open (8, 16, 31)", async () => {
    const open = (await clientWith(INVOICES).getOpenInvoices()) as { id: number }[];
    expect(open.map((i) => i.id)).toEqual([2, 4, 6]);
  });

  it("overdue = open and past due date; drafts, paid and cancelled never count", async () => {
    const overdue = (await clientWith(INVOICES).getOverdueInvoices()) as { id: number }[];
    expect(overdue.map((i) => i.id)).toEqual([2, 6]);
  });
});

type Handler = (args: Record<string, unknown>) => Promise<{ content: { text: string }[] }>;

/** Records the tools registerUIResources registers, without a real MCP transport. */
function fakeServer() {
  const tools = new Map<string, Handler>();
  const server = {
    registerTool: (name: string, _cfg: unknown, handler: Handler) => tools.set(name, handler),
    registerResource: () => undefined,
  } as unknown as McpServer;
  return { server, tools };
}

describe("UI panels follow the active company", () => {
  it("resolves the client per call, so select_company switches the panels too", async () => {
    const a = { getInvoice: async () => ({ id: 1, company: "A" }) } as unknown as BexioClient;
    const b = { getInvoice: async () => ({ id: 1, company: "B" }) } as unknown as BexioClient;
    let active = a;
    const { server, tools } = fakeServer();
    registerUIResources(server, () => active);

    const preview = tools.get("preview_invoice")!;
    expect(JSON.parse((await preview({ invoice_id: 1 })).content[0].text).company).toBe("A");
    active = b;
    expect(JSON.parse((await preview({ invoice_id: 1 })).content[0].text).company).toBe("B");
  });

  it("dashboard sums what is still owed (remaining, else total incl. VAT)", async () => {
    const client = clientWith(INVOICES);
    (client as unknown as { listContacts: () => Promise<unknown[]> }).listContacts = async () => [];
    const { server, tools } = fakeServer();
    registerUIResources(server, () => client);

    const data = JSON.parse((await tools.get("show_dashboard")!({})).content[0].text);
    expect(data.open_invoices_count).toBe(3);
    expect(data.open_invoices_total).toBe(200 + 150 + 600);
    expect(data.overdue_count).toBe(2);
    expect(data.overdue_total).toBe(800);
  });
});
