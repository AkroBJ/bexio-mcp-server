# Live tests against the bexio API

- Date: 2026-12-01, company "Akrodyn GmbH" (production), user with superadmin rights
- Access: OAuth app **"AI MCP APP"** (developer.bexio.com), token from
  `src/scripts/oauth-login.mjs`, **read-only scopes only** (plus `accounting` and `file`,
  which bexio needs to read those areas). No data was created, changed or deleted.
- **A** = upstream v2.6.2, **B** = this fork. For a fair comparison A ran with axios 1.21.1
  (not committed): with its own axios 1.13 every request failed with 405 at the test
  environment's HTTP proxy, which is an environment issue, not a project bug.
- Scripts: `src/scripts/live/live-readonly.mts` (every tool with `readOnlyHint`, real IDs from
  the list results) and `src/scripts/live/live-targeted.mts` (the changed behaviours).

## 1. All read-only tools

| | A | B |
|---|---|---|
| read-only tools run | 169 | 189 |
| ok | 116 | 137 |
| HTTP 404 | 7 | 3 * |
| HTTP 400 / 415 / 422 | 6 / 1 / 0 | 6 / 0 / 2 * |
| HTTP 403 | 11 | 11 ** |
| no test data for a required id | 22 | 25 |

Tools that failed in A and work in B: `list_contact_sectors`, `search_contact_sectors`,
`list_task_priorities`, `list_task_statuses`, `list_document_settings` (always 404 in A),
`search_items` and `get_employee` (always 400 in A and in B before the live test, fixed now),
`get_employee_payslip_pdf` (always 415 in A; B returns the PDF, checked for June, October
and November 2026).

\* Checked one by one: all remaining 404/400/422 in B come from the test generator (an
accounting account id passed as bank account id, a search on the field `id`, December 2026
has no payslip yet). With proper arguments every one of these tools answered correctly:
`get_bank_account`, `get_fictional_user`, `search_accounts`, `search_projects`, `search_tasks`,
`search_calendar_years`, `search_files`, `search_additional_addresses`,
`search_invoice_reminders`, `search_invoices`, `search_orders`, `search_quotes`,
`search_deliveries`, `search_contact_relations`, `list_manual_entry_files`, `get_file_usage`.

\*\* 4 x stock (scope `stock_edit` deliberately not requested) and 7 x `list_*_positions`.
The positions return 403 also on a direct request without project code
(`GET /2.0/kb_invoice/5/kb_position_custom`), although the token holds the three scopes
bexio's reference lists (`kb_offer_show`, `kb_order_show`, `kb_invoice_show`). Open point
on bexio's side; `get_invoice` returns the positions inline.

## 2. Targeted checks

| Check | A | B |
|---|---|---|
| `list_bills` limit 1, offset 0 vs offset 1 | same bill twice | two different bills |
| `list_expenses` limit 1, offset 0 vs offset 1 | same expense twice | two different expenses |
| `search_invoices` contact_id **>** 100 | **0** results | 241, all > 100 |
| `search_invoices` contact_id **!=** 118 | **1** result, contact 118 | 241, none of contact 118 |
| `search_invoices` title **=** "Freischaltung" (exact) | 1 (partial match) | 0 (correct: no exact title) |
| `search_invoices` query "Freischaltung" (partial) | 1 | 1 |
| `search_items` | 400 | 43 rows (name), 23 rows (code) |
| `get_employee` | 400 | ok |

Raw API cross-check (curl, same token): `{"operator":"="}` behaves like `like`,
`{"criteria":"="}` is exact. bexio ignores the `operator` key. On integer fields bexio's
default `like` is an exact match, so the earlier assumption that `contact_id = 5` also
matched 15, 25, ... was wrong; the real damage was in `>`, `<`, `!=`, `in` and exact text
searches.

## 3. Endpoints missing from bexio's reference

bexio answered all of them directly, so the 404/405 fallbacks added in B never triggered
(they stay as a safety net): `GET /language/{id}`, `/payment_type/{id}`,
`/client_service/{id}`, `/communication_kind/{id}`, `/pr_project_type/{id}`,
`/pr_project_state/{id}`, `/accounts/{id}` and `POST /kb_delivery/search`.

## 4. Write test in the test company "TestFirmaMPC"

- Separate OAuth token (`src/.bexio-oauth-test.json`, `oauth-login.mjs --write`), checked by
  reading the company profile **before** the first write: `src/scripts/live/live-write.mts`
  aborts unless the profile name equals `EXPECT_COMPANY`.
