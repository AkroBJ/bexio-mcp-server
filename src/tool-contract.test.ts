/**
 * Contract smoke test over EVERY registered tool.
 *
 * Each tool is called with arguments synthesised from its advertised inputSchema
 * (the only thing an MCP client knows) against a BexioClient whose transport is
 * replaced by a recorder. A tool fails the contract when:
 *   - it throws anything other than a validation/McpError (a crash: TypeError, ...)
 *   - its own zod schema rejects arguments that satisfy the advertised schema
 *     (a field the client is never told to send, or a type mismatch)
 *   - a request path contains "undefined", "NaN", "null" or "[object Object]"
 *     (an argument that never reached the URL)
 *
 * The same file runs unchanged against the original upstream code for the A/B
 * comparison (it only uses getAllToolDefinitions / getHandler / BexioClient).
 * Set CONTRACT_REPORT=<path> to write the per-tool results as JSON.
 */
import { describe, it, expect, vi, afterAll } from "vitest";
import axios from "axios";
import { writeFileSync } from "node:fs";
import { ZodError } from "zod";
import { BexioClient } from "./bexio-client.js";
import { getAllToolDefinitions, getHandler } from "./tools/index.js";

type Json = Record<string, unknown>;
interface Node {
  type?: string | string[];
  properties?: Record<string, Node>;
  required?: string[];
  items?: Node;
  enum?: unknown[];
  default?: unknown;
}

function sample(name: string, node: Node): unknown {
  if (Array.isArray(node.enum) && node.enum.length) return node.enum[0];
  if (node.default !== undefined) return node.default;
  const type = Array.isArray(node.type) ? node.type.find((t) => t !== "null") : node.type;
  const n = name.toLowerCase();
  switch (type) {
    case "integer":
      if (n === "year") return 2026;
      if (n === "month") return 3;
      if (n === "limit") return 10;
      if (n === "offset" || n === "page") return 0;
      return 7;
    case "number":
      return 12.5;
    case "boolean":
      return true;
    case "array":
      return [sample(name.replace(/s$/, ""), node.items ?? { type: "string" })];
    case "object": {
      const out: Json = {};
      const keys = process.env.CONTRACT_FULL ? Object.keys(node.properties ?? {}) : node.required ?? [];
      for (const key of keys) out[key] = sample(key, node.properties?.[key] ?? {});
      return out;
    }
    case "string":
    default:
      if (n === "year") return "2027";
      if (n.startsWith("iso3166")) return "CH";
      if (n.startsWith("iso_639")) return "de";
      if (n.includes("start") && n.includes("event")) return "2026-03-02 10:00:00";
      if (/(^|_)(date|from|to|start|end|start_date|end_date|valid_from|valid_to)$/.test(n) || n.endsWith("_date")) return "2026-03-02";
      if (n.includes("email")) return "max@example.ch";
      if (n.endsWith("_id") || n === "id" || n.endsWith("uuid")) return "0f8e1c2a-1b2c-4d5e-8f90-123456789abc";
      if (n === "duration") return "01:30";
      if (n.includes("base64")) return Buffer.from("%PDF-1.4 test").toString("base64");
      if (n.includes("content_type") || n === "mime_type") return "application/pdf";
      if (n === "name" || n.endsWith("_name")) return "test.pdf";
      if (n.includes("currency") && n.includes("code")) return "CHF";
      if (n.includes("iban")) return "CH9300762011623852957";
      return "test";
  }
}

function argsFor(schema: Node): Json {
  const out: Json = {};
  // CONTRACT_FULL=1: also fill every optional property (a stricter second pass).
  const keys = process.env.CONTRACT_FULL ? Object.keys(schema.properties ?? {}) : schema.required ?? [];
  for (const key of keys) out[key] = sample(key, schema.properties?.[key] ?? {});
  if (process.env.CONTRACT_FULL && out.file_path && out.content_base64) delete out.file_path;
  // "Exactly one of file_path / content_base64" uploads: send the inline variant.
  if (schema.properties?.content_base64 && schema.properties?.file_path && !out.file_path) {
    out.content_base64 = sample("content_base64", {});
    out.name = "receipt.pdf";
    out.content_type = "application/pdf";
  }
  return out;
}

