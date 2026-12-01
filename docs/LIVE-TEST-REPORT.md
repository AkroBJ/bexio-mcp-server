# Live test against the bexio API (read-only)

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

## 4. Not tested live

Every write tool (create/update/delete/issue/book/...), on purpose: the test company is the
production company. That includes `update_bill` on a BOOKED bill (#30). Recommended before a
release: a bexio test company, `node scripts/oauth-login.mjs --write`, and the
`src/scripts/verify-*.mjs` scripts.
