/**
 * Changes from comparing the server against bexio's published API reference
 * (docs.bexio.com, OpenAPI 3.0.2, 310 operations).
 */
import { describe, it, expect } from "vitest";
import { BexioClient, v4Paging, matchesCriterion } from "./bexio-client.js";
import { McpError } from "./shared/errors.js";
import { handlers as purchase } from "./tools/purchase/handlers.js";
import { handlers as items } from "./tools/items/handlers.js";
import { handlers as reference } from "./tools/reference/handlers.js";
import { handlers as deliveries } from "./tools/deliveries/handlers.js";

type Call = { method: string; endpoint: string; params?: unknown; data?: unknown };

function fake(opts: { v2?: (c: Call) => unknown; v3?: (c: Call) => unknown } = {}) {
  const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
  const calls: Call[] = [];
  const c = client as unknown as Record<string, unknown>;
  c.makeRequest = async (method: string, endpoint: string, params?: unknown, data?: unknown) => {
    const call = { method, endpoint, params, data };
    calls.push(call);
    return opts.v2 ? opts.v2(call) : [];
  };
  c.makeVersionedRequest = async (version: string, method: string, endpoint: string, params?: unknown, data?: unknown) => {
    const call = { method, endpoint: `/${version}/${endpoint}`, params, data };
    calls.push(call);
    return opts.v3 ? opts.v3(call) : [];
  };
  return { client, calls };
}

describe("v4.0 purchase lists paginate by page, not offset", () => {
  it("converts offset to the page containing it and caps limit at 500", () => {
    expect(v4Paging({ limit: 50, offset: 0 })).toEqual({ limit: 50, page: 1 });
    expect(v4Paging({ limit: 50, offset: 100 })).toEqual({ limit: 50, page: 3 });
    expect(v4Paging({ limit: 50, offset: 120, page: 9 })).toEqual({ limit: 50, page: 9 });
    expect(v4Paging({ limit: 5000 })).toEqual({ limit: 500, page: 1 });
    expect(v4Paging({ limit: 10, page: 0 })).toEqual({ limit: 10, page: 1 });
  });

  it("list_bills / list_expenses / search_bills send page (offset was ignored by bexio)", async () => {
    const { client, calls } = fake();
    await purchase.list_bills(client, { limit: 20, offset: 40 });
    await purchase.list_expenses(client, { limit: 20, page: 2 });
    await purchase.search_bills(client, { criteria: [{ field: "status", value: "TODO" }], limit: 10, offset: 10 });
    expect(calls.map((c) => c.params)).toEqual([
      { limit: 20, page: 3 },
      { limit: 20, page: 2 },
      { limit: 10, page: 2, status: "TODO" },
    ]);
  });
});

describe("taxes", () => {
  it("delete_tax calls DELETE /3.0/taxes/{id}", async () => {
    const { client, calls } = fake({ v3: () => ({}) });
    await items.delete_tax(client, { tax_id: 12 });
    expect(calls[0]).toMatchObject({ method: "DELETE", endpoint: "/3.0/taxes/12" });
  });

  it("list_taxes passes scope / date / types", async () => {
    const { client, calls } = fake();
    await items.list_taxes(client, { scope: "active", date: "2026-01-01", types: "sales_tax" });
    expect(calls[0]!.params).toMatchObject({ scope: "active", date: "2026-01-01", types: "sales_tax" });
  });
});

describe("single-record GETs bexio does not document fall back to the list", () => {
  it("uses GET /{id} when bexio answers it", async () => {
    const { client, calls } = fake({ v2: () => ({ id: 3, name: "Deutsch" }) });
    expect(await reference.get_language(client, { language_id: 3 })).toMatchObject({ id: 3 });
    expect(calls).toHaveLength(1);
  });

  it("finds the record in the list after a 404", async () => {
    const { client, calls } = fake({
      v2: (c) => {
        if (c.endpoint === "/language/3") throw McpError.bexioApi("Not found", 404);
        return [{ id: 1, name: "English" }, { id: 3, name: "Deutsch" }];
      },
    });
    expect(await reference.get_language(client, { language_id: 3 })).toMatchObject({ name: "Deutsch" });
    expect(calls.map((c) => `${c.method} ${c.endpoint}`)).toEqual(["GET /language/3", "GET /language"]);
  });

  it("does not hide other errors", async () => {
    const { client } = fake({ v2: () => { throw McpError.bexioApi("Forbidden", 403); } });
    await expect(reference.get_language(client, { language_id: 3 })).rejects.toThrow(/Forbidden/);
  });
});

