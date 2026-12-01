import { describe, it, expect } from "vitest";
import { BexioClient, positionNumbersAsStrings } from "./bexio-client.js";
import { handlers as timetracking } from "./tools/timetracking/handlers.js";
import { handlers as quotes } from "./tools/quotes/handlers.js";
import { handlers as misc } from "./tools/misc/handlers.js";
import { getAllToolDefinitions } from "./tools/index.js";

function recording(response: unknown = []) {
  const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
  const calls: Array<{ method: string; endpoint: string; params?: unknown; data?: unknown }> = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).makeRequest = async (method: string, endpoint: string, params?: unknown, data?: unknown) => {
    calls.push({ method, endpoint, params, data });
    return typeof response === "function" ? (response as (e: string) => unknown)(endpoint) : response;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).makeVersionedRequest = async (_v: string, method: string, endpoint: string) => {
    calls.push({ method, endpoint });
    return { id: 42 };
  };
  return { client, calls };
}

describe("overdue invoices use bexio's is_valid_to (was is_valid_until: always empty)", () => {
  it("finds a sent invoice whose due date has passed", async () => {
    const past = "2000-01-01";
    const { client } = recording([
      { id: 1, kb_item_status_id: 8, is_valid_to: past },
      { id: 2, kb_item_status_id: 9, is_valid_to: past },
    ]);
    const overdue = (await client.getOverdueInvoices()) as Array<{ id: number }>;
    expect(overdue.map((i) => i.id)).toEqual([1]);
  });
});

describe("create_invoice due date", () => {
  it("maps is_valid_until to bexio's is_valid_to and converts position numbers", async () => {
    const { client, calls } = recording({});
    await client.createInvoice({
      title: "T",
      contact_id: 1,
      is_valid_until: "2026-12-31",
      positions: [{ type: "KbPositionCustom", amount: 2, unit_price: 0.1 + 0.2 }],
    } as never);
    const sent = calls[0].data as Record<string, unknown>;
    expect(sent.is_valid_to).toBe("2026-12-31");
    expect(sent).not.toHaveProperty("is_valid_until");
    expect(sent.positions).toEqual([{ type: "KbPositionCustom", amount: "2.000000", unit_price: "0.300000" }]);
  });
});

describe("positionNumbersAsStrings", () => {
  it("leaves strings, non-numbers and other fields alone", () => {
    expect(positionNumbersAsStrings([{ amount: "3", tax_id: 4, text: "x", discount_in_percent: 1e-7 }, null])).toEqual([
      { amount: "3", tax_id: 4, text: "x", discount_in_percent: "0.000000" },
      null,
    ]);
  });
});

describe("timesheets", () => {
  it("get_project_timesheets searches pr_project_id as a string", async () => {
    const { client, calls } = recording([]);
    await timetracking.get_project_timesheets(client, { project_id: 775 });
    expect(calls[0]).toMatchObject({
      method: "POST",
      endpoint: "/timesheet/search",
      data: [{ field: "pr_project_id", value: "775", criteria: "=" }],
    });
  });

  it("search_timesheets sends values as strings with '=' as default", async () => {
    const { client, calls } = recording([]);
    await timetracking.search_timesheets(client, { search_criteria: [{ field: "user_id", value: 3 }] });
    expect(calls[0].data).toEqual([{ field: "user_id", value: "3", criteria: "=" }]);
  });

  it("list_timesheets passes order_by and rejects junk", async () => {
    const { client, calls } = recording([]);
    await timetracking.list_timesheets(client, { order_by: "id_desc" });
    expect(calls[0].params).toMatchObject({ order_by: "id_desc" });
    await expect(timetracking.list_timesheets(client, { order_by: "id;drop" })).rejects.toThrow();
  });
});

describe("create_quote user_id", () => {
  it("defaults user_id to the current user", async () => {
    const { client, calls } = recording({});
    await quotes.create_quote(client, { contact_id: 5, quote_data: { title: "Q" } });
    const post = calls.find((c) => c.endpoint === "/kb_offer")!;
    expect(post.data).toMatchObject({ contact_id: 5, user_id: 42 });
  });

  it("keeps an explicit user_id", async () => {
    const { client, calls } = recording({});
    await quotes.create_quote(client, { contact_id: 5, user_id: 7, quote_data: {} });
    expect(calls.some((c) => c.endpoint === "users/me")).toBe(false);
    expect(calls.find((c) => c.endpoint === "/kb_offer")!.data).toMatchObject({ user_id: 7 });
  });
});

describe("list_contact_relations", () => {
  it("paginates", async () => {
    const { client, calls } = recording([]);
    await misc.list_contact_relations(client, { limit: 10, offset: 20 });
    expect(calls[0]).toMatchObject({ endpoint: "/contact_relation", params: { limit: 10, offset: 20 } });
  });
});

describe("contact_type_id description matches bexio (1=company, 2=person)", () => {
  it("is documented the right way round", () => {
    const def = getAllToolDefinitions().find((t) => t.name === "list_contacts")!;
    const text = JSON.stringify(def.inputSchema);
    if (text.includes("contact_type_id")) expect(text).toContain("1=Company, 2=Person");
  });
});
