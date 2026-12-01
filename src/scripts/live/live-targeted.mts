/**
 * Targeted live checks (read-only) for the behaviours changed in the fork.
 *   cd src && npx tsx scripts/live/live-targeted.mts   (token: src/.bexio-oauth.json)
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = process.env.ROOT ?? new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const token = JSON.parse(readFileSync(process.env.TOKEN_FILE ?? `${ROOT}/src/.bexio-oauth.json`, "utf8")).access_token as string;
const tools = await import(pathToFileURL(`${ROOT}/src/tools/index.ts`).href);
const { BexioClient } = await import(pathToFileURL(`${ROOT}/src/bexio-client.ts`).href);
const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: token });
const h = (n: string) => tools.getHandler(n);

// Record every HTTP request the client makes (method + path + status).
const log: string[] = [];
const inner = (client as unknown as { client: { interceptors: { request: { use: (f: (c: { method?: string; url?: string }) => unknown) => void } } } }).client;
inner.interceptors.request.use((c) => {
  log.push(`${String(c.method).toUpperCase()} ${c.url}`);
  return c;
});
const out: Record<string, unknown> = {};
const rows = (r: unknown) => (Array.isArray(r) ? r : ((r as { data?: unknown[] })?.data ?? [])) as Array<Record<string, unknown>>;
const safe = async (f: () => Promise<unknown>) => {
  try {
    return await f();
  } catch (e) {
    return { error: (e as Error).message?.slice(0, 200), status: (e as { statusCode?: number }).statusCode };
  }
};

// 1) Exact search: invoices of one contact
const invoices = rows(await h("list_invoices")(client, { limit: 200 }));
const counts: Record<string, number> = {};
for (const i of invoices) counts[String(i.contact_id)] = (counts[String(i.contact_id)] ?? 0) + 1;
// prefer a contact id whose digits also appear inside other ids (5 vs 15) to expose partial matching
const ids = Object.keys(counts);
const contactId = ids.find((a) => ids.some((b) => b !== a && b.includes(a))) ?? ids[0];
if (contactId) {
  const res = rows(await h("search_invoices")(client, { filters: [{ field: "contact_id", operator: "=", value: contactId }], limit: 500 }));
  const foreign = res.filter((r) => String(r.contact_id) !== contactId);
  out.exactSearch = { contactId, results: res.length, foreignContacts: foreign.length, foreignIds: [...new Set(foreign.map((r) => r.contact_id))].slice(0, 10) };
}

// 2) v4 paging: bill on offset 0 vs offset 1 (limit 1)
const p0 = rows(await safe(() => h("list_bills")(client, { limit: 1, offset: 0 })));
const p1 = rows(await safe(() => h("list_bills")(client, { limit: 1, offset: 1 })));
out.billPaging = { offset0: p0[0]?.id ?? null, offset1: p1[0]?.id ?? null, distinct: p0[0]?.id !== p1[0]?.id };
const e0 = rows(await safe(() => h("list_expenses")(client, { limit: 1, offset: 0 })));
const e1 = rows(await safe(() => h("list_expenses")(client, { limit: 1, offset: 1 })));
out.expensePaging = { offset0: e0[0]?.id ?? null, offset1: e1[0]?.id ?? null, distinct: e0[0]?.id !== e1[0]?.id };

// 3) single-record GETs not in bexio's reference
const firstId = async (list: string) => rows(await safe(() => h(list)(client, {})))[0]?.id;
const singles: Array<[string, string, string]> = [
  ["get_language", "language_id", "list_languages"],
  ["get_payment_type", "payment_type_id", "list_payment_types"],
  ["get_business_activity", "activity_id", "list_business_activities"],
  ["get_communication_type", "type_id", "list_communication_types"],
  ["get_project_type", "type_id", "list_project_types"],
  ["get_project_status", "status_id", "list_project_statuses"],
  ["get_account", "account_id", "list_accounts"],
];
const singleOut: Record<string, unknown> = {};
for (const [tool, param, list] of singles) {
  if (!h(tool)) { singleOut[tool] = "tool missing"; continue; }
  const id = await firstId(list);
  log.length = 0;
  const r = await safe(() => h(tool)(client, { [param]: id }));
  singleOut[tool] = { id, ok: !!r && !(r as { error?: string }).error, result: (r as { error?: string })?.error ?? "record", requests: [...log] };
}
out.singleGets = singleOut;

// 4) delivery search (POST /kb_delivery/search is not in the reference)
log.length = 0;
const d = await safe(() => h("search_deliveries")(client, { query: "a" }));
out.deliverySearch = { result: Array.isArray(d) ? `${d.length} rows` : d, requests: [...log] };

console.log(JSON.stringify(out, null, 2));
