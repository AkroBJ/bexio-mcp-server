# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [3.2.0] - 2026-12-28

Stock management: an inventory list and a stock count comparison, and the opening stock
set through `create_item` / `edit_item` as far as bexio's API allows. bexio's API has no
stock correction: once an item has stock or stock movements, differences after a count
are booked in bexio itself (verified live and confirmed by bexio support).

### Added
- `get_stock_overview`: every stock-managed item with stock, reserved, available, ordered
  and minimum quantity, a below-minimum flag and its value at purchase price.
- `compare_stock_count`: compares a physical count (by item id or item number) with
  bexio's stock and returns the differences, their value and what to book. Read only.
- `create_item` documents the stock fields: `is_stock`, `stock_nr` (opening stock),
  `stock_min_nr`, `stock_id`, `stock_place_id`. `compare_stock_count` points out when an
  item at 0 can still get its opening stock with `edit_item`.

### Fixed
- `edit_item` with `stock_nr` passed on bexio's "Widget schema does not include the
  following field(s): stock_nr" (422) without explanation. bexio sets `stock_nr` (the
  opening stock) only once: when the item is created, or with one later edit while the
  item's stock is still 0 and has no stock movements (verified live; confirmed by bexio
  support, whose documentation does not describe the condition fully).
  There is no stock correction endpoint. `edit_item` still passes `stock_nr` on, and turns
  bexio's 422 into that explanation with a pointer to `compare_stock_count`.

## [3.1.0] - 2026-12-03

Fixes a bug reported from production use: manual entries after the first 2000 could not be
read or changed. The analysis found more fixed row limits of the same kind and a
calculation error in the revenue reports; all are fixed and verified against the live
bexio API (`docs/LIVE-TEST-REPORT.md`, section 7).

### Fixed
- **Manual entries after the first 2000 were unreachable.** `get_manual_entry` and
  `update_manual_entry` read one page of 2000 (the oldest) and answered "not found" for
  every newer entry (seen live: 3448 entries, ids 2243-3748 unreachable). The lookup now
  checks the 100 newest entries and otherwise binary-searches the id-sorted list with
  1-row requests: 1-3 s for any entry live (before: 20-28 s, and wrong).
- **No hard row caps any more.** bexio returns at most 2000 rows per v2.0/v3.0 call (500
  without a limit) and 500 per v4.0 call, cutting larger limits silently. Removed or
  replaced every fixed cap:
  - `list_all_invoices` and everything built on it (open/overdue invoices, revenue and
    status reports, top customers, due this week, dashboard) stopped at 10000 invoices
    and needed 100 calls per 10000; now all invoices in pages of 2000.
  - Lookups that fall back to a full list (`get_language`, `get_payment_type`,
    `get_business_activity`, `get_communication_type`, `get_project_type`,
    `get_project_status`, `get_account`, `search_deliveries`) stopped at 20000 rows.
  - The chart of accounts for `get_account_balances` stopped at 20000 accounts; the
    journal scan at 1 million rows.
  - `get_contact_sector` read bexio's default page of 500.
- **A `limit` above bexio's per-call cap is served page by page** (v2.0/v3.0 lists and
  searches, v4.0 bills, expenses and outgoing payments). Before, limit=5000 returned
  2000 rows and a following call with offset=5000 skipped rows 2000-4999 unnoticed.
  v4.0 tools no longer reject limit > 500, and an offset that is not a multiple of the
  limit now returns the right window.
- **Manual entries are read in pages of 500.** bexio needs ~15 ms per manual entry; a
  page of 2000 took 31 s live, past the 30 s request timeout.
- `search_reminders` / `get_reminders_sent_this_week` asked only the 50 oldest invoices,
  so recent reminders were never found. Now every issued invoice whose due date has
  passed, newest first, 5 requests at a time.
- `search_invoices_by_customer`, `search_quotes_by_customer`, `search_orders_by_customer`
  searched only the first 5 matching contacts (and 100 contacts at most), quotes and
  orders only bexio's default 500 per contact. Now one search with criteria `in` over all
  matching contacts, newest first.
- Revenue reports (`get_revenue_report`, `get_monthly_revenue_report`,
  `get_customer_revenue_report`, `get_top_customers_by_revenue`) added bexio's amounts,
  which are strings, as text: total_revenue came out as "01972.830000452.94…" and
  customers were ranked by that text (seen live). Now numbers, rounded to cents.
- The dashboard panel listed the 5 oldest contacts as "recent".

