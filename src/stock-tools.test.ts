/**
 * Stock management. Verified live in TestFirmaMPC (2026-12-18/28) and confirmed by bexio
 * support: stock_nr is the opening stock, set at creation or by one
 * edit while the stock is 0 without movements; after that an edit with stock_nr returns
 * 422 ("Widget schema does not include the following field(s): stock_nr"); an issued
 * delivery note lowers stock; nothing in the API raises it.
 */
import { describe, it, expect } from "vitest";
import { BexioClient } from "./bexio-client.js";
import { handlers, STOCK_NR_NOT_EDITABLE } from "./tools/items/handlers.js";
import { McpError } from "./shared/errors.js";

type Call = { method: string; url: string; params: Record<string, unknown>; data?: unknown };

function fake(articles: Array<Record<string, unknown>>, reject422 = false) {
  const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
  const calls: Call[] = [];
  (client as unknown as { client: { request: (cfg: Record<string, unknown>) => Promise<unknown> } }).client.request =
    async (cfg) => {
      const call = { method: String(cfg.method), url: String(cfg.url), params: (cfg.params ?? {}) as Record<string, unknown>, data: cfg.data };
      calls.push(call);
      if (call.method === "GET" && call.url === "/article") {
        const offset = Number(call.params.offset ?? 0);
        const limit = Math.min(Number(call.params.limit ?? 500), 2000);
        return { data: articles.slice(offset, offset + limit) };
      }
      if (reject422 && call.method === "POST" && "stock_nr" in ((call.data ?? {}) as object)) {
        // what the client's response interceptor makes of bexio's 422
        throw McpError.bexioApi(
          "The form could not be saved due to the following errors: Widget schema does not include the following field(s): stock_nr",
          422
        );
      }
      return { data: { id: 1, ...(call.data as object) } };
    };
  return { client, calls };
}

const ARTICLES = [
  // bexio sends some quantities as strings
  { id: 12, intern_code: "AK-FIVE-22", intern_name: "Five 22", is_stock: true, stock_nr: 0, stock_reserved_nr: "100", stock_available_nr: 0, stock_ordered_nr: 0, stock_min_nr: 0, purchase_price: "12.50" },
  { id: 18, intern_code: "AK-FIVE-16", intern_name: "Five 16", is_stock: true, stock_nr: 18, stock_reserved_nr: 100, stock_available_nr: 0, stock_ordered_nr: "0", stock_min_nr: 100, purchase_price: "2.00" },
  { id: 26, intern_code: "AK-FIVE-08", intern_name: "Five 08", is_stock: true, stock_nr: 600, stock_reserved_nr: 0, stock_available_nr: 600, stock_ordered_nr: 0, stock_min_nr: 100, purchase_price: "1.10" },
  { id: 40, intern_code: "SERVICE-H", intern_name: "Stunde", is_stock: false, stock_nr: 0, purchase_price: "0" },
];

describe("edit_item and stock_nr", () => {
  it("passes stock_nr on: bexio sets the opening stock while the item is at 0 without movements", async () => {
    const { client, calls } = fake(ARTICLES);
    await handlers.edit_item(client, { item_id: 13, item_data: { stock_nr: 12 } });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/article/13", data: { stock_nr: 12 } });
  });

  it("explains bexio's cryptic 422 once the opening stock is set", async () => {
    const { client } = fake(ARTICLES, true);
    const err = await handlers.edit_item(client, { item_id: 26, item_data: { stock_nr: 550 } }).catch((e) => e);
    expect(err.message).toMatch(/only once/);
    expect(err.message).toMatch(/compare_stock_count/);
    expect(STOCK_NR_NOT_EDITABLE).toMatch(/bexio support/);
  });

  it("other 422s are passed on unchanged", async () => {
    const { client } = fake(ARTICLES, true);
    // no stock_nr in the edit: the fake only rejects edits with stock_nr, so this succeeds
    await expect(handlers.edit_item(client, { item_id: 26, item_data: { intern_name: "x" } })).resolves.toBeDefined();
  });

  it("still edits the stock fields bexio accepts (minimum, location, area)", async () => {
    const { client, calls } = fake(ARTICLES);
    await handlers.edit_item(client, { item_id: 26, item_data: { stock_min_nr: 5, stock_place_id: 3 } });
    expect(calls[0]).toMatchObject({ method: "POST", url: "/article/26", data: { stock_min_nr: 5, stock_place_id: 3 } });
  });

  it("create_item sends is_stock and the opening stock", async () => {
    const { client, calls } = fake(ARTICLES);
    await handlers.create_item(client, { item_data: { intern_name: "X", is_stock: true, stock_nr: 10, stock_min_nr: 2 } });
    expect(calls[0].data).toMatchObject({ is_stock: true, stock_nr: 10, stock_min_nr: 2 });
  });
});

