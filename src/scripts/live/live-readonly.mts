/**
 * Live, read-only run of every read-only tool against the real bexio API.
 *   cd src && OUT=live-report.json npx tsx scripts/live/live-readonly.mts   (token: src/.bexio-oauth.json)
 * Only tools annotated readOnlyHint=true are called, and names with a write verb are
 * excluded a second time. Real IDs are taken from list results.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = process.env.ROOT ?? new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const token = JSON.parse(readFileSync(process.env.TOKEN_FILE ?? `${ROOT}/src/.bexio-oauth.json`, "utf8")).access_token as string;
const tools = await import(pathToFileURL(`${ROOT}/src/tools/index.ts`).href);
const { BexioClient } = await import(pathToFileURL(`${ROOT}/src/bexio-client.ts`).href);
const shared = await import(pathToFileURL(`${ROOT}/src/shared/path-guard.ts`).href);
shared.setTransportMode?.("stdio");

const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: token });
const WRITE = /^(create|update|edit|delete|issue|send|mark|cancel|book|revert|duplicate|attach|detach|copy|restore|archive|upload|bulk|select|set|accept|reject|convert|reopen)_/;
const defs = (tools.getAllToolDefinitions() as Array<{ name: string; annotations?: { readOnlyHint?: boolean }; inputSchema: { properties?: Record<string, { type?: string; enum?: unknown[] }>; required?: string[] } }>)
  .filter((d) => d.annotations?.readOnlyHint === true && !WRITE.test(d.name));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function rows(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result as Record<string, unknown>[];
  const r = result as Record<string, unknown> | null;
  for (const k of ["data", "results", "items", "invoices", "contacts"]) if (Array.isArray(r?.[k])) return r![k] as Record<string, unknown>[];
  return [];
}

type Rec = { outcome: string; status?: number; detail?: string; count?: number; ms: number; args?: unknown };
const report: Record<string, Rec> = {};
const firstRow: Record<string, Record<string, unknown>> = {};

async function call(name: string, args: Record<string, unknown>): Promise<Rec> {
  const t0 = Date.now();
  try {
    const result = await tools.getHandler(name)(client, args);
    const list = rows(result);
    if (list[0]) firstRow[name] = list[0];
    return { outcome: "ok", count: Array.isArray(result) || list.length ? list.length : undefined, ms: Date.now() - t0, args };
  } catch (err) {
    const e = err as { name?: string; statusCode?: number; message?: string; issues?: unknown };
    const outcome = e?.name === "ZodError" ? "zod" : e?.statusCode ? `http_${e.statusCode}` : e?.name === "McpError" ? "mcp_error" : "crash";
    return { outcome, status: e?.statusCode, detail: String(e?.message ?? err).slice(0, 220), ms: Date.now() - t0, args };
  }
}

// 1) tools without required params (lists, reference data)
const noArgs = defs.filter((d) => !(d.inputSchema.required ?? []).length);
for (const d of noArgs) {
  const args: Record<string, unknown> = {};
  if (d.inputSchema.properties?.limit) args.limit = 5;
  report[d.name] = await call(d.name, args);
  await sleep(150);
}

// 2) id pool from list results
const idOf = (tool: string, key = "id") => firstRow[tool]?.[key];
const POOL: Record<string, unknown> = {
  contact_id: idOf("list_contacts"), invoice_id: idOf("list_invoices"), quote_id: idOf("list_quotes"),
  order_id: idOf("list_orders"), delivery_id: idOf("list_deliveries"), item_id: idOf("list_items"),
  article_id: idOf("list_items"), project_id: idOf("list_projects"), timesheet_id: idOf("list_timesheets"),
  bill_id: idOf("list_bills"), expense_id: idOf("list_expenses"), account_id: idOf("list_accounts"),
  tax_id: idOf("list_taxes"), currency_id: idOf("list_currencies"), language_id: idOf("list_languages"),
  country_id: idOf("list_countries"), unit_id: idOf("list_units"), payment_type_id: idOf("list_payment_types"),
  user_id: idOf("list_users"), file_id: idOf("list_files"), business_year_id: idOf("list_business_years"),
  vat_period_id: idOf("list_vat_periods"), manual_entry_id: idOf("list_manual_entries"), entry_id: idOf("list_manual_entries"),
  note_id: idOf("list_notes"), task_id: idOf("list_tasks"), bank_account_id: idOf("list_bank_accounts"),
  contact_group_id: idOf("list_contact_groups"), group_id: idOf("list_contact_groups"), sector_id: idOf("list_contact_sectors"),
  salutation_id: idOf("list_salutations"), title_id: idOf("list_titles"), activity_id: idOf("list_business_activities"),
  employee_id: idOf("list_employees"), purchase_order_id: idOf("list_purchase_orders"), profile_id: idOf("get_company_profile"),
  relation_id: idOf("list_contact_relations"), stock_location_id: idOf("list_stock_locations"), location_id: idOf("list_stock_locations"),
  area_id: idOf("list_stock_areas"), account_group_id: idOf("list_account_groups"), fictional_user_id: idOf("list_fictional_users"),
  communication_type_id: idOf("list_communication_types"), status_id: idOf("list_project_statuses"), type_id: idOf("list_project_types"),
  calendar_year_id: idOf("list_calendar_years"), template_id: idOf("list_document_templates"),
  year: new Date().getFullYear(), month: new Date().getMonth() + 1, business_year: new Date().getFullYear(),
  query: "a", customer_name: "a", search_term: "a", document_type: "invoice", document_id: idOf("list_invoices"),
  start_date: `${new Date().getFullYear()}-01-01`, end_date: `${new Date().getFullYear()}-12-31`,
  from: `${new Date().getFullYear()}-01-01`, to: `${new Date().getFullYear()}-12-31`, date: `${new Date().getFullYear()}-01-01`,
};
// generic fallback: <x>_id -> list_<x>s
for (const d of defs) for (const p of d.inputSchema.required ?? []) {
  if (POOL[p] === undefined && p.endsWith("_id")) {
    const stem = p.slice(0, -3);
    POOL[p] = idOf(`list_${stem}s`) ?? idOf(`list_${stem}es`) ?? idOf(`list_${stem.replace(/y$/, "ie")}s`);
  }
}

// 3) tools with required params
for (const d of defs.filter((x) => (x.inputSchema.required ?? []).length)) {
  const args: Record<string, unknown> = {};
  const missing: string[] = [];
  for (const p of d.inputSchema.required!) {
    const prop = d.inputSchema.properties?.[p];
    if (p === "search_criteria" || p === "criteria") args[p] = [{ field: "id", value: "0", criteria: ">" }];
    else if (prop?.enum?.length) args[p] = prop.enum[0];
    else if (POOL[p] !== undefined) args[p] = POOL[p];
    else missing.push(p);
  }
  if (d.inputSchema.properties?.limit) args.limit = 5;
  if (missing.length) {
    report[d.name] = { outcome: "skipped_no_data", detail: `no value for ${missing.join(", ")}`, ms: 0 };
    continue;
  }
  report[d.name] = await call(d.name, args);
  await sleep(150);
}

writeFileSync(process.env.OUT ?? "live-report.json", JSON.stringify({ firstIds: Object.fromEntries(Object.entries(POOL).filter(([, v]) => v !== undefined)), report }, null, 2));
const counts: Record<string, number> = {};
for (const r of Object.values(report)) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
console.log(JSON.stringify({ tools: defs.length, counts }));
