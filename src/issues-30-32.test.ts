import { describe, it, expect } from "vitest";
import { BexioClient } from "./bexio-client.js";
import { handlers as purchase } from "./tools/purchase/handlers.js";
import { getAllToolDefinitions } from "./tools/index.js";
import { resolveBodyLimit } from "./transports/http.js";

type Call = [string, string?];

/** A fake client that records the bill lifecycle calls update_bill makes. */
function billClient(status: string, opts: { failUpdate?: boolean; failRebook?: boolean } = {}) {
  const calls: Call[] = [];
  const bill = { id: "b1", status, document_no: "LR-1", supplier_id: 1, title: "old" };
  const client = {
    getBill: async () => {
      calls.push(["get"]);
      return bill;
    },
    revertBill: async () => {
      calls.push(["revert"]);
      return {};
    },
    updateBill: async (_id: string, data: Record<string, unknown>) => {
      calls.push(["update", String(data.title)]);
      if (opts.failUpdate) throw new Error("update rejected");
      return { ...bill, ...data };
    },
    issueBill: async () => {
      calls.push(["book"]);
      if (opts.failRebook) throw new Error("business year closed");
      return {};
    },
  } as unknown as BexioClient;
  return { client, calls };
}

describe("#30 create_bill advertises the fields bexio needs", () => {
  it("lists vendor_ref, exchange_rate, base_currency_amount and attachment_ids", () => {
    const def = getAllToolDefinitions().find((t) => t.name === "create_bill")!;
    const props = (def.inputSchema.properties!.bill_data as { properties: Record<string, unknown> }).properties;
    for (const field of ["vendor_ref", "exchange_rate", "base_currency_amount", "attachment_ids"]) {
      expect(props).toHaveProperty(field);
    }
  });
});

describe("#30 update_bill on a BOOKED bill", () => {
  it("updates a DRAFT bill directly", async () => {
    const { client, calls } = billClient("DRAFT");
    await purchase.update_bill(client, { bill_id: "b1", bill_data: { title: "new" } });
    expect(calls).toEqual([["get"], ["update", "new"]]);
  });

  it("reverts, updates and re-books a BOOKED bill", async () => {
    const { client, calls } = billClient("BOOKED");
    const result = await purchase.update_bill(client, { bill_id: "b1", bill_data: { title: "new" } });
    expect(calls).toEqual([["get"], ["revert"], ["update", "new"], ["book"], ["get"]]);
    expect(result).toMatchObject({ rebooked: true });
  });

  it("re-books even when the update fails, then reports the update error", async () => {
    const { client, calls } = billClient("BOOKED", { failUpdate: true });
    await expect(purchase.update_bill(client, { bill_id: "b1", bill_data: { title: "x" } })).rejects.toThrow("update rejected");
    expect(calls.map((c) => c[0])).toEqual(["get", "revert", "update", "book"]);
  });

  it("says the bill was left in DRAFT when re-booking fails", async () => {
    const { client } = billClient("BOOKED", { failRebook: true });
    await expect(purchase.update_bill(client, { bill_id: "b1", bill_data: { title: "x" } })).rejects.toThrow(/left|DRAFT.*issue_bill/);
  });
});

describe("#32 HTTP body limit", () => {
  it("defaults to 25 MiB", () => {
    expect(resolveBodyLimit({})).toBe(25 * 1024 * 1024);
  });
  it("honours BEXIO_HTTP_BODY_LIMIT and ignores junk", () => {
    expect(resolveBodyLimit({ BEXIO_HTTP_BODY_LIMIT: "5000000" })).toBe(5000000);
    expect(resolveBodyLimit({ BEXIO_HTTP_BODY_LIMIT: "abc" })).toBe(25 * 1024 * 1024);
    expect(resolveBodyLimit({ BEXIO_HTTP_BODY_LIMIT: "-1" })).toBe(25 * 1024 * 1024);
  });
});

describe("#32 end to end", () => {
  it("accepts a 2 MB request body (Fastify's 1 MiB default answered 413)", async () => {
    const { createHttpServer } = await import("./transports/http.js");
    const app = await createHttpServer({ host: "127.0.0.1", port: 0, authToken: "t0ken-for-the-body-limit-test-xyz" });
    try {
      const big = "A".repeat(2 * 1024 * 1024);
      const res = await app.inject({
        method: "POST",
        url: "/mcp",
        headers: { authorization: "Bearer t0ken-for-the-body-limit-test-xyz" },
        payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: big } },
      });
      expect(res.statusCode).not.toBe(413);
    } finally {
      await app.close();
    }
  });
});