- 63 steps through the real tool handlers: contacts (company, person, additional address,
  relation, bulk), groups, units, items, invoice with custom/text/free/credit lines,
  positions (create/edit/list/delete, subtotal, page break), PDF, issue, invoice payment,
  quote, order, note, task, project, milestone, work package, timesheet, file
  upload/update/download/search, bills (create, document number check, update DRAFT, book,
  **update BOOKED (#30)**, outgoing payment, revert, duplicate, EUR bill), expenses (create,
  book, revert, duplicate), manual entry with receipt (attach, list, usage, detach).
  Everything is tagged `ZZZ-TEST` and deleted again (LIFO), also when a step fails.

| | A (upstream) | B (fork, final) |
|---|---|---|
| steps run | 41 (the other 22 use tools A does not have) | 63 |
| ok | 27 | 63 |
| records left behind | 2 (a BOOKED bill A cannot revert, its receipt; removed with B) | 0 |

Bugs found by the write test, fixed in B:

| Tool | Live behaviour | Fix |
|---|---|---|
| `create_timesheet` | always 422 "tracking: date, duration required" | `tracking.type = "duration"`, ISO date (was DD.MM.YYYY without type) |
| `update_milestone` (PR #36) | 404: bexio's reference says POST, the API takes only PATCH/PUT | PATCH |
| `create_expense` | 400 "attachmentIds must not be null" | `attachment_ids` defaults to `[]` |
| `book_expense` | 400 "address cannot be null when supplier_id is not null" | `create_expense` fills the address from the supplier |
| `create_item` / `edit_item` | 422 "Unexpected extra form field tax_id" | `tax_id` mapped to `tax_income_id`; `tax_expense_id`, `expense_account_id` documented |
| `create_account`, `update_company_profile`, `create_payment_type` | 501 "Not implemented yet" | removed (cannot work) |
| `update_bill` on a BOOKED bill (A) | reports success, changes nothing | B: revert, update, re-book (#30), verified |

Left in TestFirmaMPC on purpose: invoice RE-00001 (issued and cancelled in the first run;
bexio cannot delete a cancelled invoice) and the `ZZZ-TEST ... Beratung` business
activities (bexio has no delete endpoint; the script now reuses one).

## 5. Write test part 2: sending, reminders, workflows (TestFirmaMPC)

`src/scripts/live/live-write-2.mts` covers the 90 write tools part 1 does not: reference data
(salutations, titles, countries, currencies), fictional users, contact restore/relations/
addresses, notes, tasks, all six position types (create/edit/delete), comments, issuing and
sending invoices, reminders (create, mark sent/unsent, **send**, delete), invoice copy and
cancel, the full quote workflow (edit, issue, mark sent, **send**, accept, order and invoice
from quote, copy, decline, reissue, revert), orders (edit, repetition, invoice and delivery
from order, issue delivery), projects (update, archive, unarchive, work package), group
entries, expenses, purchase orders, outgoing payments, `mark_bill_as_paid` guidance,
`delete_tax` (only against a non-existent id). Emails went only to the token user's own
address (bexio allows nothing else during a trial).

Result after the fixes (final run): **101 ok**, 0 failed, 6 skipped (5 payroll, 1
`create_calendar_year`, which needs the business year the API cannot create). Bank payments ran
after a bank account with IBAN ("Musterbank", no e-banking connection) was added to
TestFirmaMPC: v4 payments (create, get, partial update, cancel refusal, delete) and an IBAN
outgoing payment on a booked supplier bill (create, update, delete). Payments were never
transmitted: each was deleted right after the test.

Coverage over both write scripts: **151 of 158 write tools called live.** Not called:
`update_iban_payment`, `update_qr_payment` (bexio answers 403 to OAuth apps on the deprecated
v3 payment API) and the 5 payroll write tools (payroll not active in TestFirmaMPC).

Fixed on the way (all verified live):

| Tool | Before | Fix |
|---|---|---|
| `send_invoice`, `send_quote`, `send_reminder` | POST without body: could never succeed | `recipient_email` (required), `subject`, `message` with `[Network Link]` |
| `copy_invoice`, `copy_quote` | 422 "missing data" | body with `contact_id` (default: the original's) |
| `update_manual_entry` | 422 "date / type should not be null" | merge onto the current entry |
| `update_expense` | 400 "paidOn, currencyCode, attachmentIds must not be null" | merge onto the current expense |
| `edit_item_position` | 422 "does not include article_id" | `article_id` dropped on edit |
| `create_calendar_year` | 422 "defaultTaxIncomeId should not be null" | VAT defaults from the latest year |
| `create_banking_payment` | 422 "one and only one schema must pass" | `allowance` defaulted; numeric account id translated to UUID |
| `update_banking_payment` | 422 / 500 for partial bodies | merge onto the current payment |
| `cancel_banking_payment` | 400 "Request body is empty" | empty JSON body |
| `create_outgoing_payment` (IBAN/QR) | 400 "sender_iban / sender_name is mandatory" | sender block from the bank account |
| `update_outgoing_payment` | 400 "fee_type is mandatory" | merge onto the current payment |

Left in TestFirmaMPC by design: one issued delivery and its order per run (bexio cannot delete
deliveries, and an order with a delivery cannot be deleted), one cancelled invoice copy per
run (cancelled invoices cannot be deleted).

bexio inconsistency: after `DELETE /4.0/banking/payments/{id}` (204), `GET` and a second
`DELETE` answer 404 "Payment not found", but `GET /4.0/banking/payments` keeps listing the
payment as "open" (11 test payments, checked several minutes later). Check
Banking > Zahlungen in TestFirmaMPC.

## 6. Stock tools and MCP App panels (TestFirmaMPC)

**Stock** (`list_stock_locations`, `search_stock_locations`, `list_stock_areas`,
`search_stock_areas`): all four answer 200 in A and B, with 0 rows. TestFirmaMPC has no stock
locations or areas, and bexio's API has no endpoint to create them, so only the request shape
(paging, search body) is verified, not the parsing of real rows.

**Interactive panels** (`preview_invoice`, `show_contact_card`, `show_dashboard`): the packed
`.mcpb` bundle (`dist/index.js` + `dist/ui/*.html`) was started over stdio with
`BEXIO_ENABLE_UI=true`, the three tools were called against a `ZZZ-TEST` contact and invoice,
the `ui://bexio/*.html` resources were read and rendered in a host iframe in headless Chrome
with the tool result posted to them, and the screenshots were checked. Test data was deleted
afterwards.

| Panel | Before | Fix |
|---|---|---|
| `preview_invoice` | total CHF 765.50 (`total_gross`, VAT missing) | `total` incl. VAT: CHF 827.50 |
| `preview_invoice` | quantity "4.000000" | "4" (trailing zeros trimmed) |
| `preview_invoice` | position text shown with raw HTML tags | plain text via DOMParser |
| `preview_invoice` | address ", 8001 Zürich" (empty line joined) | empty lines dropped |
| `show_dashboard` | drafts counted as open invoices; sum `total_gross` | open = status 8, 16, 31; sum = remaining amount incl. VAT |
| all three | client bound once at start-up: `select_company` did not switch the panels | client resolved per call |

Verified: draft invoice gives dashboard 0 open; after `issue_invoice` 1 open, CHF 827.50.

**OAuth in the extension:** the packed `.mcpb` was started on the Mac the way Claude Desktop
starts it (stdio, env from `manifest.json`), with only the OAuth settings and a copy of the
TestFirmaMPC token file whose access token was made invalid. The first call got a 401, the
server refreshed (refresh token rotated, file rewritten with mode 600) and replayed it:
`get_company_profile` = TestFirmaMPC, `show_dashboard` and `list_contacts` ok. A missing
client secret and a wrong token file path are reported at startup.

Not testable from here: the installation in Claude Desktop itself (double-click on the
`.mcpb`, entering the token, rendering inside Claude's panel host). That needs the user's Mac.

## 7. Row limits (after 3.0.0, reported from production use)

Report: `update_manual_entry` answered "not found" for all recent manual entries in
Akrodyn GmbH, older ones worked. Measured read-only in Akrodyn GmbH (OAuth token with read
scopes only, `BEXIO_READ_ONLY=true`):

| bexio behaviour | measured |
|---|---|
| v2.0/v3.0 rows per call | max 2000; limit 3000/5000 silently returns 2000; no limit returns 500 |
| v4.0 rows per call | max 500; limit 501 is rejected ("Limit must not be greater than 500!") |
| `order_by=id_desc` | accepted by manual entries, journal, files, accounts, invoices, quotes, orders, deliveries, contacts, articles, timesheets |
| manual entries | 3448 in total (`X-Total-Count`), ids 1-3748; ~15 ms per row: 100 rows 1.6 s, 500 rows 8 s, 2000 rows 31 s |
| journal | 11321 rows; 2000 rows in 0.4 s |
| amounts | `total`, `total_gross` of invoices are strings ("827.50") |

A/B with the same server started like Claude Desktop does (stdio):

| Call | A: 3.0.0 | B: fix |
|---|---|---|
| `get_manual_entry` 3748 (newest) | not found, 20 s | found, 1.1 s |
| `get_manual_entry` 2243 (first after 2000) | not found, 28 s | found, 2.4 s |
| `get_manual_entry` 1 (oldest) | found, 27 s | found, 3.0 s |
| `get_manual_entry` 3747000 (does not exist) | – | not found, 1.8 s |
| `list_manual_entries` limit 3000 | 2000 rows | 3000 rows (43 s, pages of 500) |
| `list_manual_entries` order_by id_desc | parameter ignored: 1, 2, 3 | 3748, 3747, 3746 |
| `get_revenue_report` 2026 | "01972.830000452.94…" (text) | 599283.15 |
| `get_top_customers_by_revenue` | ranked by concatenated text | ranked by amount |
| `search_reminders` | 0 (only the 50 oldest invoices asked) | 1 (182 candidate invoices, 3.6 s) |
| `list_contacts` order_by id_desc | 1, 5, 6 | 269, 268, 267 |
| `search_invoices_by_customer` | – | 3 invoices, newest first (283, 221, 166) |
| `list_bills` limit 600 | validation error (max 500) | 600 rows |

`update_manual_entry` itself was run in TestFirmaMPC (create, update reference_nr, read
back with the booking line intact, delete). Akrodyn GmbH has no write test, by agreement.

## 8. Stock management (2026-12-18)

Question: can stock be corrected through the MCP server, e.g. after a physical count?

bexio's documentation says `stock_nr` "can only be set if no bookings for this product
have been made". Measured in TestFirmaMPC (token with `stock_edit`):

| Step | Result |
|---|---|
| create item `is_stock: true, stock_nr: 10` | 201, stock 10 |
| edit `stock_nr: 15`, no bookings yet | 422 "Widget schema does not include the following field(s): stock_nr" |
| order with 3 pieces | reserved 3 |
| delivery note from the order, issued | stock 10 -> 7 |
| edit `stock_nr: 20` after the booking | 422, same message |
| edit `stock_min_nr: 5` | 200 |
| order with quantity -4 (to raise stock) | 422, minimum 0.0001 |
| credit voucher with the item | 404, not available in the API |
| purchase orders | no goods receipt in the API (documentation) |
| `GET 2.0/stock_booking`, `2.0/article/{id}/stock`, `3.0/stock/bookings`, `3.0/inventory` | 404 |

bug report to bexio. bexio support answered (2026-12-28): `stock_nr` is the
opening stock; on an edit it is accepted only while the item's stock is 0 and it has no
stock movements, so an item created with `stock_nr: 10` refuses it even without a booking.
The documentation does not describe this fully (recorded internally). There is no endpoint
to correct stock or record a stock booking; a feature request exists. Verified again in
TestFirmaMPC on 2026-12-28:

| Step | Result |
|---|---|
| create with `is_stock: true`, no `stock_nr` -> edit `stock_nr: 12` | 201 (stock 0) -> 200, stock 12 |
| second edit `stock_nr: 20` | 422, same message |
| create with `stock_nr: 0` -> edit `stock_nr: 7` | 201 -> 200, stock 7 |
| create without `is_stock` -> edit `is_stock: true, stock_nr: 5` | 201 -> 200, stock 5 |

Result: through the API, stock is set once (at creation, or later while it is 0 without
movements) and afterwards only lowered by an issued delivery note; nothing raises it.
Akrodyn GmbH (read-only): 21 of 71 items are stock-managed.

New tools, live with the packed server: `get_stock_overview` in Akrodyn GmbH (21 items,
value at purchase price) and TestFirmaMPC; `compare_stock_count` in both (ok, decrease,
not found; 23 counted against 25 -> -2, CHF -8.00); `create_item` with opening stock 25;
`edit_item` with `stock_nr` refused with the explanation, `stock_min_nr` 5 -> 8 accepted.
After bexio's answer (2026-12-28), with the packed server: `create_item` with `is_stock`
and no stock, `edit_item` `stock_nr: 12` accepted, `compare_stock_count` 12 -> ok, a second
`edit_item` `stock_nr: 20` refused with the explanation.
The test order 12 and delivery note 4 stay in TestFirmaMPC (bexio refuses to delete a
delivered order); the test items were deleted.

## 9. Not tested live


- Writes in the production company (Akrodyn GmbH): none, by design.
- v3 IBAN/QR payment updates: bexio answers 403 to OAuth apps (a Personal Access Token might
  still reach the deprecated endpoints).
- Payroll writes (employees, absences): bexio payroll is not active in TestFirmaMPC.
- Stock with real data (TestFirmaMPC has none and the API cannot create any).
- MCP App panels inside Claude Desktop (verified with the bundle and headless Chrome, see 6).
- `list_*_positions` answer 403 with the read-only token (production company) but work with
  the write token (test company): bexio apparently requires the `*_edit` scope to list positions.
