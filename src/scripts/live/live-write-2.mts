/**
 * Live WRITE test, part 2: the tools live-write.mts does not cover (sending, reminders,
 * quote/order/invoice workflows, all position types, reference data, users, payments,
 * payroll). Same safety rules as live-write.mts:
 *
 *   cd src && EXPECT_COMPANY="TestFirmaMPC" TOKEN_FILE=.bexio-oauth-test.json \
 *     npx tsx scripts/live/live-write-2.mts          (ONLY=payments: bank payments only)
 *
 * - Stops before the first write unless the company profile name equals EXPECT_COMPANY.
 * - Emails (send_invoice / send_quote / send_reminder) go only to the token user's own
 *   address (bexio allows nothing else during a trial anyway).
 * - Bank payments are created with an execution date one year ahead and deleted right
 *   away; they are never transmitted. Skipped when the company has no bank account with
 *   an IBAN.
 * - Destructive steps that cannot be undone (delete_tax) are exercised only against an id
 *   that does not exist (wiring check, nothing is deleted).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = process.env.ROOT ?? new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const EXPECT = process.env.EXPECT_COMPANY?.trim();
if (!EXPECT) {
  console.error("Set EXPECT_COMPANY to the exact name of the test company.");
  process.exit(2);
}
const token = JSON.parse(readFileSync(process.env.TOKEN_FILE ?? `${ROOT}/src/.bexio-oauth-test.json`, "utf8")).access_token as string;
const tools = await import(pathToFileURL(`${ROOT}/src/tools/index.ts`).href);
const { BexioClient } = await import(pathToFileURL(`${ROOT}/src/bexio-client.ts`).href);
const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: token });
const run = (name: string, args: Record<string, unknown> = {}) => {
  const h = tools.getHandler(name);
  if (!h) throw new Error(`tool ${name} is not registered`);
  return h(client, args);
};
const TAG = `ZZZ-TEST ${new Date().toISOString().slice(0, 16)}`;
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const today = day(0);
const rows = (r: any): any[] => (Array.isArray(r) ? r : r?.data ?? r?.results ?? []);
const idOf = (r: any) => r?.id ?? r?.data?.id ?? (Array.isArray(r) ? r[0]?.id : undefined);

type Step = { step: string; outcome: "ok" | "fail" | "skip"; detail?: string };
const report: Step[] = [];
const cleanup: Array<{ label: string; fn: () => Promise<unknown>; bestEffort?: boolean }> = [];
const later = (label: string, fn: () => Promise<unknown>, bestEffort = false) => cleanup.push({ label, fn, bestEffort });
const leftovers: string[] = [];

async function step<T>(name: string, fn: () => Promise<T>, check?: (r: T) => string | void): Promise<T | undefined> {
  try {
    const r = await fn();
    const problem = check?.(r);
    if (problem) throw new Error(`check failed: ${problem}`);
    report.push({ step: name, outcome: "ok" });
    console.log(`OK    ${name}`);
    return r;
  } catch (e: any) {
    const detail = `${e?.statusCode ?? ""} ${e?.message ?? e}`.trim().replace(/\s+/g, " ").slice(0, 300);
    report.push({ step: name, outcome: "fail", detail });
    console.log(`FAIL  ${name}: ${detail}`);
    return undefined;
  }
}
/** A call that must be rejected by bexio (proves the request reached the right endpoint). */
async function expectError(name: string, fn: () => Promise<unknown>, pattern: RegExp) {
  try {
    await fn();
    report.push({ step: name, outcome: "fail", detail: "expected an error, got success" });
    console.log(`FAIL  ${name}: expected an error`);
  } catch (e: any) {
    const msg = `${e?.statusCode ?? ""} ${e?.message ?? e}`;
    const ok = pattern.test(msg);
    report.push({ step: name, outcome: ok ? "ok" : "fail", detail: msg.slice(0, 200) });
    console.log(`${ok ? "OK  " : "FAIL"}  ${name} (expected error: ${msg.replace(/\s+/g, " ").slice(0, 110)})`);
  }
}
function skip(name: string, why: string) {
  report.push({ step: name, outcome: "skip", detail: why });
  console.log(`SKIP  ${name}: ${why}`);
}