### Added
- `order_by` on `list_manual_entries`, `list_invoices`, `list_quotes`, `list_orders`,
  `list_contacts`, `list_deliveries`, `list_items`, `list_files`, e.g. `id_desc` for
  newest first (bexio's default is oldest first).

## [3.0.0] - 2026-12-01

**Akrodyn edition.** First release maintained by Akrodyn GmbH. It builds on Lukas Hertig's
2.6.2: that base was upgraded to run stable and its functionality extended. Full list of
changes with reasons: `docs/FORK-CHANGES.md`; evidence: `docs/AB-TEST-REPORT.md` (unit and
A/B tests) and `docs/LIVE-TEST-REPORT.md` (live bexio API).

Highlights:
- Tested against the live bexio API: all read tools in a production company (read-only),
  151 of 158 write tools in a dedicated test company. Every failure found there is fixed.
- Searches work as documented again (operators like `>` and `!=` were silently ignored).
- Sending invoices, quotes and reminders, copying documents, v4 bank payments and outgoing
  payments work (several could never succeed before).
- OAuth in the Claude Desktop extension, with automatic token refresh: scopes instead of a
  PAT's full access.
- Security hardening of HTTP mode, temp files and logging; npm audit from 29 findings
  (5 critical) to 1 low dev-only.
- 347 tools (plus `ping` and 3 interactive panels); 607 tests (2.6.2: 132).

### BREAKING
- **Node.js >= 20** (fastify 5; Node 18 is end-of-life). Manifest `compatibility.runtimes` set.
- **HTTP mode binds to `127.0.0.1` by default** (was `0.0.0.0`). On any other interface the
  server refuses to start without `BEXIO_HTTP_TOKEN`, unless
  `BEXIO_HTTP_ALLOW_UNAUTHENTICATED=true`.
- **HTTP mode sends no CORS headers** unless `BEXIO_HTTP_CORS_ORIGINS` lists the origins.
- Removed `create_contact_sector`, `create_language`, `list_payroll_documents`: bexio has no
  such endpoints, so they could only fail. Also removed `create_account`,
  `update_company_profile`, `create_payment_type`: bexio answers 501 "Not implemented yet"
  (verified live).
- Debug logging is off unless `BEXIO_LOG_LEVEL=debug`.

### Security
- HTTP mode ignored `BEXIO_READ_ONLY` / `BEXIO_DENY_TOOLS`: the handler registry served every
  tool. Now filtered like stdio.
- OAuth refresh (#37) could swap the OAuth company's token into another company's client on
  any 401 (multi-company); it is now scoped to the token-file client. It also covers v3/v4,
  upload and download calls, reads its settings after `.env` is loaded, requires an https
  token URL and creates the token file with mode 0600.
- Token-less loopback servers reject foreign `Host` headers (DNS rebinding); JSON-RPC batches
  are limited to 50; request paths built from tool arguments are validated.
- Download/preview temp files go to a private `mkdtemp` directory with mode 0600 (were
  world-readable with a predictable name in the shared temp dir).
- Direct v3/v4/binary requests had no timeout (30 s / 120 s now).
- Dependencies: npm audit 29 findings (5 critical) -> 1 low dev-only (fastify 5, zod 4,
  MCP SDK 1.32, axios 1.21, vitest 5, vite 7).

### Added
- Claude Desktop extension: OAuth as an alternative to the Personal Access Token. New
  settings *OAuth token file*, *OAuth client ID*, *OAuth client secret* (keychain); the PAT
  field is now optional. Startup names a missing token file or missing client credentials
  instead of failing an hour later or reporting "BEXIO_API_TOKEN is required".
- `revert_bill_to_draft` (#31), `get_project_timesheets`, `delete_tax`, `list_taxes` filters,
  `list_timesheets` `order_by`, `list_contact_relations` pagination, `page` on v4 lists.
- `BEXIO_READ_ONLY`, `BEXIO_ALLOW_TOOLS`, `BEXIO_DENY_TOOLS` and OAuth token refresh
  (`BEXIO_OAUTH_*`) from #37.
- `scripts/oauth-login.mjs`: authorization code flow with PKCE that writes the token file
  for `BEXIO_OAUTH_TOKEN_FILE` (Node built-ins only).
- Live test scripts (`src/scripts/live/`): read-only run, targeted checks and two write runs
  that refuse to start unless the token belongs to the named test company.
- `THIRD_PARTY_NOTICES.txt`: licenses of the bundled dependencies, shipped in the `.mcpb`.

### Changed
- Maintained by Akrodyn GmbH; repository, issues and releases at
  `github.com/AkroBJ/bexio-mcp-server`. The original author is credited in README and
  `package.json`.
- **npm package renamed to `@akrodyn/bexio-mcp-server`** (was `@promptpartner/bexio-mcp-server`,
  which keeps the original project's releases). Update `npx` commands and Claude Desktop
  configs; MCP registry name `io.github.AkroBJ/bexio-mcp-server`.
- The `.mcpb` contains only the bundled server, the UI panels, README, LICENSE and the
  third-party notices (stale unbundled files were shipped before).

### Fixed
- MCP App panels (found in a live render test): the invoice preview showed `total_gross`
  (without VAT on net prices), quantities as "4.000000", raw HTML in position texts and a
  leading comma for an empty address line. The dashboard counted drafts as open invoices.
  All panels kept the client of the first company after `select_company`.
- Searches sent `operator` instead of bexio's `criteria`, so bexio ignored every operator
  and applied `like`. Verified live: `contact_id > 100` returned no invoices instead of
  241, `contact_id != 118` returned exactly the excluded contact's invoice, `title = X`
  matched partially.
- `search_items` searched `name_1`, which articles do not have: every call failed with 400.
  Now `intern_name` (default) or `intern_code`. Found in the live test.
- `get_employee` omitted bexio's required `date` parameter: every call failed with 400. Now
  optional `date`, default today. Found in the live test.
- Found in the live write test (test company): `create_timesheet` always failed (422: missing
  `tracking.type`, wrong date format); `update_milestone` used POST (404; bexio takes only
  PATCH/PUT despite its reference); `create_expense` needs `attachment_ids` (now `[]`) and,
  with a supplier, an address for booking (now filled from the supplier); `create_item` /
  `edit_item` sent `tax_id`, which bexio rejects (now `tax_income_id`).
- **`send_invoice`, `send_quote`, `send_reminder` could never work:** they posted without the
  body bexio requires. They now take `recipient_email` (required), `subject`, `message`
  (bexio's `[Network Link]` placeholder is appended when missing), `mark_as_open`,
  `attach_pdf`. Verified live.
- `copy_invoice` / `copy_quote` posted without `contact_id` (422); the original's customer is
  the default, `contact_id`, `contact_sub_id`, `is_valid_from`, `title` can be set.
- `update_manual_entry` and `update_expense` sent partial bodies to bexio's full-replace PUT
  (422/400); both now merge onto the current record.
- `edit_item_position` failed when `article_id` was passed; it is dropped (not changeable).
- `create_calendar_year` takes missing VAT settings from the latest year (bexio requires
  `default_tax_income_id`) and documents that the business year must exist first.
- `update_outgoing_payment` documents that bexio updates only IBAN/QR payments, and now
  starts from the current payment (bexio's PUT replaces it: "fee_type is mandatory").
- `create_outgoing_payment` (IBAN/QR) fills the sender block bexio requires (`sender_iban`,
  `sender_name`, address, bank) from `sender_bank_account_id`.
- v4 bank payments: `create_banking_payment` defaults `allowance` (bexio rejected payments
  without it) and translates a numeric bank account id to the UUID v4 needs;
  `update_banking_payment` merges onto the current payment (partial bodies gave 422/500);
  `cancel_banking_payment` sends the JSON body bexio requires.
- v3 IBAN/QR payment tools are documented as unavailable to OAuth apps (bexio: 403).
- v4.0 bills, expenses and outgoing payments ignored `offset` (bexio pages with `page`):
  only the first page was reachable.
- `update_bill` on a BOOKED bill: reverted to DRAFT, updated and re-booked (#30).
- `create_bill` documents `vendor_ref`, `exchange_rate`, `base_currency_amount`,
  `attachment_ids` (#30).
- HTTP `bodyLimit` 1 MiB rejected uploads over ~768 KB; now 25 MiB, `BEXIO_HTTP_BODY_LIMIT` (#32).
- `create_invoice` / `create_order` advertised an empty object; they now document bexio's
  fields. Inline positions accept text/subtotal/article lines, price 0, negative values and
  decimal strings. `user_id` defaults to the current user (also `create_quote`).
- Overdue invoices / due this week were always empty (`is_valid_until` vs `is_valid_to`);
  `create_invoice` dropped a due date given as `is_valid_until`.
- `create_subtotal_position` / `create_pagebreak_position` required `position_data`.
- `search_bills` advertised untyped criteria.
- `create_note` sent `is_public` (422) (#31).
- Single-record GETs and the delivery search that are missing from bexio's reference fall
  back to the list on 404/405.
- `list_contacts` described contact types the wrong way round.

### From upstream pull requests #31–#37 (merged here, not released upstream)

#### Fixed — four reference tools always returned 404
`list_contact_sectors` and `search_contact_sectors` called `/contact_sector`,
`list_task_priorities` and `list_task_statuses` called `/task_priority` and `/task_status`,
`list_document_settings` called `/document_setting`. bexio names these resources
`contact_branch`, `todo_priority`, `todo_status` and `kb_item_setting`; the tools now use
those names (verified live). bexio has no `GET /contact_branch/{id}`, so
`get_contact_sector` now picks the sector from the list.

#### Fixed — `create_task` dropped priority and status
The tool sent `task_priority_id` / `task_status_id`, which bexio ignores. It now sends
bexio's `todo_priority_id` / `todo_status_id`; the tool parameters keep their names.

#### Added — receipts on manual entries, file search, usage and preview
bexio's v3.0 API attaches receipts to manual entries, but the server had no tools for it.
New tools:
- `attach_file_to_manual_entry`: upload a receipt (from a local `file_path` or base64) and
  attach it to a manual entry
- `list_manual_entry_files`, `get_manual_entry_file`, `detach_file_from_manual_entry`
- `get_next_manual_entry_ref_nr`
- `search_files`, `get_file_usage` (which booking or bill a file is attached to),
  `get_file_preview`

bexio keeps receipts per posting line for single and group entries and on the entry for
compound entries; the tools take the line as `line_id` (from `get_manual_entry`
`entries[].id`) and omit it for compound entries. `get_manual_entry_file` drops the
base64 content bexio includes; `download_file` fetches it. `upload_file` and
`attach_file_to_manual_entry` share the local-file reading (`shared/upload-source.ts`).

#### Added — booking expenses, duplicating, document numbers, v4.0 bank payments
- `book_expense` (DRAFT -> DONE) and `revert_expense_to_draft` (DONE -> DRAFT): expenses
  could be created but not booked.
- `duplicate_expense`, `duplicate_bill` (bexio's DUPLICATE action).
- `check_expense_document_number`, `check_bill_document_number`
  (`{ valid, next_available_no }`).
- `list_banking_payments`, `get_banking_payment`, `create_banking_payment`,
  `update_banking_payment`, `cancel_banking_payment`, `delete_banking_payment`: bexio's
  v4.0 payment API (payment ids are UUIDs). bexio marked the 3.0 IBAN/QR payment
  endpoints deprecated on 2025-09-19; `create_iban_payment` and `create_qr_payment` stay
  and point to the new tool in their descriptions.

#### Fixed — `get_employee_payslip_pdf` always failed with 415
The tool sent `Accept: application/pdf`; bexio requires `Accept: application/json` on the
paystub endpoints, even though the response is a PDF. It now also uses
`paystub-pdf-download`, which returns the PDF itself; `paystub-pdf` was deprecated on
2026-05-26 and returns JSON. The tool's output is unchanged.

#### Added — accounting years, reference data searches, edits of countries, units, timesheets and milestones
- `get_business_year`, `get_vat_period`, `create_calendar_year`, `search_calendar_years`
- `get_company_profile` takes an optional `profile_id` (one profile instead of the list)
- `search_countries`, `search_languages`, `search_units`, `search_payment_types`,
  `search_business_activities`, `search_communication_types`
- `search_invoice_reminders`: bexio's native reminder search on one invoice
- `update_country`, `update_unit`, `update_timesheet`, `update_milestone`

bexio's edit endpoints reject a payload without the resource's required fields, even for
a partial edit. `update_country`, `update_timesheet` and `update_milestone` read the
current record and fill those fields (`shared/merge.ts` `withRequiredFields`), so callers
send only what changes. (`delete_tax` was added later in this release; it is a destructive
tool and can be refused with `BEXIO_DENY_TOOLS`.)

## [2.6.2] - 2026-09-27

### Fixed — Claude Desktop stored the bexio token in plain text
The Desktop extension's token fields are now marked sensitive, so Claude Desktop keeps
them in the operating system's keychain instead of its plain-text config. **Re-enter
your token after updating** if Claude Desktop asks for it. The extension listing also
gains a display name, repository and support link.

(2.6.1 was released on GitHub only; npm goes from 2.6.0 to 2.6.2.)

## [2.6.1] - 2026-09-27

### Fixed — tools advertised no titles or read-only/destructive hints
Every tool definition carried `readOnlyHint` / `destructiveHint`, but the server
registered tools in a way that dropped them, so clients (Claude Desktop included) saw no
annotations and no titles on any tool. All tools now arrive with a title ("Get Invoice
PDF") and their hint, which hosts use to decide what to confirm before running a tool.

### Fixed — Desktop extension could not switch on the Interactive panels
The `.mcpb` settings gain **Interactive panels** (off by default), which enables the
invoice preview, contact card and dashboard. The manifest now also marks its tool list
as a sample (`tools_generated`), since the server provides 315 tools.

## [2.6.0] - 2026-09-25

Fixes the open issues #16–#20, adds follow-ups to the merged contributor PRs #21 and #22,
and hardens HTTP mode. Verified against a live bexio company through the real built
handlers (`src/scripts/verify-v2.6.0.mjs`: 24/24, throwaway records only).

### Fixed — v2.0 edits used PUT; `edit_item` silently wiped records (#19)
bexio's 2.0 API edits with **POST**; its spec documents no PUT on these paths. PUT on
`kb_invoice` failed with an empty 422, so `edit_invoice` never worked. Worse, `/article`
still accepts PUT as an undocumented *overwrite*: `edit_item` returned 200 and cleared
every field not in the payload (prices, codes, taxes). All ten v2.0 edits now POST:
`edit_invoice`, `edit_quote`, `edit_order`, `edit_item`, `update_note`,
`update_additional_address`, `update_contact_group`, `update_salutation`, `update_title`,
`edit_order_repetition`. A guard test fails if a v2.0 PUT comes back. `edit_invoice` no
longer re-sends `esr_id` / `qr_invoice_id`, which the edit form rejects.

### Fixed — `upload_file` always failed with HTTP 415 (#20, #21, thanks @gilles-stack)
bexio's `POST /3.0/files` only accepts the exact header `Accept: application/json`;
axios' default Accept was rejected for every file.

### Fixed — bexio's validation details were swallowed (#19, #17, #20)
Errors now include bexio's `errors[]`: "…following errors: Widget schema does not
include the following field(s): esr_id" instead of "…following errors:.". This covers
every transport path; upload, download and payslip previously surfaced a bare
"Request failed with status code NNN".

### Fixed — orphaned stdio servers spinning at 100% CPU (#18)
When a client died half-way (stdout/stderr gone, stdin open), each failed log write
was logged again, forever. The logger now stops writing once stderr is dead. A dead
stdout in stdio mode exits the server; a dead stderr alone only silences logging.
`src/scripts/verify-shutdown.mjs` reproduces the case (before: 99% CPU; after: exit in
~100 ms).

### Fixed — contact street fields (#17)
Contacts take `street_name`, `house_number` and `address_addition`. `create_contact` and
`bulk_create_contacts` advertised only `address`, which bexio rejects, and their schema
stripped the real fields. `address` still works, deprecated, and is split
("Bahnhofstrasse 12a" → `Bahnhofstrasse` + `12a`), also in `update_contact`. Additional
addresses had the same defect: `create_additional_address` dropped the street entirely.

### Fixed — order repetition edit/delete targeted a route that doesn't exist
bexio addresses an order's single repetition as `/kb_order/{id}/repetition`.
`repetition_id` is now optional and ignored.

### Fixed — MCP App panels never loaded
With `BEXIO_ENABLE_UI=true`, the contact card, invoice preview and dashboard stayed on
"Loading…": the build moved their shared code into a separate file that was never
shipped. Each panel is now built as one self-contained HTML file, and the build fails
if one is not. `src/scripts/verify-ui-render.mjs` renders all three in headless Chrome
through the real MCP Apps handshake.

### Fixed — MCP App panels rendered bexio data unescaped
The contact card, invoice preview and dashboard now escape every value. A contact name
containing HTML could otherwise run script next to the host bridge.

### Fixed — HTTP transport reported version 2.0.0
The version now comes from one `src/version.ts`, with a test that keeps package.json,
package-lock.json, server.json and manifest.json in lockstep.

### Added — `upload_file` from a local `file_path` (#16)
The server reads the file and uploads it, so a PDF never passes through the model as
base64. `name` / `content_type` default from the file.

### Added — HTTP bearer auth (`BEXIO_HTTP_TOKEN`) and local-path confinement (`BEXIO_FILE_DIR`)
HTTP mode had no authentication (default bind `0.0.0.0`, CORS open to any origin).
Setting `BEXIO_HTTP_TOKEN` requires `Authorization: Bearer <token>` on every route except
`GET /`; without it the server warns at startup. **Non-breaking**: existing setups keep
working. Local file paths over HTTP (`upload_file` `file_path`, `download_file`
`output_path`, which previously could write anywhere on the host) are refused unless
`BEXIO_FILE_DIR` confines them, with symlink and `../` escapes blocked.

### Fixed — journal ranges with a single bound
A range with only `start_date` or only `end_date` now sends only that bound, instead
of the placeholder dates `0000-01-01` / `9999-12-31`.


### Fixed — Journal date filter used the wrong parameter names (#22, thanks @jschwertfeger)
`GET /3.0/accounting/journal` filters by **`from`** and **`to`** (YYYY-MM-DD), plus an
optional **`account_uuid`**. The client sent `start_date`/`end_date` instead. Bexio
ignores unknown query parameters silently, so nothing failed — the endpoint simply
returned the journal from its very first entry, every time:
- `get_journal` answered with the oldest entries no matter which period was asked for.
- `get_account_balances` aggregates that journal and paged it with a 25-page × 2000-row
  cap (50 000 rows). On a longer history the scan never reached recent years, so an
  account posted to only recently came back **absent from the result** —
  `account_count: 0`, indistinguishable from "no movement" — while `truncated: true`
  was the only, easily missed, hint that the figures were unusable.

Both now send `from`/`to` and get the period straight from bexio. The returned rows are
re-checked against the range locally and the response reports `server_side_filter`,
`scanned_rows`, `matched_rows` and `truncated`, so if the filter ever stops taking
effect the range still holds and it is visible rather than silent. Aggregation is
streamed per row instead of buffering the journal, the page cap is 500 pages, and
`get_journal`'s `limit`/`offset` now page the **filtered** result. The scan never exits
early on a date, so backdated postings are not lost.

### Added — `account_uuid` filter on `get_journal` (#22)
Restricts the journal to a single account, as the API supports. `get_account_balances`
uses it automatically when called with `account_id`, so a single-account balance no
longer pulls the entire journal.

### Added — `create_manual_group_entry` (Sammelbuchung) (#22)
One voucher holding many postings, e.g. a whole payroll run booked as a single document.
Previously only `create_manual_entry` existed, so a 130-line payroll journal meant 130
API round-trips and 130 separate vouchers to correct or delete one by one. Each line
carries its own debit account, credit account, amount and description; `date`,
`currency_id` and `currency_factor` are inherited from the document unless the line sets
its own.

### Fixed — `create_manual_entry` failed with an undiagnosable 422 (#22)
Bexio rejects a posting line that carries no currency with a bare
`422 validation failed` and no field information, even though the API documents
`currency_id` as optional. `currency_id` now defaults to the company's **base currency**
(looked up once: the company profile's `base_currency_id` if present, else a journal
row's `base_currency_id`, else `1`) and `currency_factor` to `1`. Currency ids are global
(1 = CHF, 2 = EUR, ...), so assuming `1` would silently book an EUR mandate's entries
in CHF. The same default applies to `create_manual_group_entry`.

## [2.5.0] - 2026-07-01

### Added — Multiple Bexio companies (mandates) from one server
Bexio binds each API token to a single company, so multi-company users previously had
to run one server instance per company (≈314 tools each in the system prompt). Now **one
instance can hold several companies' tokens and switch between them**, adding just two
tools.
- **`BEXIO_API_TOKENS`** env var configures multiple companies, as JSON
  (`{"Acme":"<token>","Globex":"<token>"}`) or a delimited list
  (`Acme:<token>,Globex:<token>`). **`BEXIO_DEFAULT_COMPANY`** picks the company active at
  startup. The existing single **`BEXIO_API_TOKEN`** still works unchanged.
- **`list_companies`** — shows each configured company's label, real company name, and
  which is active. **`select_company`** — switches the active company; every other tool
  then operates on it ("in Globex, list open invoices"). These two tools are registered
  only when `BEXIO_API_TOKENS` is set, so single-company setups are byte-for-byte
  unchanged (still 314 tools; 316 in multi-company mode).
- In multi-company mode, successful responses include `active_company` in their `meta`
  block so it's always clear which company a result came from.
- The Claude Desktop extension (`.mcpb`) gained optional **Additional companies** and
  **Default company label** config fields.
- Tokens are never logged or returned; `list_companies` exposes labels + company names
  only.

### Notes
- The active company is **process-global** — ideal for the Claude Desktop (stdio) use
  case. For concurrent multi-tenant HTTP/n8n deployments, continue running one instance
  per company.

## [2.4.1] - 2026-06-30

### Fixed (7 issues reported against the bill/payment lifecycle — #6–#12, all live-verified)
- **`update_bill` no longer silently destroys data (#7).** Bexio's v4 `PUT /purchase/bills/{id}` replaces the whole bill and drops every field you don't resend — most damagingly `document_no`, whose loss then blocks booking. `update_bill` is now a safe partial update: it fetches the current bill, deep-merges your changes, and writes back only the writable fields (preserving `document_no`). Send the full `line_items` array to change a line; omit it to leave lines untouched.
- **`issue_bill` works (#6).** The old `POST /purchase/bills/{id}/issue` returned 404 (no such sub-path). Booking a DRAFT bill now uses `PUT /purchase/bills/{id}/bookings/BOOKED`.
- **`mark_bill_as_paid` returns actionable guidance instead of a 404 (#6).** Bexio has no mark-as-paid endpoint; a bill is marked paid by recording a payment. The tool now points you to `create_outgoing_payment` with the bill's `bill_id` (which flips the bill to PAID) rather than firing a request that always fails.
- **`update_outgoing_payment` works (#8).** The old `PUT /purchase/outgoing-payments/{id}` returned 405. The update now uses the collection path with `payment_id` in the body and is reduced to the fields Bexio actually accepts (so passing back a full payment object no longer fails). Note: Bexio only allows updating IBAN/QR payments, not MANUAL ones.
- **`create_bill` / `create_outgoing_payment` now document the real fields (#9).** Schemas were corrected from the wrong `contact_id`/`positions` to the actual `supplier_id`, `line_items` (with `booking_account_id`, not `account_id`), structured `address`, `contact_partner_id`, `manual_amount`/`amount_calc`; and for payments `payment_type` (IBAN/QR/MANUAL), `sender_bank_account_id`, `reference_no` (QR) vs `message` (IBAN), `fee_type`.
- **`download_file` no longer overflows context on large files (#10).** Files above a threshold (default 64 KB decoded, override via `BEXIO_DOWNLOAD_INLINE_MAX_BYTES`) are written to disk and the tool returns `file_path` instead of inline base64. Small files still inline (backward-compatible). New optional `output_path` chooses the destination. In HTTP/n8n mode the path is on the server host.
- **stdio server no longer orphans (#11).** When the MCP client disconnects (stdin closes) or sends SIGINT/SIGTERM, the process now shuts down and exits instead of lingering with the API token. HTTP mode is unaffected.
- **`create_iban_payment` / `create_qr_payment` warn that they are NOT bill-linked (#12).** Their descriptions now steer you to `create_outgoing_payment` (with `bill_id`) when you actually mean to pay a supplier bill, and a `_hint` is attached to the response. `update_iban_payment` notes a bill cannot be attached afterward.

### Added
- Unit tests (vitest) for the new `mergeBillData` (#7) and `shouldInline`/`writeDownloadToTemp` (#10) logic, plus test infra (`vitest.config.ts`).

## [2.4.0] - 2026-06-16

### Added (314 tools, +4)
- **`get_account_balances` (Saldenliste)** — account balances computed from the accounting journal, since Bexio's API has no native balance endpoint. `balance = sum(debits) − sum(credits)` per account over a date range, enriched with `account_no`/`name`. Defaults to the current business year (includes opening/carry-forward entries, so it reflects the current balance). Optional `account_id` filter and `start_date`/`end_date` override. Paginates the journal with a logged safety cap.
- **`get_currency_exchange_rates`** and **`list_currency_codes`** — wrap the Bexio v3.0 currency exchange-rate and ISO-code endpoints (added by Bexio in 2024) for multi-currency reporting.
- **`get_employee_payslip_pdf`** — fetch one employee's payslip (Lohnabrechnung) as a base64 PDF for a given year/month (`/4.0/payroll/employees/{id}/paystub-pdf/{year}/{month}`), replacing the non-functional `list_payroll_documents` stub (which Bexio's API never supported). Requires the Payroll module.

### Notes
- Account balances are **computed, not authoritative**: the figure equals the live balance when the date range covers the full business year (the default); for partial ranges it is the period movement. Validate against Bexio's own Saldenliste/Kontenblatt.

## [2.3.1] - 2026-06-16

### Fixed (critical — server crashed on startup for everyone)
- **Server no longer crashes during the `initialize` handshake.** v2.3.0 registered the MCP Apps UI panels using `path.join(import.meta.dirname, "ui/ui")`. `import.meta.dirname` only exists on Node ≥ 20.11; on the older Node bundled by some Claude Desktop / claude.ai runtimes it is `undefined`, so `path.join(undefined, …)` threw synchronously inside `initialize()` (before the transport connected), which propagated to the top-level handler and called `process.exit(1)` — killing the process ~50 ms after receiving `initialize`, so **no tools ever appeared**. The UI base path is now resolved via a Node-version-safe helper (`import.meta.url` → `cwd` fallback) that can never throw at registration time.
- Global `uncaughtException` / `unhandledRejection` handlers now log the full stack to stderr (and keep the server alive), so a future peripheral failure is diagnosable instead of a silent exit.

### Changed
- **Interactive UI panels (MCP Apps: `preview_invoice`, `show_contact_card`, `show_dashboard`) are now opt-in.** They register only when `BEXIO_ENABLE_UI=true`, and registration is wrapped in try/catch so a UI failure can never take down the 310 core data tools. Default behaviour: all data tools, no UI.
- `.env` loading is now awaited before environment variables are read (the previous fire-and-forget `import("dotenv")` raced the reads, leaving npm/.env users with an undefined token). MCPB / claude.ai users — whose env is injected by the host — are unaffected. The tool registry is imported after env load so `BEXIO_ENABLED_CATEGORIES` is honoured from `.env` too.
- `serverInfo.version` reported over MCP now matches the package version (was hardcoded `2.0.0`).

## [2.3.0] - 2026-05-28

### Added
- `BEXIO_ENABLED_CATEGORIES` env var: comma-separated whitelist of tool categories to register, to reduce system-prompt token usage for focused workflows or smaller models. Empty/unset registers all tools (backward compatible). Thanks to @Fabrik4 (#5).

### Fixed (write operations & schemas, from live API testing)
Incorporated fixes from @ueliwyss (#4), verified against the live Bexio API:
- Edit operations (quote/order/invoice) use a writable-field whitelist and supply Bexio-required defaults (`nb_decimals_amount`, `nb_decimals_price`, `is_compact_view`) that GET doesn't return, fixing PUT rejections.
- Copy (quote/invoice) sends the required `contact_id` (fetched from the source document).
- Subtotal/pagebreak position creation sends the non-empty body Bexio requires.
- `search_bills` uses GET (Bexio v4.0 rejects POST /search for bills); `search_*` tools accept a `query`/`field`/`operator`/`filters` shape.
- Schema corrections: `create_project` required fields; `create_fictional_user` (`email` required, `salutation_type` male/female); `create_additional_address` uses `street_name`/`house_number`; `create_note` only sends `is_public` when provided; `update_contact_relation` fetch-then-merge for partial updates; `create_timesheet` uses the nested `tracking` object; comments are nested under their document.

### Fixed (Bexio API v3.0/v4.0 endpoint migration)
Bexio retired a large set of v2.0 endpoints; the tools below were calling dead paths (404/400) and now target the current API. Verified live against a real Bexio account except where noted.

- Currencies → `/3.0/currencies`; bank accounts → `/3.0/banking/accounts`
- Calendar years, business years, VAT periods → `/3.0/accounting/{calendar_years,business_years,vat_periods}`
- Permissions → `/3.0/permissions`; current user → `/3.0/users/me`; fictional users → `/3.0/fictional_users` (update is PATCH)
- Document templates → `/3.0/document_templates`; files → `/3.0/files` (update is PATCH; upload/download hit v3.0 directly)
- Invoice reminders → `/2.0/kb_invoice/{id}/kb_reminder` (was `/reminder`, 404)
- Expenses → `/4.0/expenses` (moved out of `/4.0/purchase/expenses`)
- Employees → `/4.0/payroll/employees`; **employee IDs are now UUID strings** (were integers)
- Absences → nested `/4.0/payroll/employees/{employee_id}/absences`; `list_absences` now requires `employee_id` and `business_year`; absence IDs are strings
- `list_outgoing_payments` now requires `bill_id` (Bexio lists outgoing payments per bill; previously returned HTTP 400)
- IBAN/QR payments → nested `/3.0/banking/bank_accounts/{bank_account_id}/...`; `get_*`/`update_*` now require `bank_account_id`
- Project milestones → `/3.0/projects/{id}/milestones`; work packages → `/3.0/projects/{id}/packages`; project unarchive action renamed to `reactivate`
- Quote actions corrected to Bexio's names: decline→`reject`, revert→`revertIssue`, create-order→`order`, create-invoice→`invoice`; order create-delivery→`delivery`, create-invoice→`invoice`
- Contact restore now uses PATCH
- `list_payroll_documents` returns a clear error (Bexio v4.0 has no payroll-documents list endpoint)
- `makeVersionedRequest` now normalizes errors to `McpError` (status-based recovery hints; fixes payroll module availability detection)

### Notes
- **Not live-verified on the test account (HTTP 403 — module/scope restricted):** purchase orders (`/3.0/purchase_orders`), stock locations/areas (`/2.0/stock_place`, `/2.0/stock`). Paths follow the current Bexio API; confirm with an account that has these modules enabled.
- Endpoints still served on v2.0 (contacts, invoices, orders, quotes, accounts, items, notes, tasks, reference data) are unchanged.

## [2.2.1] - 2026-05-27

### Fixed
- **Tool parameters were silently dropped for all parametrized tools.** Tools were registered with an empty input schema, so `tools/list` advertised `properties: {}` to MCP clients (e.g. Claude Desktop). Clients stripped every argument before sending, and handlers then reported each required field as `undefined`. Only parameterless tools worked. Tool definitions' JSON-Schema `inputSchema` is now converted to a Zod shape and passed to the SDK, so the full parameter schema is exposed to clients and arguments reach the handlers (new `src/schema-converter.ts`).
- Stringified numbers sent by clients (e.g. `"170"`, `"100.00"`) are now coerced to numbers at the schema boundary, so write tools like `create_manual_entry` accept them.
- `get_journal` now uses `GET /3.0/accounting/journal` (was the non-existent v2.0 `/journal`, which returned 404).
- Manual entries (`list/create/update/delete_manual_entry`) now use `/3.0/accounting/manual_entries` (was the non-existent v2.0 `/manual_entry`, which returned 404). `get_manual_entry` resolves an entry from the list, since Bexio has no single-entry show endpoint.

## [2.2.0] - 2026-03-03

### Added
- Contact CRUD operations: create, edit, delete, and bulk-delete for contacts and companies
- Tasks domain with 8 tools for task management
- Notes domain with 6 tools for contact and company notes
- Sales document completion: quote, order, invoice, and reminder gap tools for full lifecycle coverage
- Position management for all 7 document types (quotes, orders, invoices): default, item, text, subtotal, discount, pagebreak, and sub-position CRUD
- Stock locations and stock areas management
- Real users listing and document settings tools
- Additional reference data tools: edit/search for countries, languages, currencies, titles, salutations

### Fixed
- editOrder, editOrderRepetition, and editInvoice now correctly use PUT instead of POST

### Changed
- Tool count expanded from 221 to 310 tools across 25 domain modules

## [2.1.0] - 2026-02-23

### Fixed
- Bills, expenses, and outgoing payments now use Bexio v4.0 API (`/4.0/purchase/bills`, `/4.0/purchase/expenses`, `/4.0/purchase/payments`) — fixes 404 errors from deprecated v2.0 endpoints
- Purchase orders now use Bexio v3.0 API (`/3.0/purchase_order`)

### Changed
- Bill, expense, and outgoing payment IDs are now UUID strings (previously integers) to match v4.0 API
- Outgoing payments use a flat endpoint (no longer nested under bills)
- All v3.0/v4.0 purchase endpoints use PUT for updates (previously POST)
- Added reusable `makeVersionedRequest` helper for non-v2.0 API calls; refactored tax endpoints to use it

## [2.0.11] - 2026-02-06

### Changed
- Restructured README with clearer install instructions
- MCPB extension download from Releases is now the primary install option
- Added Claude Desktop install path (Extensions > Advanced Settings > Install Extension)

## [2.0.9] - 2026-02-02

### Fixed
- Corrected `mcpName` case to match GitHub organization (`PromptPartner`)
- Shortened server.json description to meet registry 100-char limit

## [2.0.8] - 2026-02-02

### Added
- MCP Registry support with `mcpName` identifier
- `server.json` manifest for registry submission
- `PUBLISHING.md` guide for release workflow

## [2.0.0] - 2026-02-02

### Added
- Complete Bexio API coverage with 221 tools across all domains
- Interactive UI previews for invoices, contacts, and dashboard
- Swiss QR-bill and IBAN payment support (ISO 20022 compliant)
- Project management with milestones, work packages, and time tracking
- Accounting tools: chart of accounts, manual entries, VAT periods
- Purchase cycle: bills, expenses, purchase orders, outgoing payments
- File management with upload/download capabilities
- Payroll tools with automatic module detection
- MCPB bundle for one-click Claude Desktop installation
- Dual transport: stdio (Claude Desktop) and HTTP (n8n/automation)

### Changed
- Complete rewrite with MCP SDK 1.25.2
- Modular architecture with domain-organized code
- Zod 3.25.76 for improved validation

### Technical
- 221 tools organized into 10 domain modules
- TypeScript with strict mode
- Vitest for testing
- Vite for UI bundling

## [1.0.0] - 2025

Initial implementation by [Sebastian Bryner](https://www.linkedin.com/in/sebastian-bryner/) of [bryner.tech](https://bryner.tech/).

### Added
- Initial Bexio MCP server with 83 tools
- Core domains: contacts, invoices, quotes, orders, payments
- MCP SDK 0.5.0 integration
- Basic Bexio API client

[3.2.0]: https://github.com/AkroBJ/bexio-mcp-server/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/AkroBJ/bexio-mcp-server/compare/v3.0.0...v3.1.0
[3.0.0]: https://github.com/AkroBJ/bexio-mcp-server/releases/tag/v3.0.0
[2.2.0]: https://github.com/promptpartner/bexio-mcp-server/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/promptpartner/bexio-mcp-server/compare/v2.0.11...v2.1.0
[2.0.11]: https://github.com/promptpartner/bexio-mcp-server/compare/v2.0.10...v2.0.11
[2.0.9]: https://github.com/promptpartner/bexio-mcp-server/compare/v2.0.8...v2.0.9
[2.0.8]: https://github.com/promptpartner/bexio-mcp-server/compare/v2.0.0...v2.0.8
[2.0.0]: https://github.com/promptpartner/bexio-mcp-server/releases/tag/v2.0.0
[1.0.0]: https://bryner.tech/