// A response that works for list- and object-shaped consumers alike.
function response(): unknown {
  const item = {
    id: 7, uuid: "0f8e1c2a-1b2c-4d5e-8f90-123456789abc", name: "X", status: "DRAFT",
    kb_item_status_id: 7, total: "10.00", contact_id: 7, user_id: 7, document_nr: "R-1",
    title: "T", positions: [], entries: [{ id: 1 }], data: "AA==",
  };
  return Object.assign([item], item);
}

const BAD_PATH = /undefined|NaN|\bnull\b|\[object Object\]/;
type Outcome = "ok" | "mcp_error" | "zod_reject" | "crash" | "bad_path";
const results: Record<string, { outcome: Outcome; detail?: string; requests: string[] }> = {};

function recordingClient(requests: string[]): BexioClient {
  const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "t" });
  const c = client as unknown as Record<string, unknown>;
  c.makeRequest = async (method: string, endpoint: string) => {
    requests.push(`${method} ${endpoint}`);
    return response();
  };
  c.makeVersionedRequest = async (version: string, method: string, endpoint: string) => {
    requests.push(`${method} /${version}/${endpoint}`);
    return response();
  };
  return client;
}

const defs = getAllToolDefinitions();

describe("tool contract", () => {
  // Binary/multipart paths go through axios directly (and the v2.0 instance's get).
  const stubAxios = (url: unknown, requests: string[]) => {
    requests.push(`AXIOS ${String(url)}`);
    return Promise.resolve({ data: Buffer.from("%PDF"), headers: { "content-type": "application/pdf" } });
  };

  it.each(defs.map((d) => [d.name, d] as const))("%s", async (name, def) => {
    const requests: string[] = [];
    vi.spyOn(axios, "get").mockImplementation((url: unknown) => stubAxios(url, requests) as never);
    vi.spyOn(axios, "post").mockImplementation((url: unknown) => stubAxios(url, requests) as never);
    vi.spyOn(axios, "request").mockImplementation((cfg: unknown) => stubAxios((cfg as { url?: string }).url, requests) as never);
    const client = recordingClient(requests);
    // Instance-level v2.0 binary calls (PDFs) use this.client.get / request.
    const inner = (client as unknown as { client: Record<string, unknown> }).client;
    inner.get = (url: unknown) => stubAxios(url, requests);
    inner.request = (cfg: unknown) => stubAxios((cfg as { url?: string }).url, requests);

    const handler = getHandler(name)!;
    expect(handler, `handler for ${name}`).toBeTypeOf("function");
    let outcome: Outcome = "ok";
    let detail: string | undefined;
    try {
      await handler(client, argsFor(def.inputSchema as Node));
    } catch (err) {
      if (err instanceof ZodError || (err as Error)?.name === "ZodError") {
        outcome = "zod_reject";
        detail = (err as ZodError).issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      } else if ((err as Error)?.name === "McpError" || (err as { code?: unknown })?.code !== undefined && (err as Error)?.constructor?.name === "McpError") {
        outcome = "mcp_error";
        detail = (err as Error).message.slice(0, 200);
      } else {
        outcome = "crash";
        detail = `${(err as Error)?.name}: ${(err as Error)?.message}`.slice(0, 300);
      }
    } finally {
      vi.restoreAllMocks();
    }
    if (outcome !== "crash" && requests.some((r) => BAD_PATH.test(r))) {
      outcome = "bad_path";
      detail = requests.join(" | ");
    }
    results[name] = { outcome, detail, requests };
    if (process.env.CONTRACT_REPORT) return; // report mode: collect, judge afterwards
    // Conditional requirements JSON Schema cannot express here (documented in the
    // description): a KbPositionCustom line needs text, amount and unit_price.
    if (name === "create_invoice" && outcome === "zod_reject" && /KbPositionCustom/.test(detail ?? "")) return;
    expect.soft(outcome, `${name}: ${detail ?? ""}`).not.toBe("crash");
    expect.soft(outcome, `${name}: ${detail ?? ""}`).not.toBe("bad_path");
    expect.soft(outcome, `${name}: ${detail ?? ""}`).not.toBe("zod_reject");
  });

  afterAll(() => {
    if (process.env.CONTRACT_REPORT) writeFileSync(process.env.CONTRACT_REPORT, JSON.stringify(results, null, 2));
  });
});