// ---------------------------------------------------------------- safety gate
const prof: any = await run("get_company_profile");
const companyName = String((Array.isArray(prof) ? prof[0] : prof)?.name ?? "");
if (companyName !== EXPECT) {
  console.error(`ABORT: token belongs to "${companyName}", expected "${EXPECT}". Nothing was written.`);
  process.exit(3);
}
console.log(`Company check passed: "${companyName}". Tag: ${TAG}\n`);

try {
  const me: any = await run("get_current_user");
  const userId: number = me.id;
  const myEmail: string = me.email;
  const userName = [me.firstname, me.lastname].filter(Boolean).join(" ") || "Test";
  const taxes = rows(await run("list_taxes", { scope: "active", limit: 200 }));
  const salesTax = taxes.find((t) => t.type === "sales_tax" && Number(t.value) >= 8);
  const preTax = taxes.find((t) => t.type === "pre_tax_material" && Number(t.value) >= 8);
  const accounts = rows(await run("list_accounts", { limit: 2000 }));
  const acc = (no: string) => accounts.find((a) => String(a.account_no) === no);
  const revenue = acc("3200") ?? accounts.find((a) => String(a.account_no).startsWith("3"));
  const expenseAcc = acc("4000") ?? acc("6999") ?? accounts.find((a) => /^[4-6]/.test(String(a.account_no)));
  const cash = acc("1000") ?? acc("1020");
  const bank2 = acc("1020") ?? acc("1021");
  const line = (text: string, amount: number, price: number) => ({ type: "KbPositionCustom", text, amount, unit_price: price, tax_id: salesTax?.id, account_id: revenue?.id });

  // ONLY=payments runs just the bank payment block (e.g. after adding a bank account).
  if (process.env.ONLY !== "payments") {

  // ---------------------------------------------------------------- reference data
  const sal: any = await step("create_salutation", () => run("create_salutation", { name: `ZZZ Anrede ${Date.now() % 1e4}` }));
  if (idOf(sal)) {
    later("delete_salutation", () => run("delete_salutation", { salutation_id: idOf(sal) }));
    await step("update_salutation", () => run("update_salutation", { salutation_id: idOf(sal), name: `ZZZ Anrede B` }));
  }
  const title: any = await step("create_title", () => run("create_title", { name: `ZZZ Titel ${Date.now() % 1e4}` }));
  if (idOf(title)) {
    later("delete_title", () => run("delete_title", { title_id: idOf(title) }));
    await step("update_title", () => run("update_title", { title_id: idOf(title), name: `ZZZ Titel B` }));
  }
  const country: any = await step("create_country", () => run("create_country", { name: "ZZZ Tuvalu", name_short: "TV", iso3166_alpha2: "TV" }));
  if (idOf(country)) {
    later("delete_country", () => run("delete_country", { country_id: idOf(country) }));
    await step("update_country (partial, PR #36)", () => run("update_country", { country_id: idOf(country), country_data: { name: "ZZZ Tuvalu B" } }));
  }
  const existingCur = rows(await run("list_currencies")).map((c) => c.name);
  const curName = ["SEK", "NOK", "DKK", "PLN", "CZK", "HUF"].find((n) => !existingCur.includes(n)) ?? "ISK";
  const cur: any = await step(`create_currency (${curName})`, () => run("create_currency", { name: curName, round_factor: 0.05 }));
  if (idOf(cur)) {
    later("delete_currency", () => run("delete_currency", { currency_id: idOf(cur) }));
    await step("update_currency", () => run("update_currency", { currency_id: idOf(cur), currency_data: { round_factor: 0.01 } }));
  }
  await expectError("delete_tax (non-existent id, nothing deleted)", () => run("delete_tax", { tax_id: 999999 }), /404|not found/i);

  // ---------------------------------------------------------------- users
  const fu: any = await step("create_fictional_user", () => run("create_fictional_user", { user_data: { salutation_type: "male", firstname: "ZZZ", lastname: "Testperson", email: `zzz-test-${Date.now() % 1e6}@example.com` } }));
  if (idOf(fu)) {
    later("delete_fictional_user", () => run("delete_fictional_user", { user_id: idOf(fu) }));
    await step("update_fictional_user", () => run("update_fictional_user", { user_id: idOf(fu), user_data: { lastname: "Testperson B" } }));
  }

  // ---------------------------------------------------------------- contacts & misc
  const customer: any = await step("create_contact (customer)", () => run("create_contact", { contact_type: "company", name_1: `${TAG} Kunde`, mail: myEmail, user_id: userId }));
  const custId = idOf(customer);
  if (!custId) throw new Error("no customer, stopping");
  later("delete_contact (customer)", () => run("delete_contact", { contact_id: custId }));
  const person: any = await step("create_contact (person)", () => run("create_contact", { contact_type: "person", name_1: "ZZZ", name_2: "Kontaktperson", user_id: userId }));
  const personId = idOf(person);
  if (personId) {
    later("delete_contact (person)", () => run("delete_contact", { contact_id: personId }));
    await step("delete_contact + restore_contact", async () => {
      await run("delete_contact", { contact_id: personId });
      return run("restore_contact", { contact_id: personId });
    });
    const rel: any = await step("create_contact_relation", () => run("create_contact_relation", { relation_data: { contact_id: custId, contact_sub_id: personId, description: "a" } }));
    if (idOf(rel)) {
      later("delete_contact_relation", () => run("delete_contact_relation", { relation_id: idOf(rel) }));
      await step("update_contact_relation", () => run("update_contact_relation", { relation_id: idOf(rel), relation_data: { description: "b" } }));
    }
  }
  const addr: any = await step("create_additional_address", () => run("create_additional_address", { contact_id: custId, address_data: { name: "ZZZ Filiale", city: "Bern", postcode: "3000" } }));
  if (idOf(addr)) {
    later("delete_additional_address", () => run("delete_additional_address", { contact_id: custId, address_id: idOf(addr) }));
    await step("update_additional_address", () => run("update_additional_address", { contact_id: custId, address_id: idOf(addr), address_data: { city: "Thun", postcode: "3600" } }));
  }
  const note: any = await step("create_note", () => run("create_note", { user_id: userId, event_start: `${today} 09:00:00`, subject: `${TAG} Notiz`, contact_id: custId }));
  if (idOf(note)) {
    later("delete_note", () => run("delete_note", { note_id: idOf(note) }));
    await step("update_note", () => run("update_note", { note_id: idOf(note), note_data: { subject: `${TAG} Notiz B` } }));
  }
  const task: any = await step("create_task", () => run("create_task", { subject: `${TAG} Aufgabe`, user_id: userId }));
  if (idOf(task)) {
    later("delete_task", () => run("delete_task", { task_id: idOf(task) }));
    await step("update_task", () => run("update_task", { task_id: idOf(task), task_data: { subject: `${TAG} Aufgabe B` } }));
  }

  // ---------------------------------------------------------------- item for article positions
  const item: any = await step("create_item (for article positions)", () => run("create_item", { item_data: { intern_name: `${TAG} Artikel`, intern_code: `ZZZ2-${Date.now() % 1e6}`, article_type_id: 1, sale_price: 80, tax_income_id: salesTax?.id, account_id: revenue?.id } }));
  if (idOf(item)) later("delete_item", () => run("delete_item", { item_id: idOf(item) }));

  // ---------------------------------------------------------------- invoice: positions, comment, send, reminders
  const inv: any = await step("create_invoice (overdue, for reminders)", () =>
    run("create_invoice", { invoice_data: { title: `${TAG} Rechnung`, contact_id: custId, mwst_type: 0, mwst_is_net: true, is_valid_from: day(-45), is_valid_to: day(-15), positions: [line("Leistung", 1, 200)] } }));
  const invId = idOf(inv);
  if (invId) {
    later("delete_invoice", () => run("delete_invoice", { invoice_id: invId }));
    const doc = { document_type: "invoice", document_id: invId };
    const posTypes: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
      ["item", { article_id: idOf(item), amount: 2, unit_price: 80, tax_id: salesTax?.id, account_id: revenue?.id }, { amount: 3, article_id: idOf(item), unit_price: 80, tax_id: salesTax?.id, account_id: revenue?.id }],
      ["text", { text: "Hinweistext", show_pos_nr: false }, { text: "Hinweistext B" }],
      ["discount", { text: "Rabatt", is_percentual: true, value: "5" }, { text: "Rabatt B", is_percentual: true, value: "3" }],
      ["sub", { text: "Sammelposition", show_pos_nr: true }, { text: "Sammelposition B" }],
      ["subtotal", {}, { text: "Zwischensumme B" }],
      ["pagebreak", {}, { pagebreak: true }],
    ];
    for (const [t, create, edit] of posTypes) {
      if (t === "item" && !idOf(item)) { skip("item positions", "no item"); continue; }
      const p: any = await step(`create_${t}_position`, () => run(`create_${t}_position`, { ...doc, ...(Object.keys(create).length ? { position_data: create } : {}) }));
      if (idOf(p)) {
        await step(`edit_${t}_position`, () => run(`edit_${t}_position`, { ...doc, position_id: idOf(p), position_data: edit }));
        await step(`delete_${t}_position`, () => run(`delete_${t}_position`, { ...doc, position_id: idOf(p) }));
      }
    }
    await step("create_comment", () => run("create_comment", { document_type: "kb_invoice", document_id: invId, comment_data: { text: `${TAG} Kommentar`, user_id: userId, user_name: userName, is_public: false } }));
    const issued = await step("issue_invoice", () => run("issue_invoice", { invoice_id: invId }));
    if (issued !== undefined) {
      later("revert_invoice_to_draft (cleanup)", () => run("revert_invoice_to_draft", { invoice_id: invId }), true);
      await step("mark_invoice_as_sent", () => run("mark_invoice_as_sent", { invoice_id: invId }));
      await step(`send_invoice (to ${myEmail})`, () => run("send_invoice", { invoice_id: invId, recipient_email: myEmail, subject: `${TAG} Testrechnung`, message: "Automatischer Test des MCP-Servers. Bitte ignorieren." }));
      const rem: any = await step("create_reminder", () => run("create_reminder", { invoice_id: invId, reminder_data: {} }));
      const remId = idOf(rem);
      if (remId) {
        later("delete_reminder", () => run("delete_reminder", { invoice_id: invId, reminder_id: remId }));
        await step("mark_reminder_as_sent", () => run("mark_reminder_as_sent", { invoice_id: invId, reminder_id: remId }));
        await step("mark_reminder_as_unsent", () => run("mark_reminder_as_unsent", { invoice_id: invId, reminder_id: remId }));
        await step(`send_reminder (to ${myEmail})`, () => run("send_reminder", { invoice_id: invId, reminder_id: remId, recipient_email: myEmail, subject: `${TAG} Testmahnung`, message: "Automatischer Test. Bitte ignorieren." }));
        await step("delete_reminder", async () => {
          cleanup.splice(cleanup.findIndex((c) => c.label === "delete_reminder"), 1);
          return run("delete_reminder", { invoice_id: invId, reminder_id: remId });
        });
      }
    }
    const copy: any = await step("copy_invoice", () => run("copy_invoice", { invoice_id: invId }));
    if (idOf(copy)) {
      later("delete_invoice (copy)", () => run("delete_invoice", { invoice_id: idOf(copy) }));
      const ok = await step("issue_invoice (copy)", () => run("issue_invoice", { invoice_id: idOf(copy) }));
      if (ok !== undefined) {
        later("revert_invoice_to_draft (copy, cleanup)", () => run("revert_invoice_to_draft", { invoice_id: idOf(copy) }), true);
        await step("cancel_invoice (copy; bexio keeps cancelled invoices)", () => run("cancel_invoice", { invoice_id: idOf(copy) }));
      }
    }
  }

  // ---------------------------------------------------------------- quotes
  const q: any = await step("create_quote", () => run("create_quote", { contact_id: custId, quote_data: { title: `${TAG} Offerte`, positions: [line("Offertposition", 1, 300)] } }));
  const qId = idOf(q);
  if (qId) {
    later("delete_quote", () => run("delete_quote", { quote_id: qId }));
    later("revert_quote_to_draft (cleanup)", () => run("revert_quote_to_draft", { quote_id: qId }), true);
    await step("edit_quote", () => run("edit_quote", { quote_id: qId, quote_data: { title: `${TAG} Offerte B` } }));
    await step("issue_quote", () => run("issue_quote", { quote_id: qId }));
    await step("mark_quote_as_sent", () => run("mark_quote_as_sent", { quote_id: qId }));
    await step(`send_quote (to ${myEmail})`, () => run("send_quote", { quote_id: qId, recipient_email: myEmail, subject: `${TAG} Testofferte`, message: "Automatischer Test. Bitte ignorieren." }));
    await step("accept_quote", () => run("accept_quote", { quote_id: qId }));
    const o2: any = await step("create_order_from_quote", () => run("create_order_from_quote", { quote_id: qId }));
    if (idOf(o2)) later("delete_order (from quote)", () => run("delete_order", { order_id: idOf(o2) }));
    const i2: any = await step("create_invoice_from_quote", () => run("create_invoice_from_quote", { quote_id: qId }));
    if (idOf(i2)) later("delete_invoice (from quote)", () => run("delete_invoice", { invoice_id: idOf(i2) }));
    const q2: any = await step("copy_quote", () => run("copy_quote", { quote_id: qId }));
    if (idOf(q2)) {
      later("delete_quote (copy)", () => run("delete_quote", { quote_id: idOf(q2) }));
      later("revert_quote_to_draft (copy, cleanup)", () => run("revert_quote_to_draft", { quote_id: idOf(q2) }), true);
      await step("issue_quote (copy)", () => run("issue_quote", { quote_id: idOf(q2) }));
      await step("decline_quote", () => run("decline_quote", { quote_id: idOf(q2) }));
      await step("reissue_quote", () => run("reissue_quote", { quote_id: idOf(q2) }));
      await step("revert_quote_to_draft", () => run("revert_quote_to_draft", { quote_id: idOf(q2) }));
    }
  }

  // ---------------------------------------------------------------- orders & deliveries
  const o: any = await step("create_order", () => run("create_order", { order_data: { title: `${TAG} Auftrag`, contact_id: custId, positions: [line("Auftragsposition", 2, 50)] } }));
  const oId = idOf(o);
  if (oId) {
    later("delete_order", () => run("delete_order", { order_id: oId }));
    await step("edit_order", () => run("edit_order", { order_id: oId, order_data: { title: `${TAG} Auftrag B` } }));
    await step("edit_order_repetition (monthly)", () => run("edit_order_repetition", { order_id: oId, repetition_data: { start: day(30), end: day(400), repetition: { type: "monthly", interval: 1, schedule: "fixed_day" } } }));
    await step("delete_order_repetition", () => run("delete_order_repetition", { order_id: oId }));
    const inv3: any = await step("create_invoice_from_order", () => run("create_invoice_from_order", { order_id: oId }));
    if (idOf(inv3)) later("delete_invoice (from order)", () => run("delete_invoice", { invoice_id: idOf(inv3) }));
    const del: any = await step("create_delivery_from_order", () => run("create_delivery_from_order", { order_id: oId }));
    if (idOf(del)) {
      await step("issue_delivery", () => run("issue_delivery", { delivery_id: idOf(del) }));
      leftovers.push(`delivery ${idOf(del)} (bexio offers no delete for deliveries)`);
    }
  }

  // ---------------------------------------------------------------- projects
  const st = rows(await run("list_project_statuses"));
  const ty = rows(await run("list_project_types"));
  const pr: any = await step("create_project", () => run("create_project", { user_id: userId, name: `${TAG} Projekt`, contact_id: custId, pr_state_id: st[0]?.id, pr_project_type_id: ty[0]?.id }));
  const prId = idOf(pr);
  if (prId) {
    later("delete_project", () => run("delete_project", { project_id: prId }));
    await step("update_project", () => run("update_project", { project_id: prId, project_data: { comment: "edited" } }));
    await step("archive_project", () => run("archive_project", { project_id: prId }));
    await step("unarchive_project", () => run("unarchive_project", { project_id: prId }));
    const wp: any = await step("create_work_package", () => run("create_work_package", { project_id: prId, name: "ZZZ Paket" }));
    if (idOf(wp)) {
      later("delete_work_package", () => run("delete_work_package", { project_id: prId, workpackage_id: idOf(wp) }));
      await step("update_work_package", () => run("update_work_package", { project_id: prId, workpackage_id: idOf(wp), workpackage_data: { name: "ZZZ Paket B", estimated_time: "03:00" } }));
    }
  }

  // ---------------------------------------------------------------- accounting
  if (cash && expenseAcc && bank2) {
    const g: any = await step("create_manual_group_entry (Sammelbuchung)", () =>
      run("create_manual_group_entry", { date: today, reference_nr: "ZZZ", entries: [
        { debit_account_id: expenseAcc.id, credit_account_id: cash.id, amount: 30, description: `${TAG} Teil 1` },
        { debit_account_id: expenseAcc.id, credit_account_id: cash.id, amount: 20, description: `${TAG} Teil 2` },
      ] }));
    if (idOf(g)) {
      later("delete_manual_entry (group)", () => run("delete_manual_entry", { entry_id: idOf(g) }));
      await step("update_manual_entry", () => run("update_manual_entry", { entry_id: idOf(g), entry_data: { reference_nr: "ZZZ-B" } }));
    }
  }
  const years = rows(await run("list_calendar_years")).map((y) => String(y.start ?? "").slice(0, 4));
  const next = String(new Date().getFullYear() + 1);
  if (!years.includes(next)) {
    try {
      await run("create_calendar_year", { year: next });
      report.push({ step: `create_calendar_year ${next}`, outcome: "ok" });
      console.log(`OK    create_calendar_year ${next}`);
      leftovers.push(`calendar year ${next} (no delete endpoint; harmless, bexio needs it anyway)`);
    } catch (e: any) {
      if (/fiscal_year_missing/.test(String(e?.message))) skip(`create_calendar_year ${next}`, "bexio needs the business year first (not creatable via API); request reached bexio with the VAT defaults");
      else { report.push({ step: `create_calendar_year ${next}`, outcome: "fail", detail: String(e?.message).slice(0, 200) }); console.log(`FAIL  create_calendar_year: ${e?.message}`); }
    }
  } else skip("create_calendar_year", `${next} exists already`);

  // ---------------------------------------------------------------- purchase
  const sup: any = await step("create_contact (supplier)", () => run("create_contact", { contact_type: "company", name_1: `${TAG} Lieferant`, user_id: userId }));
  const supId = idOf(sup);
  if (supId) {
    later("delete_contact (supplier)", () => run("delete_contact", { contact_id: supId }));
    const exp: any = await step("create_expense", () => run("create_expense", { expense_data: { supplier_id: supId, title: `${TAG} Spesen`, paid_on: today, currency_code: "CHF", amount: 12, tax_id: preTax?.id, booking_account_id: expenseAcc?.id } }));
    if (exp?.id) {
      later("delete_expense", () => run("delete_expense", { expense_id: exp.id }));
      await step("update_expense", () => run("update_expense", { expense_id: exp.id, expense_data: { title: `${TAG} Spesen B`, amount: 13 } }));
    }
    const po: any = await step("create_purchase_order", () => run("create_purchase_order", { purchase_order_data: { contact_id: supId, title: `${TAG} Bestellung`, user_id: userId } }));
    if (idOf(po)) {
      later("delete_purchase_order", () => run("delete_purchase_order", { purchase_order_id: idOf(po) }));
      await step("update_purchase_order", () => run("update_purchase_order", { purchase_order_id: idOf(po), purchase_order_data: { title: `${TAG} Bestellung B` } }));
    }
    const bill: any = await step("create_bill", () => run("create_bill", { bill_data: {
      supplier_id: supId, contact_partner_id: supId, bill_date: today, due_date: day(30), currency_code: "CHF", title: `${TAG} LR`,
      item_net: false, manual_amount: false, amount_calc: 54, address: { lastname_company: `${TAG} Lieferant`, type: "COMPANY" },
      line_items: [{ position: 0, title: "Material", amount: 54, booking_account_id: expenseAcc?.id, tax_id: preTax?.id }],
    } }));
    if (bill?.id) {
      later("delete_bill", () => run("delete_bill", { bill_id: bill.id }));
      later("revert_bill_to_draft (cleanup)", () => run("revert_bill_to_draft", { bill_id: bill.id }), true);
      await expectError("mark_bill_as_paid (returns guidance)", () => run("mark_bill_as_paid", { bill_id: bill.id }), /create_outgoing_payment/);
      if (await step("issue_bill", () => run("issue_bill", { bill_id: bill.id })) !== undefined) {
        const op: any = await step("create_outgoing_payment", () => run("create_outgoing_payment", { payment_data: { bill_id: bill.id, payment_type: "MANUAL", amount: 20, currency_code: "CHF", exchange_rate: 1, execution_date: today, is_salary_payment: false, sender_bank_account_id: 1 } }));
        if (op?.id) {
          later("delete_outgoing_payment", () => run("delete_outgoing_payment", { payment_id: op.id }));
          await expectError("update_outgoing_payment on MANUAL (bexio: only IBAN/QR)", () => run("update_outgoing_payment", { payment_id: op.id, payment_data: { amount: 25, execution_date: today, is_salary_payment: false } }), /IBAN or QR/);
        }
      }
    }
  }

  } // end of ONLY !== "payments"

  // ---------------------------------------------------------------- bank payments (v4 and deprecated v3)
  const banks = rows(await run("list_bank_accounts"));
  const ibanAccount = banks.find((b) => b.type !== "cash" && (b.iban_nr || b.qr_invoice_iban));
  if (!ibanAccount) {
    for (const t of ["create_banking_payment", "update_banking_payment", "cancel_banking_payment", "delete_banking_payment", "create_iban_payment", "update_iban_payment", "create_qr_payment", "update_qr_payment"])
      skip(t, "the company has no bank account with an IBAN (only a cash account); add one in bexio to test payments");
  } else {
    // formally valid IBAN at PostFinance (clearing 09000) with a made-up account number:
    // bexio checks that the bank exists; the payment is deleted right away and never sent
    const recipient = { name: "ZZZ Test Empfaenger", iban: "CH7809000000012345678", address: { street_name: "Teststrasse", house_number: "1", zip: "8000", city: "Zuerich", country_code: "CH" } };
    const pay: any = await step("create_banking_payment (v4, +1 year, deleted again)", () =>
      run("create_banking_payment", { payment_data: { account_id: ibanAccount.id, type: "iban", amount: 0.05, currency: "CHF", execution_date: day(365), is_salary: false, recipient, message: "ZZZ-TEST" } }));
    const pid = pay?.uuid ?? pay?.id;
    if (pid) {
      later("delete_banking_payment", () => run("delete_banking_payment", { payment_id: pid }));
      await step("get_banking_payment", () => run("get_banking_payment", { payment_id: pid }), (r: any) => (r?.status !== "open" ? `status ${r?.status}` : undefined));
      await step("update_banking_payment (partial: amount only)", () => run("update_banking_payment", { payment_id: pid, payment_data: { amount: 0.1 } }),
        (r: any) => (Number(r?.amount) !== 0.1 ? `amount ${r?.amount}` : undefined));
      await expectError("cancel_banking_payment (open payment: bexio refuses by status)", () => run("cancel_banking_payment", { payment_id: pid }), /^(?!.*body is empty).*(4\d\d|status|cancel)/is);
    }
    // outgoing IBAN payment on a supplier bill (update_outgoing_payment only works for IBAN/QR).
    // bexio needs a calendar year for the execution date, so stay in the current year.
    const lastDayOfYear = `${new Date().getFullYear()}-12-30`;
    const sup2: any = await step("create_contact (supplier for IBAN bill payment)", () => run("create_contact", { contact_type: "company", name_1: "ZZZ-TEST Lieferant IBAN" }));
    if (idOf(sup2)) {
      later("delete_contact (supplier IBAN)", () => run("delete_contact", { contact_id: idOf(sup2) }));
      const accounts2 = rows(await run("list_accounts", { limit: 2000 }));
      const exp2 = accounts2.find((a) => String(a.account_no) === "4000") ?? accounts2.find((a) => /^[4-6]/.test(String(a.account_no)));
      const taxes2 = rows(await run("list_taxes", { scope: "active", limit: 200 }));
      const pre2 = taxes2.find((t) => t.type === "pre_tax_material" && Number(t.value) >= 8);
      const b2: any = await step("create_bill (for IBAN payment)", () => run("create_bill", { bill_data: {
        supplier_id: idOf(sup2), contact_partner_id: idOf(sup2), bill_date: today, due_date: day(30), currency_code: "CHF", title: "ZZZ-TEST LR IBAN",
        item_net: false, manual_amount: false, amount_calc: 10, address: { lastname_company: "ZZZ-TEST Lieferant IBAN", type: "COMPANY" },
        line_items: [{ position: 0, title: "Material", amount: 10, booking_account_id: exp2?.id, tax_id: pre2?.id }],
      } }));
      if (b2?.id) {
        later("delete_bill (IBAN)", () => run("delete_bill", { bill_id: b2.id }));
        later("revert_bill_to_draft (IBAN, cleanup)", () => run("revert_bill_to_draft", { bill_id: b2.id }), true);
        if (await step("issue_bill (IBAN)", () => run("issue_bill", { bill_id: b2.id })) !== undefined) {
          const op: any = await step("create_outgoing_payment (IBAN)", () => run("create_outgoing_payment", { payment_data: {
            bill_id: b2.id, payment_type: "IBAN", amount: 10, currency_code: "CHF", exchange_rate: 1, execution_date: lastDayOfYear, is_salary_payment: false,
            sender_bank_account_id: ibanAccount.id, fee_type: "NO_FEE", receiver_iban: recipient.iban, receiver_name: recipient.name,
            receiver_street: "Teststrasse", receiver_house_no: "1", receiver_city: "Zuerich", receiver_postcode: "8000", receiver_country_code: "CH", message: "ZZZ-TEST",
          } }));
          if (op?.id) {
            later("delete_outgoing_payment (IBAN)", () => run("delete_outgoing_payment", { payment_id: op.id }));
            await step("update_outgoing_payment (IBAN, #8)", () => run("update_outgoing_payment", { payment_id: op.id, payment_data: { amount: 9.5, execution_date: lastDayOfYear, is_salary_payment: false } }),
              (r: any) => (Number(r?.amount) !== 9.5 ? `amount ${r?.amount}` : undefined));
          }
        }
      }
    }
    // v3.0 IBAN/QR payment endpoints: bexio answers 403 to OAuth apps (deprecated API;
    // a Personal Access Token may still reach them). Checked as an expected refusal.
    const v3 = { bank_account_id: ibanAccount.id, currency: "CHF", amount: 0.05, recipient_name: "ZZZ Test Empfaenger", recipient_street: "Teststrasse", recipient_house_number: "1", recipient_zip: "8000", recipient_city: "Zuerich", recipient_country_code: "CH", execution_date: day(365) };
    await expectError("create_iban_payment (v3: not available to OAuth apps)", () => run("create_iban_payment", { ...v3, iban: recipient.iban, message: "ZZZ-TEST" }), /403/);
    await expectError("create_qr_payment (v3: not available to OAuth apps)", () => run("create_qr_payment", { ...v3, iban: "CH4431999123000889012", qr_reference_nr: "210000000003139471430009017" }), /403/);
  }

  // ---------------------------------------------------------------- payroll
  const payroll = await run("list_employees").then(() => true, () => false);
  if (!payroll) {
    for (const t of ["create_employee", "update_employee", "create_absence", "update_absence", "delete_absence"])
      skip(t, "bexio payroll is not active in this company");
  } else {
    skip("payroll writes", "payroll is active: run them deliberately, employees cannot be deleted via the API");
  }
} finally {
  console.log(`\n--- cleanup (${cleanup.length}) ---`);
  for (const c of cleanup.reverse()) {
    try {
      await c.fn();
      console.log(`cleaned ${c.label}`);
    } catch (e: any) {
      if (c.bestEffort) continue;
      const msg = `${c.label}: ${(e?.message ?? e).toString().replace(/\s+/g, " ").slice(0, 160)}`;
      leftovers.push(msg);
      console.log(`LEFT  ${msg}`);
    }
  }
  const counts = report.reduce<Record<string, number>>((a, s) => ((a[s.outcome] = (a[s.outcome] ?? 0) + 1), a), {});
  writeFileSync(process.env.OUT ?? "live-write-2-report.json", JSON.stringify({ company: EXPECT, tag: TAG, counts, report, leftovers }, null, 2));
  console.log(`\nresult: ${JSON.stringify(counts)}`);
  for (const l of leftovers) console.log(`left in company: ${l}`);
}
