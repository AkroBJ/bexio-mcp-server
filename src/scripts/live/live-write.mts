/**
 * Live WRITE test of the MCP tools against ONE bexio test company.
 *
 *   cd src && EXPECT_COMPANY="TestFirmaMPC" TOKEN_FILE=.bexio-oauth-test.json \
 *     npx tsx scripts/live/live-write.mts
 *
 * SAFETY
 * - Before the first write the company profile is read; if its name is not exactly
 *   EXPECT_COMPANY the script stops without writing anything. EXPECT_COMPANY has no
 *   default, so it cannot run against a company by accident.
 * - Every record it creates is tagged "ZZZ-TEST" and deleted again at the end (LIFO),
 *   also when a step fails. What could not be deleted is listed.
 * - Runs the real tool handlers (the code the MCP server executes), not raw HTTP.
 *
 * Output: one line per step (OK / FAIL / SKIP) and a JSON report (OUT, default
 * live-write-report.json).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = process.env.ROOT ?? new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const EXPECT = process.env.EXPECT_COMPANY?.trim();
if (!EXPECT) {
  console.error("Set EXPECT_COMPANY to the exact name of the test company.");
  process.exit(2);
}
const tokenFile = process.env.TOKEN_FILE ?? `${ROOT}/src/.bexio-oauth-test.json`;
const token = JSON.parse(readFileSync(tokenFile, "utf8")).access_token as string;
const tools = await import(pathToFileURL(`${ROOT}/src/tools/index.ts`).href);
const { BexioClient } = await import(pathToFileURL(`${ROOT}/src/bexio-client.ts`).href);
const guard = await import(pathToFileURL(`${ROOT}/src/shared/path-guard.ts`).href);
guard.setTransportMode?.("stdio");

const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: token });
const run = (name: string, args: Record<string, unknown> = {}) => {
  const h = tools.getHandler(name);
  if (!h) throw new Error(`tool ${name} is not registered`);
  return h(client, args);
};
const TAG = `ZZZ-TEST ${new Date().toISOString().slice(0, 16)}`;
const today = new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rows = (r: any): any[] => (Array.isArray(r) ? r : r?.data ?? r?.results ?? []);
const idOf = (r: any) => r?.id ?? r?.data?.id ?? (Array.isArray(r) ? r[0]?.id : undefined);

type Step = { step: string; outcome: "ok" | "fail" | "skip"; detail?: string; ms: number };
const report: Step[] = [];
const cleanup: Array<{ label: string; fn: () => Promise<unknown> }> = [];
const later = (label: string, fn: () => Promise<unknown>) => cleanup.push({ label, fn });

async function step<T>(name: string, fn: () => Promise<T>, check?: (r: T) => string | void): Promise<T | undefined> {
  const t0 = Date.now();
  try {
    const r = await fn();
    const problem = check?.(r);
    if (problem) throw new Error(`check failed: ${problem}`);
    report.push({ step: name, outcome: "ok", ms: Date.now() - t0 });
    console.log(`OK    ${name}`);
    return r;
  } catch (e: any) {
    const detail = `${e?.statusCode ?? ""} ${e?.message ?? e}`.trim().slice(0, 400);
    report.push({ step: name, outcome: "fail", detail, ms: Date.now() - t0 });
    console.log(`FAIL  ${name}: ${detail}`);
    return undefined;
  }
}
function skip(name: string, why: string) {
  report.push({ step: name, outcome: "skip", detail: why, ms: 0 });
  console.log(`SKIP  ${name}: ${why}`);
}

// ---------------------------------------------------------------- safety gate
const profiles = rows(await run("get_company_profile")).length ? rows(await run("get_company_profile")) : [await run("get_company_profile")];
const companyName = String(profiles[0]?.name ?? "");
if (companyName !== EXPECT) {
  console.error(`ABORT: token belongs to company "${companyName}", expected "${EXPECT}". Nothing was written.`);
  process.exit(3);
}
console.log(`Company check passed: "${companyName}". Tag: ${TAG}\n`);

try {
  // ---------------------------------------------------------------- lookups
  const me: any = await run("get_current_user");
  const userId: number = me.id;
  const taxes = rows(await run("list_taxes", { scope: "active", limit: 200 }));
  const salesTax = taxes.find((t) => t.type === "sales_tax" && Number(t.value) > 0) ?? taxes.find((t) => t.type === "sales_tax");
  // bexio's input-tax types are pre_tax_material / pre_tax_investment (not "pre_tax")
  const preTax = taxes.find((t) => t.type === "pre_tax_material" && Number(t.value) >= 8) ?? taxes.find((t) => String(t.type).startsWith("pre_tax"));
  const accounts = rows(await run("list_accounts", { limit: 2000 }));
  const acc = (no: string) => accounts.find((a) => String(a.account_no) === no);
  const revenue = acc("3200") ?? acc("3400") ?? accounts.find((a) => String(a.account_no).startsWith("3"));
  const expenseAcc = acc("4000") ?? acc("6500") ?? accounts.find((a) => /^[4-6]/.test(String(a.account_no)));
  const cash = acc("1000") ?? acc("1020") ?? accounts.find((a) => String(a.account_no).startsWith("10"));
  const bankAccounts = rows(await run("list_bank_accounts"));
  const currencies = rows(await run("list_currencies"));
  const chf = currencies.find((c) => c.name === "CHF");
  console.log(`lookups: user ${userId}, sales tax ${salesTax?.id}, pre tax ${preTax?.id}, revenue ${revenue?.account_no}, expense ${expenseAcc?.account_no}, cash ${cash?.account_no}, bank accounts ${bankAccounts.length}\n`);

  // ---------------------------------------------------------------- reference data
  const group: any = await step("create_contact_group", () => run("create_contact_group", { name: `${TAG} Gruppe` }));
  if (idOf(group)) {
    later("delete_contact_group", () => run("delete_contact_group", { group_id: idOf(group) }));
    await step("update_contact_group", () => run("update_contact_group", { group_id: idOf(group), name: `${TAG} Gruppe 2` }));
  }
  const unit: any = await step("create_unit", () => run("create_unit", { name: `ZZZ${Date.now() % 100000}` }));
  if (idOf(unit)) {
    later("delete_unit", () => run("delete_unit", { unit_id: idOf(unit) }));
    await step("update_unit (PR #36)", () => run("update_unit", { unit_id: idOf(unit), name: `ZZZ${Date.now() % 100000}b` }));
  }
  // bexio has no delete for business activities: create one only on the first run,
  // later runs reuse it so the test company does not fill up.
  const existingActivity = rows(await run("list_business_activities")).find((a) => String(a.name).startsWith("ZZZ-TEST"));
  const activity: any = existingActivity
    ? (skip("create_business_activity", `reusing ${existingActivity.id} (bexio cannot delete business activities)`), existingActivity)
    : await step("create_business_activity", () => run("create_business_activity", { name: `${TAG} Beratung` }));

  // ---------------------------------------------------------------- contacts
  const contact: any = await step("create_contact (street fields, #17)", () =>
    run("create_contact", { contact_type: "company", name_1: `${TAG} Kunde AG`, street_name: "Teststrasse", house_number: "1", postcode: "8000", city: "Zürich", mail: "test@example.ch", user_id: userId }));
  const contactId = idOf(contact);
  if (contactId) later("delete_contact", () => run("delete_contact", { contact_id: contactId }));
  const supplier: any = await step("create_contact (supplier)", () => run("create_contact", { contact_type: "company", name_1: `${TAG} Lieferant GmbH`, user_id: userId }));
  const supplierId = idOf(supplier);
  if (supplierId) later("delete_contact (supplier)", () => run("delete_contact", { contact_id: supplierId }));
  const person: any = await step("create_contact (person)", () => run("create_contact", { contact_type: "person", name_1: "ZZZTest", name_2: "Person", user_id: userId }));
  const personId = idOf(person);
  if (personId) later("delete_contact (person)", () => run("delete_contact", { contact_id: personId }));
  if (contactId) {
    await step("update_contact (partial, keeps name)", () => run("update_contact", { contact_id: contactId, contact_data: { remarks: "edited by live test" } }),
      (r: any) => (r?.name_1 && !String(r.name_1).includes("Kunde AG") ? `name_1 lost: ${r.name_1}` : undefined));
    const addr: any = await step("create_additional_address", () => run("create_additional_address", { contact_id: contactId, address_data: { name: `${TAG} Filiale`, street_name: "Nebenweg", house_number: "2", postcode: "3000", city: "Bern" } }));
    if (idOf(addr)) later("delete_additional_address", () => run("delete_additional_address", { contact_id: contactId, address_id: idOf(addr) }));
    if (personId) {
      const rel: any = await step("create_contact_relation", () => run("create_contact_relation", { relation_data: { contact_id: contactId, contact_sub_id: personId, description: TAG } }));
      if (idOf(rel)) later("delete_contact_relation", () => run("delete_contact_relation", { relation_id: idOf(rel) }));
    }
  }
  const bulk: any = await step("bulk_create_contacts (2)", () =>
    run("bulk_create_contacts", { contacts: [{ contact_type: "company", name_1: `${TAG} Bulk 1` }, { contact_type: "company", name_1: `${TAG} Bulk 2` }] }),
    (r: any) => (r?.summary?.created !== 2 ? JSON.stringify(r?.summary ?? r).slice(0, 200) : undefined));
  for (const res of bulk?.results ?? []) if (res.success && idOf(res.contact)) later("delete_contact (bulk)", () => run("delete_contact", { contact_id: idOf(res.contact) }));

  // ---------------------------------------------------------------- items
  const item: any = await step("create_item (tax_id mapped to tax_income_id)", () =>
    run("create_item", { item_data: { intern_name: `${TAG} Artikel`, intern_code: `ZZZ-${Date.now() % 1e6}`, article_type_id: 1, sale_price: 100, purchase_price: "40.00", tax_id: salesTax?.id, account_id: revenue?.id } }));
  const itemId = idOf(item);
  if (itemId) {
    later("delete_item", () => run("delete_item", { item_id: itemId }));
    await step("edit_item (partial, #19)", () => run("edit_item", { item_id: itemId, item_data: { sale_price: 120 } }),
      (r: any) => (r?.intern_name && !String(r.intern_name).includes("Artikel") ? "intern_name wiped" : undefined));
    await step("search_items (live fix)", () => run("search_items", { query: "ZZZ-TEST" }), (r: any) => (!rows(r).some((x) => x.id === itemId) ? "created item not found" : undefined));
  }

  // ---------------------------------------------------------------- sales documents
  let invoiceId: number | undefined;
  if (contactId) {
    const inv: any = await step("create_invoice (custom+text+free+credit lines, no user_id, is_valid_until)", () =>
      run("create_invoice", {
        invoice_data: {
          title: `${TAG} Rechnung`, contact_id: contactId, mwst_type: 0, mwst_is_net: true, is_valid_until: inDays(30),
          positions: [
            { type: "KbPositionCustom", text: "Beratung", amount: 2, unit_price: 150, tax_id: salesTax?.id, account_id: revenue?.id },
            { type: "KbPositionText", text: "Hinweis ohne Preis" },
            { type: "KbPositionCustom", text: "Gratis", amount: 1, unit_price: 0, tax_id: salesTax?.id, account_id: revenue?.id },
            { type: "KbPositionCustom", text: "Gutschrift", amount: 1, unit_price: -50, tax_id: salesTax?.id, account_id: revenue?.id },
          ],
        },
      }),
      (r: any) => (r?.is_valid_to !== inDays(30) ? `due date not kept: is_valid_to=${r?.is_valid_to}` : r?.user_id !== userId ? `user_id ${r?.user_id}` : undefined));
    invoiceId = idOf(inv);
    if (invoiceId) {
      later("delete_invoice", () => run("delete_invoice", { invoice_id: invoiceId }));
      await step("edit_invoice (partial, #19)", () => run("edit_invoice", { invoice_id: invoiceId, invoice_data: { title: `${TAG} Rechnung geändert` } }),
        (r: any) => (r?.contact_id !== contactId ? "contact lost" : undefined));
      const pos: any = await step("create_default_position (numbers as strings)", () =>
        run("create_default_position", { document_type: "invoice", document_id: invoiceId, position_data: { text: "Zusatz", amount: 1.5, unit_price: 80, tax_id: salesTax?.id, account_id: revenue?.id } }));
      if (idOf(pos)) {
        await step("edit_default_position", () => run("edit_default_position", { document_type: "invoice", document_id: invoiceId, position_id: idOf(pos), position_data: { text: "Zusatz 2", amount: 2, unit_price: 80, tax_id: salesTax?.id, account_id: revenue?.id } }));
        await step("list_default_positions", () => run("list_default_positions", { document_type: "invoice", document_id: invoiceId }));
        await step("delete_default_position", () => run("delete_default_position", { document_type: "invoice", document_id: invoiceId, position_id: idOf(pos) }));
      }
      await step("create_subtotal_position (no position_data)", () => run("create_subtotal_position", { document_type: "invoice", document_id: invoiceId }));
      await step("create_pagebreak_position (no position_data)", () => run("create_pagebreak_position", { document_type: "invoice", document_id: invoiceId }));
      await step("get_invoice_pdf", () => run("get_invoice_pdf", { invoice_id: invoiceId }));
      const exact: any = await step("search_invoices contact_id = (criteria fix)", () => run("search_invoices", { filters: [{ field: "contact_id", operator: "=", value: String(contactId) }] }),
        (r: any) => (rows(r).length !== 1 ? `expected 1 invoice, got ${rows(r).length}` : undefined));
      void exact;
      const issued: any = await step("issue_invoice", () => run("issue_invoice", { invoice_id: invoiceId }));
      if (issued) {
        const pay: any = await step("create_payment (invoice)", () => run("create_payment", { invoice_id: invoiceId, payment_data: { date: today, value: "50.00" } }));
        if (idOf(pay)) await step("delete_payment (invoice)", () => run("delete_payment", { invoice_id: invoiceId, payment_id: idOf(pay) }));
        // an issued invoice cannot be deleted: back to draft first, then delete runs in cleanup
        later("revert_invoice_to_draft (cleanup)", () => run("revert_invoice_to_draft", { invoice_id: invoiceId }));
      }
    }
    const quote: any = await step("create_quote (user_id defaulted)", () =>
      run("create_quote", { contact_id: contactId, quote_data: { title: `${TAG} Offerte`, positions: [{ type: "KbPositionCustom", text: "Offertposition", amount: 1, unit_price: 99.5, tax_id: salesTax?.id, account_id: revenue?.id }] } }),
      (r: any) => (r?.user_id !== userId ? `user_id ${r?.user_id}` : undefined));
    if (idOf(quote)) later("delete_quote", () => run("delete_quote", { quote_id: idOf(quote) }));
    const order: any = await step("create_order (documented schema)", () =>
      run("create_order", { order_data: { title: `${TAG} Auftrag`, contact_id: contactId, positions: [{ type: "KbPositionCustom", text: "Auftragsposition", amount: "3", unit_price: "10.00", tax_id: salesTax?.id, account_id: revenue?.id }] } }));
    if (idOf(order)) later("delete_order", () => run("delete_order", { order_id: idOf(order) }));
  }

  // ---------------------------------------------------------------- notes & tasks
  if (contactId) {
    const note: any = await step("create_note (no is_public, PR #31)", () => run("create_note", { user_id: userId, event_start: `${today} 10:00:00`, subject: `${TAG} Notiz`, contact_id: contactId }));
    if (idOf(note)) later("delete_note", () => run("delete_note", { note_id: idOf(note) }));
  }
  const prios = rows(await run("list_task_priorities").catch(() => []));
  const states = rows(await run("list_task_statuses").catch(() => []));
  const task: any = await step("create_task (priority/status, PR #33)", () =>
    run("create_task", { subject: `${TAG} Aufgabe`, user_id: userId, task_priority_id: prios[0]?.id, task_status_id: states[0]?.id }));
  if (idOf(task)) {
    later("delete_task", () => run("delete_task", { task_id: idOf(task) }));
    await step("get_task: priority stored", () => run("get_task", { task_id: idOf(task) }),
      (r: any) => (prios[0] && r?.todo_priority_id !== prios[0].id ? `todo_priority_id=${r?.todo_priority_id}` : undefined));
  }

  // ---------------------------------------------------------------- projects & time
  if (contactId) {
    const pState = rows(await run("list_project_statuses"))[0];
    const pType = rows(await run("list_project_types"))[0];
    const project: any = await step("create_project", () => run("create_project", { user_id: userId, name: `${TAG} Projekt`, contact_id: contactId, pr_state_id: pState?.id, pr_project_type_id: pType?.id }));
    const projectId = idOf(project);
    if (projectId) {
      later("delete_project", () => run("delete_project", { project_id: projectId }));
      const ms: any = await step("create_milestone", () => run("create_milestone", { project_id: projectId, name: `${TAG} Meilenstein`, end_date: inDays(14) }));
      if (idOf(ms)) {
        later("delete_milestone", () => run("delete_milestone", { project_id: projectId, milestone_id: idOf(ms) }));
        await step("update_milestone (partial, PR #36)", () => run("update_milestone", { project_id: projectId, milestone_id: idOf(ms), milestone_data: { end_date: inDays(21) } }));
      }
      const wp: any = await step("create_work_package", () => run("create_work_package", { project_id: projectId, name: `${TAG} Paket`, estimated_time: "02:00" }));
      if (idOf(wp)) later("delete_work_package", () => run("delete_work_package", { project_id: projectId, workpackage_id: idOf(wp) }));
      const serviceId = idOf(activity) ?? rows(await run("list_business_activities"))[0]?.id;
      if (serviceId) {
        const ts: any = await step("create_timesheet", () => run("create_timesheet", { user_id: userId, date: today, duration: "01:30", client_service_id: serviceId, pr_project_id: projectId, text: TAG, allowable_bill: true }));
        if (idOf(ts)) {
          later("delete_timesheet", () => run("delete_timesheet", { timesheet_id: idOf(ts) }));
          await step("update_timesheet (partial, PR #36)", () => run("update_timesheet", { timesheet_id: idOf(ts), timesheet_data: { text: `${TAG} geändert` } }));
          await step("get_project_timesheets", () => run("get_project_timesheets", { project_id: projectId }), (r: any) => (!rows(r).some((x) => x.id === idOf(ts)) ? "timesheet not found" : undefined));
        }
      } else skip("create_timesheet", "no business activity");
    }
  }

  // ---------------------------------------------------------------- files
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n").toString("base64");
  const up: any = await step("upload_file (base64)", () => run("upload_file", { content_base64: pdf, name: "zzz-test-beleg.pdf", content_type: "application/pdf" }));
  const file = Array.isArray(up) ? up[0] : up;
  const fileId = file?.id;
  if (fileId) {
    later("delete_file", () => run("delete_file", { file_id: fileId }));
    await step("update_file", () => run("update_file", { file_id: fileId, file_data: { name: "zzz-test-beleg-2.pdf" } }));
    await step("download_file (inline)", () => run("download_file", { file_id: fileId }));
    await step("search_files (PR #34)", () => run("search_files", { search_criteria: [{ field: "name", value: "zzz-test", criteria: "like" }], archived_state: "all" }));
  }

  // ---------------------------------------------------------------- purchase: bills (#30)
  if (supplierId && expenseAcc) {
    const billData = (extra: Record<string, unknown> = {}) => ({
      supplier_id: supplierId, contact_partner_id: supplierId, bill_date: today, due_date: inDays(30), currency_code: "CHF",
      title: `${TAG} Lieferantenrechnung`, item_net: false, manual_amount: false, amount_calc: 107.7, vendor_ref: `ZZZ-${Date.now() % 1e6}`,
      address: { lastname_company: `${TAG} Lieferant GmbH`, type: "COMPANY" },
      line_items: [{ position: 0, title: "Material", amount: 107.7, booking_account_id: expenseAcc.id, tax_id: preTax?.id }],
      ...(file?.uuid ? { attachment_ids: [file.uuid] } : {}),
      ...extra,
    });
    const bill: any = await step("create_bill (vendor_ref, attachment_ids, #30)", () => run("create_bill", { bill_data: billData() }));
    const billId = bill?.id;
    if (billId) {
      later("delete_bill", () => run("delete_bill", { bill_id: billId }));
      later("revert_bill_to_draft (cleanup)", () => run("revert_bill_to_draft", { bill_id: billId }).catch(() => undefined));
      await step("check_bill_document_number (PR #35)", () => run("check_bill_document_number", { document_no: String(bill.document_no ?? "LR-ZZZ") }));
      await step("update_bill on DRAFT", () => run("update_bill", { bill_id: billId, bill_data: { title: `${TAG} LR geändert` } }));
      const booked: any = await step("issue_bill (book)", () => run("issue_bill", { bill_id: billId }));
      if (booked !== undefined) {
        await step("update_bill on BOOKED (#30 revert + re-book)", () => run("update_bill", { bill_id: billId, bill_data: { vendor_ref: "ZZZ-UPDATED" } }),
          (r: any) => (r?.vendor_ref !== "ZZZ-UPDATED" ? `vendor_ref=${r?.vendor_ref}` : r?.status !== "BOOKED" ? `status=${r?.status}` : undefined));
        const bankId = bankAccounts[0]?.id;
        const op: any = await step("create_outgoing_payment (MANUAL)", () =>
          run("create_outgoing_payment", { payment_data: { bill_id: billId, payment_type: "MANUAL", amount: 107.7, currency_code: "CHF", exchange_rate: 1, execution_date: today, is_salary_payment: false, ...(bankId ? { sender_bank_account_id: bankId } : {}) } }));
        if (op?.id) await step("delete_outgoing_payment", () => run("delete_outgoing_payment", { payment_id: op.id }));
        await step("revert_bill_to_draft (PR #31)", () => run("revert_bill_to_draft", { bill_id: billId }));
      }
      const dup: any = await step("duplicate_bill (PR #35)", () => run("duplicate_bill", { bill_id: billId }));
      if (dup?.id) later("delete_bill (duplicate)", () => run("delete_bill", { bill_id: dup.id }));
    }
    // foreign currency bill (#30.1)
    const eur: any = await step("create_bill EUR (exchange_rate + base_currency_amount, #30)", () =>
      run("create_bill", { bill_data: billData({ currency_code: "EUR", exchange_rate: 0.94, base_currency_amount: 101.24, title: `${TAG} LR EUR` }) }));
    if (eur?.id) later("delete_bill (EUR)", () => run("delete_bill", { bill_id: eur.id }));

    // expenses (PR #35)
    const exp: any = await step("create_expense (attachment_ids defaulted)", () =>
      run("create_expense", { expense_data: { supplier_id: supplierId, title: `${TAG} Spesen`, paid_on: today, currency_code: "CHF", amount: 25.5, tax_id: preTax?.id, booking_account_id: expenseAcc.id, bank_account_id: bankAccounts[0]?.id } }));
    if (exp?.id) {
      later("delete_expense", () => run("delete_expense", { expense_id: exp.id }));
      later("revert_expense_to_draft (cleanup)", () => run("revert_expense_to_draft", { expense_id: exp.id }).catch(() => undefined));
      const booked = await step("book_expense (address filled from supplier)", () => run("book_expense", { expense_id: exp.id }));
      if (booked !== undefined) await step("revert_expense_to_draft", () => run("revert_expense_to_draft", { expense_id: exp.id }));
      const d: any = await step("duplicate_expense", () => run("duplicate_expense", { expense_id: exp.id }));
      if (d?.id) later("delete_expense (duplicate)", () => run("delete_expense", { expense_id: d.id }));
    }
  } else skip("bills / expenses", "no supplier or expense account");

  // ---------------------------------------------------------------- accounting
  if (cash && expenseAcc) {
    const me1: any = await step("create_manual_entry", () => run("create_manual_entry", { date: today, debit_account_id: expenseAcc.id, credit_account_id: cash.id, amount: 12.35, description: `${TAG} Buchung` }));
    const entryId = idOf(me1);
    if (entryId) {
      later("delete_manual_entry", () => run("delete_manual_entry", { entry_id: entryId }));
      const lineId = me1?.entries?.[0]?.id;
      const att: any = await step("attach_file_to_manual_entry (PR #34)", () =>
        run("attach_file_to_manual_entry", { manual_entry_id: entryId, line_id: lineId, content_base64: pdf, name: "zzz-buchungsbeleg.pdf", content_type: "application/pdf" }));
      const attId = (Array.isArray(att) ? att[0] : att)?.id;
      if (attId) {
        later("delete_file (entry receipt)", () => run("delete_file", { file_id: attId }));
        await step("list_manual_entry_files", () => run("list_manual_entry_files", { manual_entry_id: entryId, line_id: lineId }), (r: any) => (!rows(r).length ? "no file listed" : undefined));
        await step("get_file_usage", () => run("get_file_usage", { file_id: attId }));
        await step("detach_file_from_manual_entry", () => run("detach_file_from_manual_entry", { manual_entry_id: entryId, line_id: lineId, file_id: attId }));
      }
    }
  } else skip("manual entries", "no cash or expense account");
} finally {
  console.log(`\n--- cleanup (${cleanup.length}) ---`);
  const leftovers: string[] = [];
  for (const c of cleanup.reverse()) {
    try {
      await c.fn();
      console.log(`cleaned ${c.label}`);
    } catch (e: any) {
      if (/revert_.*cleanup/.test(c.label)) continue; // best-effort preparation steps
      leftovers.push(`${c.label}: ${(e?.message ?? e).toString().slice(0, 160)}`);
      console.log(`LEFT  ${c.label}: ${(e?.message ?? e).toString().slice(0, 160)}`);
    }
  }
  const counts = report.reduce<Record<string, number>>((a, s) => ((a[s.outcome] = (a[s.outcome] ?? 0) + 1), a), {});
  writeFileSync(process.env.OUT ?? "live-write-report.json", JSON.stringify({ company: EXPECT, tag: TAG, counts, report, leftovers }, null, 2));
  console.log(`\nresult: ${JSON.stringify(counts)}  leftovers: ${leftovers.length}`);
}