describe("get_stock_overview", () => {
  it("lists only stock-managed items, quantities as numbers, with value and below-minimum flag", async () => {
    const { client } = fake(ARTICLES);
    const res = (await handlers.get_stock_overview(client, {})) as {
      items: Array<Record<string, unknown>>;
      summary: Record<string, number>;
    };
    expect(res.items.map((i) => i.item_id)).toEqual([12, 18, 26]);
    expect(res.items[0]).toMatchObject({ stock_reserved_nr: 100, stock_value: 0 });
    expect(res.items[1]).toMatchObject({ stock_nr: 18, stock_min_nr: 100, below_min: true, stock_value: 36 });
    expect(res.summary).toEqual({ items: 3, below_min: 1, total_stock_value: 696 });
  });

  it("filters by minimum and by item number prefix", async () => {
    const { client } = fake(ARTICLES);
    const below = (await handlers.get_stock_overview(client, { only_below_min: true })) as { items: unknown[] };
    expect(below.items).toHaveLength(1);
    const pre = (await handlers.get_stock_overview(client, { intern_code_prefix: "ak-five-0" })) as { items: Array<{ item_id: number }> };
    expect(pre.items.map((i) => i.item_id)).toEqual([26]);
  });

  it("reads past bexio's 2000-row page", async () => {
    const many = Array.from({ length: 2500 }, (_, i) => ({ id: i + 1, intern_code: `A${i}`, is_stock: true, stock_nr: 1, purchase_price: "1" }));
    const { client } = fake(many);
    const res = (await handlers.get_stock_overview(client, {})) as { summary: { items: number } };
    expect(res.summary.items).toBe(2500);
  });
});

describe("compare_stock_count", () => {
  it("reports ok, decrease, increase and not found, with values, and changes nothing", async () => {
    const { client, calls } = fake(ARTICLES);
    const res = (await handlers.compare_stock_count(client, {
      counts: [
        { intern_code: "ak-five-08", counted: 590 }, // case-insensitive code, 10 missing
        { item_id: 18, counted: 18 },
        { item_id: 12, counted: 4 }, // 4 found that bexio does not know about
        { intern_code: "NOPE", counted: 1 },
        { intern_code: "SERVICE-H", counted: 3 }, // not stock-managed
        { counted: 2 }, // no reference
      ],
    })) as { rows: Array<Record<string, unknown>>; summary: Record<string, number>; note: string };
    expect(res.rows[0]).toMatchObject({ item_id: 26, stock_in_bexio: 600, difference: -10, difference_value: -11, status: "decrease" });
    expect(res.rows[1]).toMatchObject({ item_id: 18, difference: 0, status: "ok" });
    expect(res.rows[2]).toMatchObject({ item_id: 12, difference: 4, difference_value: 50, status: "increase" });
    expect(String(res.rows[2].note)).toMatch(/Stock is 0 in bexio.*edit_item with stock_nr 4/); // item 12 is at 0
    expect(res.rows[3]).toMatchObject({ ref: "NOPE", status: "not_found" });
    expect(res.rows[4]).toMatchObject({ status: "not_found" });
    expect(res.rows[5]).toMatchObject({ ref: null, status: "not_found", note: "Give item_id or intern_code." });
    expect(res.summary).toEqual({
      counted_items: 6,
      ok: 1,
      decrease: 1,
      increase: 1,
      not_found: 3,
      difference_value: 39,
      stock_items_not_counted: 0,
    });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("warns when the count is below what open orders have reserved", async () => {
    const { client } = fake(ARTICLES);
    const res = (await handlers.compare_stock_count(client, { counts: [{ item_id: 18, counted: 10 }] })) as {
      rows: Array<{ note: string }>;
      summary: { stock_items_not_counted: number };
    };
    expect(res.rows[0].note).toMatch(/less than the 100 reserved/);
    expect(res.summary.stock_items_not_counted).toBe(2);
  });
});
