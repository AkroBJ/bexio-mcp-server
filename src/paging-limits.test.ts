/**
 * bexio returns at most 2000 rows per v2.0/v3.0 call (500 without a limit) and 500 per
 * v4.0 call. Fixed caps in the client hid every newer record: update_manual_entry said
 * "not found" for all manual entries after the first 2000 (seen live: 3448 entries).
 * A fake bexio below applies the same caps, so these tests fail on any new hard limit.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import axios from "axios";
import { BexioClient } from "./bexio-client.js";
import { handlers as invoiceHandlers } from "./tools/invoices/handlers.js";
import { handlers as quoteHandlers } from "./tools/quotes/handlers.js";

type Row = Record<string, unknown> & { id: number };
type Call = { method: string; url: string; params: Record<string, unknown>; data?: unknown };

/** One bexio list: id ascending by default, order_by=id_desc, limit cap 2000 (default 500). */
function serve(rows: Row[], params: Record<string, unknown> = {}): Row[] {
  const sorted = params.order_by === "id_desc" ? [...rows].sort((a, b) => b.id - a.id) : rows;
  const limit = Math.min(Number(params.limit ?? 500), 2000);
  const offset = Number(params.offset ?? 0);
  return sorted.slice(offset, offset + limit);
}

function makeRows(n: number, extra: (id: number) => Record<string, unknown> = () => ({})): Row[] {
  return Array.from({ length: n }, (_, i) => ({ id: i + 1, ...extra(i + 1) }));
}

/** A client whose v2.0 instance and versioned (v3/v4) calls hit an in-memory bexio. */
function fakeBexio(route: (call: Call) => unknown) {
  const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
  const calls: Call[] = [];
  (client as unknown as { client: { request: (cfg: Record<string, unknown>) => Promise<unknown> } }).client.request =
    async (cfg) => {
      const call = {
        method: String(cfg.method),
        url: `2.0${cfg.url}`,
        params: (cfg.params ?? {}) as Record<string, unknown>,
        data: cfg.data,
      };
      calls.push(call);
      return { data: route(call) };
    };
  vi.spyOn(axios, "request").mockImplementation(async (cfg: Record<string, unknown>) => {
    const call = {
      method: String(cfg.method),
      url: String(cfg.url).replace("https://api.bexio.com/", ""),
      params: (cfg.params ?? {}) as Record<string, unknown>,
      data: cfg.data,
    };
    calls.push(call);
    return { data: route(call) };
  });
  return { client, calls };
}

afterEach(() => vi.restoreAllMocks());