describe("search_deliveries without bexio's (undocumented) search endpoint", () => {
  it("filters the list locally after a 404", async () => {
    const { client } = fake({
      v2: (c) => {
        if (c.endpoint === "/kb_delivery/search") throw McpError.bexioApi("Not found", 405);
        return [
          { id: 1, title: "Lieferung Muster AG", contact_id: 5 },
          { id: 2, title: "Lieferung Beispiel GmbH", contact_id: 6 },
        ];
      },
    });
    const hits = (await deliveries.search_deliveries(client, { query: "Muster" })) as Array<{ id: number }>;
    expect(hits.map((h) => h.id)).toEqual([1]);
  });

  it("matchesCriterion covers bexio's operators", () => {
    const row = { a: "Muster AG", n: 10, d: "2026-03-01", z: null };
    expect(matchesCriterion(row, "a", "like", "%muster%")).toBe(true);
    expect(matchesCriterion(row, "a", "like", "AG")).toBe(true);
    expect(matchesCriterion(row, "a", "not_like", "xyz")).toBe(true);
    expect(matchesCriterion(row, "n", ">=", "10")).toBe(true);
    expect(matchesCriterion(row, "n", "<", 5)).toBe(false);
    expect(matchesCriterion(row, "d", ">", "2026-02-28")).toBe(true);
    expect(matchesCriterion(row, "n", "in", ["9", "10"])).toBe(true);
    expect(matchesCriterion(row, "z", "is_null", null)).toBe(true);
    expect(matchesCriterion(row, "a", "=", "muster ag")).toBe(true);
    expect(matchesCriterion(row, "a", "bogus", "x")).toBe(false);
  });
});

describe("search bodies use bexio's `criteria` key (was `operator`, ignored -> 'like')", () => {
  function realClient() {
    const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
    const sent: unknown[] = [];
    (client as unknown as { client: { request: (cfg: { data?: unknown }) => Promise<unknown> } }).client.request = async (cfg) => {
      sent.push(cfg.data);
      return { data: [] };
    };
    return { client, sent };
  }

  it("an exact contact_id search stays exact", async () => {
    const { client, sent } = realClient();
    await client.searchOrdersByContactId(5);
    expect(sent[0]).toEqual([{ field: "contact_id", value: "5", criteria: "=" }]);
  });

  it("search_invoices maps LIKE + %wildcards% to bexio's partial match", async () => {
    const { client, sent } = realClient();
    await client.searchInvoices({ query: "Muster" } as never);
    expect(sent[0]).toEqual([{ field: "title", value: "Muster", criteria: "like" }]);
  });

  it("keeps an explicit criteria and turns an 'in' list into an array", async () => {
    const { client, sent } = realClient();
    await client.searchOrders([{ field: "kb_item_status_id", operator: "IN", value: "5, 6" }]);
    expect(sent[0]).toEqual([{ field: "kb_item_status_id", value: ["5", "6"], criteria: "in" }]);
  });
});

describe("found in the live read-only run against bexio", () => {
  it("search_items searches intern_name / intern_code (name_1 was rejected with 400)", async () => {
    const { client, calls } = fake();
    await items.search_items(client, { query: "Kabel" });
    await items.search_items(client, { query: "A-1", field: "intern_code" });
    expect(calls.map((c) => c.data)).toEqual([
      [{ field: "intern_name", value: "Kabel", criteria: "like" }],
      [{ field: "intern_code", value: "A-1", criteria: "like" }],
    ]);
  });

  it("get_employee sends the required date (400 without it)", async () => {
    const { handlers: payroll } = await import("./tools/payroll/handlers.js");
    const { client, calls } = fake({ v3: () => ({ id: "e1", data: [{ id: 1 }] }) });
    await payroll.get_employee(client, { employee_id: "e1", date: "2026-11-30" });
    const get = calls.find((c) => c.endpoint === "/4.0/payroll/employees/e1")!;
    expect(get.params).toEqual({ date: "2026-11-30" });
  });
});

describe("found in the live write test (TestFirmaMPC)", () => {
  it("create_timesheet sends tracking { type: duration, ISO date }", async () => {
    const { handlers: tt } = await import("./tools/timetracking/handlers.js");
    const { client, calls } = fake({ v2: () => ({ id: 1 }) });
    await tt.create_timesheet(client, { user_id: 1, client_service_id: 2, date: "2026-12-01", duration: "01:30" });
    expect(calls[0]!.data).toMatchObject({ tracking: { type: "duration", date: "2026-12-01", duration: "01:30" } });
  });

  it("create_expense defaults attachment_ids to []", async () => {
    const { client, calls } = fake({ v3: () => ({ id: "x" }) });
    await purchase.create_expense(client, { expense_data: { paid_on: "2026-12-01", amount: 10, currency_code: "CHF" } });
    expect(calls[0]!.data).toMatchObject({ attachment_ids: [] });
  });

  it("tools bexio answers with 501 are gone", async () => {
    const { getAllToolDefinitions } = await import("./tools/index.js");
    const names = getAllToolDefinitions().map((d: { name: string }) => d.name);
    for (const gone of ["create_account", "update_company_profile", "create_payment_type"]) expect(names).not.toContain(gone);
  });
});
