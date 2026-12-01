# A/B test report

- **A** = upstream `origin/master` @ `0d67ebd` (v2.6.2), its own dependencies
- **B** = this fork after all changes in this branch
- Run on Node 22, 2026-12-01. No live bexio account was used: every test drives the
  real handlers and client against a recording transport (or the real MCP SDK
  in-memory transport), so no data was read or written in any bexio company.

## 1. Test suites

| | A | B |
|---|---|---|
| Test files | 19 | 35 |
| Tests | 132 | 602 |
| Passing | 132 | 602 |
| `tsc --noEmit` | clean | clean |
| `npm run build` (+ 3 single-file UI panels) | ok | ok |
| `scripts/check-tools.mjs` | pass | pass |
| MCPB bundle answers `initialize`, `tools/list`, `ping` over stdio | ok | ok (348 tools incl. ping; 351 with the 3 UI tools) |
| `npm audit` | 29 (5 critical, 18 high, 6 moderate) | 1 low (dev-only esbuild in vite) |

## 2. Cross runs

**A's 132 original tests on B's code: 130 pass, 2 fail.** Both are intended
security changes and their tests were updated in B:

- `leaves the health check and CORS preflight open`: CORS is now off unless
  `BEXIO_HTTP_CORS_ORIGINS` allows the origin.
- `without a token, behaves as before (no auth) but warns`: an HTTP server on
  `0.0.0.0` without `BEXIO_HTTP_TOKEN` now refuses to start (opt-out:
  `BEXIO_HTTP_ALLOW_UNAUTHENTICATED=true`).

**B's new and changed tests on A's code: 436 tests, 338 pass, 98 fail** (plus
`oauth-refresh.test.ts`, which cannot load because the module does not exist in A).
Each failure is a defect or missing feature in A:

| Test file | Fails on A | What it covers |
|---|---|---|
| expenses-bills-payments | 14 | PR #35: expense booking, duplicates, document numbers, v4 bank payments, payslip 415 |
| manual-entry-files | 12 | PR #34: receipts on manual entries, file search/usage/preview |
| api-docs-alignment | 10 | `operator` vs `criteria` in searches, v4 `page` pagination, undocumented GET/search fallbacks, `delete_tax` |
| pr24-ports | 10 | overdue invoices always empty, invoice due date dropped, timesheets, quote user_id |
| resource-paths | 8 | PR #33: four reference tools always 404, task priority/status ignored |
| search-endpoints | 8 | PR #36: searches for countries, languages, units, ... |
| issues-30-32 | 7 | Issue #30 (bill fields, booked-bill edit), #32 (HTTP body limit) |
| tool-contract | 7 | 2 crashing tools, 5 tools rejecting schema-valid input |
| http-auth | 4 | open CORS, unauthenticated 0.0.0.0, DNS rebinding, unlimited batches |
| accounting-years, edit-required-fields | 4 + 4 | PR #36 |
| tool-filters | 3 | PR #37 filters (and the HTTP bypass fixed in B) |
| notes-and-bill-draft | 2 | PR #31 |
| merge, company-profile, tempfile, logger | 2 + 1 + 1 + 1 | PR #36 helpers, private temp files, debug logging opt-in |

## 3. Contract test over every tool (`tool-contract.test.ts`)

Each tool is called with arguments built only from its advertised `inputSchema`
(what an MCP client knows) against a recording client.

| Run | | ok | crash | own schema rejects valid input | McpError (intended guidance) |
|---|---|---|---|---|---|
| required args | A (315 tools) | 301 | **2** | **5** | 7 |
| required args | B (350 tools) | 343 | 0 | 1 * | 6 |
| all args | A (315 tools) | 303 | **2** | **8** | 2 |
| all args | B (350 tools) | 345 | 0 | 2 ** | 3 |

Tool counts are from the time of the run; 3 tools bexio answers with 501 were removed
afterwards (now 347, see FORK-CHANGES step 13).

\* `create_invoice`: a `KbPositionCustom` line needs text/amount/unit_price, a
conditional requirement JSON Schema cannot express here; it is in the description.
\*\* synthetic sample values that fail a format check (27-digit QR reference, `HH:MM`).

Tools that changed outcome A -> B: `create_contact_sector`, `create_language`
(crash, removed), `list_payroll_documents` (always failed, removed), `create_order`,
`create_invoice`, `create_subtotal_position`, `create_pagebreak_position`,
`search_bills` (rejected valid input -> ok), plus 38 new tools that all pass.

## 4. Not covered

- No live calls against bexio. The endpoint fallbacks (404/405 -> list) exist
  exactly because a few routes are absent from bexio's reference; they should be
  checked once against a test company (`src/scripts/verify-*.mjs` show the pattern).
- Claude Desktop / MCPB install was not exercised; the bundle was started and
  queried over stdio instead.