describe("manual entries beyond the first 2000 (reported bug)", () => {
  // 3448 entries with gaps in the ids (as live: ids up to 3748), newest id 3748
  const ids = Array.from({ length: 3748 }, (_, i) => i + 1).filter((id) => id % 12 !== 0 || id > 3700);
  const entries: Row[] = ids.slice(0, 3448).map((id) => ({ id, reference_nr: `R${id}` }));
  const route = (c: Call) => (c.url === "3.0/accounting/manual_entries" ? serve(entries, c.params) : []);
  const newest = entries[entries.length - 1].id;

  it("finds the newest entry with one small request", async () => {
    const { client, calls } = fakeBexio(route);
    expect(await client.getManualEntry(newest)).toMatchObject({ id: newest });
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toMatchObject({ order_by: "id_desc", limit: 100, offset: 0 });
  });

  it.each([1, 13, 2243, 2500, entries[100].id])("finds entry %i beyond the first page with few, tiny requests", async (id) => {
    const { client, calls } = fakeBexio(route);
    expect(await client.getManualEntry(id)).toMatchObject({ id, reference_nr: `R${id}` });
    expect(calls.length).toBeLessThanOrEqual(16); // was: one 2000-row page (31 s live) that missed it
    expect(Math.max(...calls.slice(1).map((c) => Number(c.params.limit)))).toBeLessThanOrEqual(5);
  });

  it("returns null for an id in a gap or beyond the newest", async () => {
    const { client } = fakeBexio(route);
    expect(await client.getManualEntry(24)).toBeNull(); // gap (24 % 12 === 0)
    const { client: c2, calls } = fakeBexio(route);
    expect(await c2.getManualEntry(999999)).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("still finds the entry if new entries arrive during the search", async () => {
    let added = 0;
    const { client } = fakeBexio((c) => {
      if (c.url !== "3.0/accounting/manual_entries") return [];
      if (Number(c.params.limit) === 1 && added < 2) entries.push({ id: 9000 + added++ });
      return serve(entries, c.params);
    });
    expect(await client.getManualEntry(2243)).toMatchObject({ id: 2243 });
    entries.splice(3448);
  });
});

describe("no hard row caps on full scans", () => {
  it("listAllInvoices reads past 10000 (old cap) in pages of 2000", async () => {
    const invoices = makeRows(12345);
    const { client, calls } = fakeBexio((c) => (c.url === "2.0/kb_invoice" ? serve(invoices, c.params) : []));
    const all = await client.listAllInvoices();
    expect(all).toHaveLength(12345);
    expect(calls).toHaveLength(7); // 6 full pages + 1 short page; was 100 calls of 100 and stopped at 10000
  });

  it("stops if bexio ignores the offset and repeats a page", async () => {
    const invoices = makeRows(2000);
    const { client, calls } = fakeBexio((c) => (c.url === "2.0/kb_invoice" ? serve(invoices, { ...c.params, offset: 0 }) : []));
    expect(await client.listAllInvoices()).toHaveLength(2000);
    expect(calls).toHaveLength(2);
  });

  it("lookups that fall back to the full list read past 20000 (old cap)", async () => {
    const deliveries = makeRows(25000, (id) => ({ contact_id: id === 24999 ? 7 : 1 }));
    const { client } = fakeBexio((c) => {
      if (c.url === "2.0/kb_delivery/search") throw Object.assign(new Error("nf"), { statusCode: 404 });
      return c.url === "2.0/kb_delivery" ? serve(deliveries, c.params) : [];
    });
    const hits = (await client.searchDeliveries([{ field: "contact_id", operator: "=", value: 7 }])) as Row[];
    expect(hits.map((r) => r.id)).toEqual([24999]);
  });
});

describe("a caller's limit above bexio's 2000 is served page by page", () => {
  it("limit 5000 returns 5000 rows (bexio alone returns 2000)", async () => {
    const contacts = makeRows(6000);
    const { client, calls } = fakeBexio((c) => (c.url === "2.0/contact" ? serve(contacts, c.params) : []));
    const rows = (await client.listContacts({ limit: 5000, offset: 100 })) as Row[];
    expect(rows).toHaveLength(5000);
    expect(rows[0].id).toBe(101);
    expect(rows[4999].id).toBe(5100);
    expect(calls.map((c) => [c.params.limit, c.params.offset])).toEqual([
      [2000, 100],
      [2000, 2100],
      [1000, 4100],
    ]);
  });

  it("v3.0 manual entries come in pages of 500 (bexio needs 31 s for 2000, past the timeout)", async () => {
    const entries = makeRows(4500);
    const { client, calls } = fakeBexio((c) => (c.url === "3.0/accounting/manual_entries" ? serve(entries, c.params) : []));
    expect(await client.listManualEntries({ limit: 4000 })).toHaveLength(4000);
    expect(calls).toHaveLength(8);
    expect(calls.every((c) => Number(c.params.limit) <= 500)).toBe(true);
  });

  it("POST searches page the same way", async () => {
    const contacts = makeRows(4100);
    const { client, calls } = fakeBexio((c) => (c.url === "2.0/contact/search" ? serve(contacts, c.params) : []));
    expect(await client.advancedSearchContacts([{ field: "name_1", value: "a", criteria: "like" }], 4100)).toHaveLength(4100);
    expect(calls).toHaveLength(3);
  });

  it("passes order_by through, so the newest records come first", async () => {
    const entries = makeRows(3000);
    const { client } = fakeBexio((c) => (c.url === "3.0/accounting/manual_entries" ? serve(entries, c.params) : []));
    const rows = (await client.listManualEntries({ limit: 3, order_by: "id_desc" })) as Row[];
    expect(rows.map((r) => r.id)).toEqual([3000, 2999, 2998]);
  });
});

describe("v4.0 lists (max 500 per call)", () => {
  const bills = makeRows(1700);
  const v4 = (c: Call) => {
    if (c.url !== "4.0/purchase/bills") return [];
    const limit = Number(c.params.limit);
    if (limit > 500) throw new Error("Limit must not be greater than 500!");
    const page = Number(c.params.page ?? 1);
    return { data: bills.slice((page - 1) * limit, page * limit) };
  };

  it("limit 1200 returns 1200 rows from pages of 500", async () => {
    const { client, calls } = fakeBexio(v4);
    const res = (await client.listBills({ limit: 1200 })) as unknown as { data: Row[] };
    expect(res.data).toHaveLength(1200);
    expect(res.data[1199].id).toBe(1200);
    expect(calls.map((c) => c.params.page)).toEqual([1, 2, 3]);
  });

  it("an offset that is not a multiple of the limit gets the right window", async () => {
    const { client } = fakeBexio(v4);
    const res = (await client.listBills({ limit: 100, offset: 150 })) as unknown as { data: Row[] };
    expect(res.data.map((r) => r.id)).toEqual(Array.from({ length: 100 }, (_, i) => 151 + i));
  });

  it("small aligned requests stay a single call", async () => {
    const { client, calls } = fakeBexio(v4);
    await client.listBills({ limit: 100, offset: 200 });
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toMatchObject({ limit: 100, page: 3 });
  });
});

describe("reminders: all candidate invoices, not the 50 oldest", () => {
  it("asks every issued, past-due invoice and skips drafts and not-yet-due ones", async () => {
    const invoices = makeRows(120, (id) => ({
      kb_item_status_id: id === 119 ? 7 : 9,
      is_valid_to: id === 118 ? "2999-01-01" : "2020-01-01",
    }));
    const { client, calls } = fakeBexio((c) => {
      if (c.url === "2.0/kb_invoice") return serve(invoices, c.params);
      const m = /^2\.0\/kb_invoice\/(\d+)\/kb_reminder$/.exec(c.url);
      if (m) return Number(m[1]) === 120 ? [{ id: 1, sent_date: "2020-02-01" }] : [];
      return [];
    });
    const reminders = (await client.searchReminders({})) as Array<{ invoice_id: number }>;
    expect(reminders).toEqual([{ id: 1, sent_date: "2020-02-01", invoice_id: 120 }]);
    const asked = calls.filter((c) => c.url.endsWith("/kb_reminder")).map((c) => Number(c.url.split("/")[2]));
    expect(asked).toHaveLength(118);
    expect(asked).not.toContain(119); // draft
    expect(asked).not.toContain(118); // not due yet
  });
});

describe("revenue reports add bexio's string amounts as numbers", () => {
  const invoices = [
    { id: 1, contact_id: 7, kb_item_status_id: 9, is_valid_from: "2026-01-10", total: "827.50" },
    { id: 2, contact_id: 7, kb_item_status_id: 9, is_valid_from: "2026-01-20", total: "100.25" },
    { id: 3, contact_id: 8, kb_item_status_id: 9, is_valid_from: "2026-01-25", total: "50.00" },
  ];

  it("total_revenue is a number, not concatenated text", async () => {
    const { client } = fakeBexio((c) => (c.url === "2.0/kb_invoice" ? serve(invoices, c.params) : []));
    const report = (await client.getRevenueReport("2026-01-01", "2026-01-31")) as { total_revenue: unknown };
    expect(report.total_revenue).toBe(977.75);
  });

  it("customer revenue sums per customer", async () => {
    const { client } = fakeBexio((c) => (c.url === "2.0/kb_invoice" ? serve(invoices, c.params) : []));
    const top = (await client.getCustomerRevenueReport("2026-01-01", "2026-01-31")) as Array<{ contact_id: number; total: number }>;
    expect(top[0]).toMatchObject({ contact_id: 7, total: 927.75, count: 2 });
  });
});

describe("search_*_by_customer covers every matching contact", () => {
  const contacts = makeRows(8, () => ({ name_1: "Muster" }));

  it("invoices: one 'in' search over all 8 contacts (was: the first 5)", async () => {
    const { client, calls } = fakeBexio((c) => {
      if (c.url === "2.0/contact/search") return contacts;
      if (c.url === "2.0/kb_invoice/search") return [{ id: 1 }];
      return [];
    });
    const res = (await invoiceHandlers.search_invoices_by_customer(client, { customer_name: "Muster" })) as {
      invoices: unknown[];
    };
    expect(res.invoices).toHaveLength(1);
    const search = calls.find((c) => c.url === "2.0/kb_invoice/search")!;
    expect(search.data).toEqual([{ field: "contact_id", value: [1, 2, 3, 4, 5, 6, 7, 8], criteria: "in" }]);
    expect(search.params).toMatchObject({ order_by: "id_desc", limit: 50 });
  });

  it("quotes: reads every match, not bexio's default 500", async () => {
    const quotes = makeRows(1300);
    const { client } = fakeBexio((c) => {
      if (c.url === "2.0/contact/search") return contacts;
      if (c.url === "2.0/kb_offer/search") return serve(quotes, c.params);
      return [];
    });
    const res = (await quoteHandlers.search_quotes_by_customer(client, { customer_name: "Muster" })) as {
      quotes: unknown[];
    };
    expect(res.quotes).toHaveLength(1300);
  });
});
