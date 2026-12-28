# Fork changes (AkroBJ/bexio-mcp-server)

Base: upstream `PromptPartner/bexio-mcp-server` `master` @ `0d67ebd` (v2.6.2).
Every step below is its own commit. Test evidence: `docs/AB-TEST-REPORT.md`.

**Tools:** 315 -> 347 (38 added, 6 removed). **Tests:** 132 -> 598.
**npm audit:** 29 findings (5 critical, 18 high) -> 1 low (dev-only).

---

## Step 1: Upstream pull requests (merge commits, original authors kept)

Every open PR was read in full before merging (they come from third parties). None
contained anything suspicious; the only network target they add is bexio's official
OAuth token endpoint (`auth.bexio.com`).

| PR | Commit | Content | Decision |
|---|---|---|---|
| #31 | `0d7f15a` | `create_note` no longer sends `is_public` (bexio 422); new `revert_bill_to_draft` | merged |
| #33 | `239caf1` | Contact sectors (`/contact_branch`), task priorities/statuses (`/todo_priority`, `/todo_status`), document settings (`/kb_item_setting`) always returned 404; `create_task` priority/status ignored | merged |
| #34 | `53ac2ff` | Receipts on manual entries (attach/list/get/detach), next ref number, `search_files`, `get_file_usage`, `get_file_preview` | merged (CHANGELOG conflict resolved) |
| #35 | `464dc7a` | `book_expense`, `revert_expense_to_draft`, `duplicate_expense`, `duplicate_bill`, document-number checks, v4.0 bank payments (6 tools), payslip PDF 415 fix | merged (conflicts with #31 resolved by keeping both) |
| #36 | `7d8d82f` | Business year/VAT period by id, calendar years (create/search), searches for countries/languages/units/payment types/business activities/communication types/invoice reminders, edit country/unit/timesheet/milestone, company profile by id | merged |
| #37 | `2882c13` | `BEXIO_READ_ONLY`, `BEXIO_ALLOW_TOOLS`, `BEXIO_DENY_TOOLS`, OAuth refresh on 401 | merged, then fixed (step 2) |
| #24 (closed, unmerged) | `c48a6af` | see step 4 | small fixes ported; the gateway/Docker rewrite was **not** taken (separate architecture, 2,000+ lines, closed upstream) |
| #23 (closed) | | older copy of #24 | not taken |
| #3, #4, #5 (closed) | | already shipped upstream in v2.3.0 | nothing to do |

Issues: #30 and #32 fixed (step 3). #15 (cryptographic receipt gating) was declined
upstream; #37's allow/deny lists cover the same need, so it was not taken. All other
issues (#1-#20) were already closed and fixed upstream.

## Step 2: Follow-ups to PR #37 (`7f3ee91`)

- **Wrong company after a 401:** any client hitting a 401 took the OAuth token. With
  `BEXIO_API_TOKENS` plus a token file, a second company's expired PAT was silently
  replaced by the OAuth company's token, so later calls went to the wrong company.
  Refresh now only applies to the client whose token came from the token file.
- Refresh covered only v2.0 calls. v3/v4 (accounting, bills, expenses, files, payroll),
  uploads and downloads failed with 401 after one hour. Now shared `withAuthRetry()`.
- OAuth settings were read at import, before `.env` was loaded, so a `.env`-only setup
  never refreshed. Read lazily now.
- Token file created with mode 0600; token URL must be https.
- Direct v3/v4/binary requests had no timeout (could hang forever): 30 s / 120 s.
- Resource paths built from tool arguments are validated (no `..`, `?`, `#`, encoded
  separators, control characters). Bill/expense UUIDs are free strings.

## Step 3: Upstream issues #30, #32 (`7e6b67f`)

- #30.1 `create_bill` advertises `vendor_ref`, `exchange_rate`, `base_currency_amount`,
  `attachment_ids` (foreign-currency bills failed with 500, receipts were never attached).
- #30.2 `update_bill` on a BOOKED bill: revert to DRAFT, update, always re-book; a failed
  re-book is reported as "left in DRAFT". Response carries `rebooked: true`.
- #32 HTTP body limit 1 MiB -> 25 MiB (`BEXIO_HTTP_BODY_LIMIT`); uploads over ~768 KB
  were rejected with 413.

## Step 4: Fixes ported from closed PR #24 (`c48a6af`)

- Overdue invoices / invoices due this week: always empty (`is_valid_until` instead of
  bexio's `is_valid_to`).
- `create_invoice`: a due date given as `is_valid_until` was dropped; mapped to `is_valid_to`.
- Position amounts/prices sent as bexio's 6-decimal strings.
- `create_quote`: `user_id` (required by bexio) defaults to the current user.
- New `get_project_timesheets`; `list_timesheets` `order_by`; `search_timesheets` sends
  string values with `=` as default.
- `list_contact_relations` pagination.
- `list_contacts`: company/person description was swapped.
- Position tool hints (account_id, parent_id, sub positions as group headers).

## Step 5: Security review (`2f4006f`)

Backdoor check: no backdoor found. Runtime code contacts only `api.bexio.com` and
`auth.bexio.com`; no `eval`/`child_process` outside dev scripts; every lockfile package
resolves to registry.npmjs.org; the dev scripts that touch a live account read the local
`.env` and never print the token. The only install script in production dependencies
(`@modelcontextprotocol/ext-apps`) references a file it does not ship and falls back to an
`echo`.

Findings fixed:

| Severity | Finding | Fix |
|---|---|---|
| High | HTTP mode ignored `BEXIO_READ_ONLY` / `BEXIO_DENY_TOOLS` (registry served every handler) | registry resolves through `getHandler()` |
| High | HTTP default bind `0.0.0.0` without authentication | default `127.0.0.1`; non-loopback without token refuses to start (opt-out env) |
| Medium | CORS reflected every origin: any website in the user's browser could call a token-less server | CORS off unless `BEXIO_HTTP_CORS_ORIGINS` |
| Medium | DNS rebinding against token-less loopback servers | `Host` header check |
| Medium | Unlimited JSON-RPC batches | max 50 |
| Medium | Temp files: predictable name in shared temp dir, world-readable | private `mkdtemp` dir, 0600, exclusive create |
| Low | Debug logs always on, containing request parameters (customer names) | `BEXIO_LOG_LEVEL=debug` |

Residual by design: in stdio mode `download_file` / `get_file_preview` may write to any
path the local client names (set `BEXIO_FILE_DIR` to confine it).

## Step 6: Dependencies (`87232be`)

fastify 4 -> 5.12.8, @fastify/cors 9 -> 11, zod 3.25 -> 4.6.7 (43 `z.record` call sites
adapted), @modelcontextprotocol/sdk -> 1.32.2, axios -> 1.21, vitest 2 -> 5, vite 6 -> 7,
esbuild 0.28. Node >= 20 (engines, MCPB target, manifest). A new SDK end-to-end test
proves arguments still reach the handlers after the zod upgrade.

## Step 7: Contract bugs from the all-tools harness (`90fe433`)

New `tool-contract.test.ts` calls every tool with arguments built from its advertised
schema. Fixed:

- `create_invoice` / `create_order` advertised an empty object: they now document
  bexio's fields (title, contact, VAT mode, dates, positions ...).
- Inline positions required text + amount + unit_price > 0 on every line: text,
  subtotal and article lines, free items, credit lines and decimal strings were
  rejected. One lenient `DocumentPositionSchema` for invoices and orders.
- `user_id` defaults to the current user for invoices and orders too.
- `create_subtotal_position` / `create_pagebreak_position` required `position_data`.
- `search_bills` criteria were untyped.
- Removed 3 tools that could only fail: `create_contact_sector`, `create_language`,
  `list_payroll_documents`.

## Step 8: Alignment with docs.bexio.com (`6a37e5a`)

Compared every request with bexio's OpenAPI spec (310 public operations). All
documented operations are reachable except the deprecated `paystub-pdf` (replaced by
`paystub-pdf-download`) and `POST /contact/_bulk_create` (the per-contact loop is kept
deliberately, for per-contact results).

- **Searches used `operator` instead of `criteria`.** bexio ignored the key and used
  `like`. Verified live: `>` returned nothing, `!=` returned exactly the excluded records,
  `=` on text matched partially. (The earlier note that `contact_id = 5` would also match
  15, 25, ... was wrong: on integer fields bexio's `like` is exact.) All POST `/search`
  bodies are normalised centrally.
- **v4.0 bills/expenses/outgoing payments page by `page`;** the sent `offset` was ignored,
  so only page 1 was reachable.
- `search_bills` documents bexio's real filter parameters.
- GET-by-id for language, payment type, business activity, communication type, project
  type/status and account, and the delivery search, are not in bexio's reference: on
  404/405 the list is used instead.
- Added `delete_tax`, `list_taxes` filters (`scope`, `date`, `types`).
- Marked `update_company_profile`, `create_payment_type`, `create_account` (not in the
  reference) and the v3.0 IBAN/QR payment tools (removed from the reference).

## Step 9: A/B test (`080a24c`)

`docs/AB-TEST-REPORT.md`. Also: `page: 0` on v4 lists is read as page 1.

## Step 10: Documentation (`210febf`)

CHANGELOG `[Unreleased]`, tool counts, this file.

## Step 11: OAuth login script (`cff84f5`)

`src/scripts/oauth-login.mjs` creates the token file for `BEXIO_OAUTH_TOKEN_FILE`
(authorization code + PKCE on `http://localhost:8765/callback`, read-only scopes by
default, `--write` for edit scopes). App "AI MCP APP" created on developer.bexio.com for it.

## Step 12: Live read-only test against bexio (this commit)

`docs/LIVE-TEST-REPORT.md`. Two more bugs found and fixed: `search_items` (field `name_1`
does not exist on articles) and `get_employee` (required `date` missing). Live scripts in
`src/scripts/live/`.

## Step 13: Live write test in TestFirmaMPC

Separate token for the test company; `live-write.mts` refuses to write unless the company
profile name matches. 63/63 steps pass, nothing left behind. Fixed on the way:
`create_timesheet`, `update_milestone` (PATCH), `create_expense` (attachment_ids, supplier
address), `create_item`/`edit_item` (`tax_id`); removed `create_account`,
`update_company_profile`, `create_payment_type` (bexio: 501). Tools: 350 -> 347.

---

## Step 14: Live write test part 2 (sending, reminders, workflows)

`live-write-2.mts`, 92/92 executed steps ok in TestFirmaMPC. Fixed: `send_invoice`,
`send_quote`, `send_reminder` (never worked: no body), `copy_invoice`, `copy_quote`
(`contact_id`), `update_manual_entry`, `update_expense` (merge for full-replace PUT),
`edit_item_position` (`article_id`), `create_calendar_year` (VAT defaults).
After a bank account was added to TestFirmaMPC: `create_banking_payment` (allowance, UUID),
`update_banking_payment` (merge), `cancel_banking_payment` (body), `create_outgoing_payment`
(sender block), `update_outgoing_payment` (merge). Coverage: 151 of 158 write tools called live.

## Step 15: Stock tools and MCP App panels

Stock: 4 tools ok, 0 rows (no stock data in TestFirmaMPC, no API to create any).
Panels rendered from the packed `.mcpb` in headless Chrome against TestFirmaMPC. Fixed in
`ui/invoice-preview/mcp-app.ts`: total incl. VAT (`total` instead of `total_gross`), quantity
formatting, HTML stripped from position text, empty address lines. `bexio-client.ts`:
`OPEN_INVOICE_STATUSES` = 8, 16, 31 (drafts are no longer "open"; used by dashboard, overdue,
due this week). `ui-resources.ts`/`server.ts`: panels resolve the active company's client per
call. `scripts/bundle-mcpb.js`: the bundle keeps only `index.js`, `index.mjs`, `package.json`
and `ui/`. Tests: `ui-panels.test.ts` (4).

## Step 16: OAuth in the Claude Desktop extension

The server already refreshed OAuth tokens (`BEXIO_OAUTH_*`), but `manifest.json` only offered
a PAT, so the extension could not use OAuth. Added `oauth_token_file` (file picker),
`oauth_client_id`, `oauth_client_secret` (sensitive) and made `api_token` optional.
`oauth-refresh.ts`: `oauthSetupProblem()` checked at startup in `index.ts`. Verified on the
Mac with the packed `.mcpb` and the TestFirmaMPC token file: started like Claude Desktop does
(stdio, env from the manifest), access token deliberately invalid, first call refreshed,
refresh token rotated and written back (mode 600), `get_company_profile`, `show_dashboard`,
`list_contacts` ok. Tests: 5 in `oauth-refresh.test.ts`.

## Step 17: Row limits (bug from production use)

`update_manual_entry` said "not found" for all manual entries after the first 2000. Root
cause: `getManualEntry` read one page of 2000 rows; bexio caps v2.0/v3.0 pages at 2000
(silently) and v4.0 at 500. Full analysis of every place that reads "all" rows or relies
on one page:

| Place | Problem | Fix |
|---|---|---|
| `getManualEntry` | one page of 2000 oldest | 100 newest, else binary search with 1-row requests |
| `listAllInvoices` (reports, open/overdue, dashboard, reminders) | stop at offset 10000, pages of 100 | all rows, pages of 2000 |
| `listAllV2` (list fallbacks, `searchDeliveries`) | stop at 20000 rows | all rows |
| `fetchAllAccounts` | stop at 20000 accounts | all rows |
| `scanJournalRange` | stop at 1 million rows | no cap (repeated-page guard) |
| `getContactSector` | bexio default page 500 | all rows |
| `searchReminders` | 50 oldest invoices only | all issued, past-due invoices, 5 in parallel |
| `search_*_by_customer` | first 5 contacts; quotes/orders 500 per contact | one `in` search, all rows, newest first |
| any `limit` > 2000 (v2/v3) or > 500 (v4) | silently cut; offset paging then skipped rows | served page by page (`fetchLimit`, `v4List`) |
| manual entry pages | 2000 rows take 31 s (> 30 s timeout) | pages of 500 (`SLOW_PAGE`) |
| revenue reports | string amounts concatenated | `BexioClient.amount()`, rounded |
| dashboard contacts | 5 oldest shown as recent | `order_by=id_desc` |

Not changed, by design: default `limit` of list tools (50/100, paging and now `order_by`
available), `MAX_BATCH_SIZE` 50 and `BEXIO_HTTP_BODY_LIMIT` (HTTP security limits),
request timeouts (30 s, transfers 120 s). Revenue reports count fully paid invoices
(status 9) only, partially paid ones (16) are not revenue there.

Every full scan goes through `pages()`, which has no row cap and stops if bexio repeats a
page. Tests: `paging-limits.test.ts` (23) with a fake bexio that applies bexio's caps.
Live: `docs/LIVE-TEST-REPORT.md` section 7.

## Step 18: Stock management

Question from production use: stock corrections after a physical count. bexio's API
cannot do that (see `docs/LIVE-TEST-REPORT.md`, section 8; confirmed by bexio support,
2026-12-28): `stock_nr` is the opening stock, set at creation or by one edit while the
stock is 0 without movements; only an issued delivery note lowers stock afterwards; nothing
raises it. Added what the API allows: `get_stock_overview`, `compare_stock_count` (read
only), the stock fields on `create_item`, and an explanation instead of bexio's 422 when
`edit_item` sets `stock_nr` too late (the edit itself still goes to bexio).
Tests: `stock-tools.test.ts` (10). Tools: 347 -> 349.

## New environment variables

| Variable | Default | Purpose |
|---|---|---|
| `BEXIO_READ_ONLY` / `BEXIO_ALLOW_TOOLS` / `BEXIO_DENY_TOOLS` | off | tool filters (#37) |
| `BEXIO_OAUTH_TOKEN_FILE` / `_CLIENT_ID` / `_CLIENT_SECRET` / `_TOKEN_URL` | - | OAuth refresh (#37) |
| `BEXIO_HTTP_ALLOW_UNAUTHENTICATED` | off | allow HTTP on non-loopback without token |
| `BEXIO_HTTP_CORS_ORIGINS` | none | browser origins allowed |
| `BEXIO_HTTP_BODY_LIMIT` | 26214400 | HTTP request body limit (bytes) |
| `BEXIO_LOG_LEVEL` | info | `debug` logs request parameters |

## Release 3.0.0

Version 3.0.0 in `src/package.json`, `src/package-lock.json`, `manifest.json`, `server.json`,
`src/version.ts`. npm package `@akrodyn/bexio-mcp-server`, MCP registry name
`io.github.AkroBJ/bexio-mcp-server`. Release notes: `docs/releases/v3.0.0.md`; steps:
`docs/RELEASING.md`.

## Release 3.1.0

Step 17 (row limits). Version 3.1.0 in the five places listed under Release 3.0.0. Release
notes: `docs/releases/v3.1.0.md`.

## Release 3.2.0

Step 18 (stock management). Version 3.2.0 in the five places listed under Release 3.0.0.
Release notes: `docs/releases/v3.2.0.md`.

## Before the next release

- Run the live scripts in `src/scripts/live/` against the test company (never the production
  company for writes) and the `src/scripts/verify-*.mjs` scripts.
- Steps: `docs/RELEASING.md`.
