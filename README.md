<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/akrodyn-logo-dark.png">
    <img src="docs/assets/akrodyn-logo.png" alt="Akrodyn" width="320">
  </picture>
</p>

<h1 align="center">bexio MCP Server</h1>

<p align="center">
  <strong>Akrodyn edition</strong> · Connect Claude, n8n and any MCP client to your bexio accounting
</p>

<p align="center">
  <a href="https://github.com/AkroBJ/bexio-mcp-server/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/AkroBJ/bexio-mcp-server"></a>
  <a href="https://www.npmjs.com/package/@akrodyn/bexio-mcp-server"><img alt="npm" src="https://img.shields.io/npm/v/@akrodyn/bexio-mcp-server"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Node.js 20+" src="https://img.shields.io/badge/node-%3E%3D20-brightgreen">
</p>

Work with [bexio](https://www.bexio.com/) in plain language: *"Which invoices are overdue?"*,
*"Create a quote for Sunrise AG with 10 hours of consulting"*, *"Book this receipt as an
expense"*. The server gives an AI assistant **349 tools** for contacts, invoices, quotes,
orders, projects, time tracking, banking, accounting, files and payroll, over the
[Model Context Protocol (MCP)](https://modelcontextprotocol.io/).

## Why this edition

Maintained by [Akrodyn GmbH](https://akrodyn.com) and built on
[bexio-mcp-server](https://github.com/PromptPartner/bexio-mcp-server) by Lukas Hertig. That
base was upgraded to run stable, and its functionality was extended:

- **Tested against the live bexio API.** All read tools in a production company (read-only),
  151 of 158 write tools in a dedicated test company. Every failure found there is fixed;
  details in [docs/LIVE-TEST-REPORT.md](docs/LIVE-TEST-REPORT.md).
- **Searches return what you asked for.** Filters like `>` and `!=` were silently ignored before.
- **Workflows that never worked now do:** sending invoices, quotes and reminders, copying
  documents, bank and outgoing payments, timesheets, expenses.
- **OAuth in Claude Desktop** with automatic token refresh, so the assistant gets only the
  permissions you grant.
- **Hardened:** safe HTTP defaults, private temp files, request timeouts, read-only mode and
  tool deny lists; 607 automated tests (originally 132).

Full list of changes with reasons: [docs/FORK-CHANGES.md](docs/FORK-CHANGES.md) ·
[CHANGELOG](CHANGELOG.md)

## Contents

- [Quick start: Claude Desktop](#quick-start-claude-desktop)
- [Authentication](#authentication): [OAuth (recommended)](#recommended-oauth) · [Personal Access Token](#alternative-personal-access-token)
- [Works with any MCP client](#works-with-any-mcp-client): [Claude Code](#claude-code), [Cursor & co.](#cursor-windsurf-gemini-cli-lm-studio-librechat), [VS Code](#vs-code), [ChatGPT & Codex](#chatgpt-desktop-app-and-codex), [n8n](#n8n)
- [Features](#features) · [Examples](#examples)
- [Configuration](#environment-variables): read-only mode, deny lists, categories, [multiple companies](#multiple-companies-mandates)
- [Troubleshooting](#troubleshooting)

## Works with any MCP client

The server speaks the open [Model Context Protocol](https://modelcontextprotocol.io/), so it
does not depend on one AI vendor or model: Claude, GPT, Gemini, Mistral or a local model all
work, as long as the app or workflow tool around them is an MCP client.

| Client | Connection | Setup |
|--------|------------|-------|
| [Claude Desktop](https://claude.ai/download) | extension (`.mcpb`) or JSON config | [Quick start](#quick-start-claude-desktop) |
| [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | stdio | [`claude mcp add`](#claude-code) |
| [Cursor](https://cursor.com), [Windsurf](https://windsurf.com), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [LM Studio](https://lmstudio.ai), [LibreChat](https://www.librechat.ai) | stdio | [`mcpServers` JSON](#cursor-windsurf-gemini-cli-lm-studio-librechat) |
| [VS Code](https://code.visualstudio.com) (GitHub Copilot agent mode) | stdio | [`.vscode/mcp.json`](#vs-code) |
| [n8n](https://n8n.io/) (AI Agent with MCP Client Tool) | HTTP | [n8n](#n8n) |
| Your own agents (MCP SDKs for TypeScript, Python, …) | stdio or HTTP | [stdio](#other-stdio-clients) · [HTTP](#http-mode) |
| ChatGPT desktop app, [Codex](https://developers.openai.com/codex) CLI and IDE extension | stdio | [`codex mcp add`](#chatgpt-desktop-app-and-codex) |
| ChatGPT in the browser and mobile app | remote HTTPS only | [see note](#chatgpt-in-the-browser) |

Tested in this release: Claude Desktop (extension, stdio) and the official MCP SDK client
over HTTP (the client library n8n and most HTTP clients build on).

> **Many tools.** 349 tools are a lot of context, and some clients limit how many tools they
> load. Pick only the domains you need with
> [`BEXIO_ENABLED_CATEGORIES`](#reducing-token-budget--category-whitelist), e.g.
> `contacts,invoices,quotes,payments`.

## Quick start: Claude Desktop

1. **Download** the `.mcpb` file (e.g. `bexio-mcp-server-3.1.0.mcpb`) from the
   [latest release](https://github.com/AkroBJ/bexio-mcp-server/releases/latest).
2. **Install** it: double-click the file (or drag it onto the Claude Desktop window). Or go to
   **Settings → Extensions → Advanced settings → Install Extension…** and select it.
3. **Connect bexio** in the extension's settings, with [OAuth](#recommended-oauth)
   (recommended) or a [Personal Access Token](#alternative-personal-access-token). Tokens and
   the client secret are stored in your operating system's keychain.
4. Optional: switch on **Interactive panels** for invoice previews, contact cards and a
   dashboard.
5. Ask Claude something, e.g. *"Show me all open invoices in bexio."*

No Node.js installation is needed for the extension: Claude Desktop runs it with its built-in
Node.js. Installing a new version replaces the earlier bexio extension; check its
settings afterwards.

## Authentication

bexio offers two ways to authorise the server. Both are bound to **one bexio company**: the
one you are working in when you create the token or log in.

| | OAuth (recommended) | Personal Access Token |
|---|---|---|
| Access | only the scopes you grant, e.g. read-only | always full access to the company |
| Lifetime | 1 hour, refreshed automatically | static |
| Setup | an app on developer.bexio.com plus a one-time login | copy and paste |
| Multiple companies | one company per server instance | several in one instance |

### Recommended: OAuth

An assistant that can send invoices and create payments should not hold a key to everything.
With OAuth you decide what it may do: read-only for reporting, or read and write for
bookkeeping. The setup takes about ten minutes, once.

**1. Create an app** on [developer.bexio.com](https://developer.bexio.com/). Add the allowed redirect URL `http://localhost:8765/callback` and note the **client ID**
and **client secret**.

**2. Log in once** to get the token file. This needs [Node.js](https://nodejs.org/) 20+ and a
copy of this repository; the login script uses no other dependencies.

```bash
git clone https://github.com/AkroBJ/bexio-mcp-server
cd bexio-mcp-server/src
printf 'BEXIO_OAUTH_CLIENT_ID=your-client-id\nBEXIO_OAUTH_CLIENT_SECRET=your-client-secret\n' > .env

node scripts/oauth-login.mjs            # read-only access
node scripts/oauth-login.mjs --write    # read and write access
```

Your browser opens bexio's login. **Check the company named on the consent page** (switch
companies in bexio first if needed), then allow access. The script writes
`src/.bexio-oauth.json` (readable only by you, never committed). For a second company, give
it another file name:
`BEXIO_OAUTH_TOKEN_FILE=.bexio-oauth-acme.json node scripts/oauth-login.mjs --write`.

**3. Connect the server:**

- **Claude Desktop extension:** leave *Bexio API Token* empty. Under *OAuth token file* choose
  the file from step 2 (in the macOS file dialog, ⌘⇧. shows hidden files), and enter the
  *OAuth client ID* and *OAuth client secret*.
- **Any other client:** set `BEXIO_OAUTH_TOKEN_FILE`, `BEXIO_OAUTH_CLIENT_ID` and
  `BEXIO_OAUTH_CLIENT_SECRET` (see [Other clients](#other-clients)).

The server refreshes the access token when it expires and writes the new tokens back to the
file, which must therefore stay writable. Good to know:

- bexio issues a new refresh token on every refresh and invalidates the old one. Use a token
  file in **one server at a time**; a second process with the same file would fail on its next
  refresh.
- If the server is unused for a long time or you revoke the app in bexio, run step 2 again.

### Alternative: Personal Access Token

Quickest way to try the server, but the token can do everything your bexio user can.

1. Log in to [developer.bexio.com](https://developer.bexio.com/) with your bexio account,
   in the company you want to connect.
2. Open **Personal Access Tokens** and click **Create New Token**.
3. Paste the token into *Bexio API Token* in the extension, or set `BEXIO_API_TOKEN`.

Pair a PAT with [read-only mode](#read-only-mode) or a [deny list](#refusing-individual-tools)
if the assistant should not reach every write.

## Other clients

All examples use OAuth. With a Personal Access Token, replace the three `BEXIO_OAUTH_*`
variables with `BEXIO_API_TOKEN`. Every client below except the Claude Desktop extension
needs [Node.js](https://nodejs.org/) 20+, and keeps the secrets in its own config file in
plain text.

### Claude Desktop via JSON config

In Claude Desktop, open **Settings → Developer → Edit Config** and add:

```json
{
  "mcpServers": {
    "bexio": {
      "command": "npx",
      "args": ["-y", "@akrodyn/bexio-mcp-server"],
      "env": {
        "BEXIO_OAUTH_TOKEN_FILE": "/Users/you/bexio-mcp-server/src/.bexio-oauth.json",
        "BEXIO_OAUTH_CLIENT_ID": "your-client-id",
        "BEXIO_OAUTH_CLIENT_SECRET": "your-client-secret"
      }
    }
  }
}
```

Config location: `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS),
`%APPDATA%\Claude\claude_desktop_config.json` (Windows). Then **quit Claude Desktop
completely and restart it**. The extension stores the secrets in the keychain instead.

### Claude Code

```bash
claude mcp add bexio --scope user \
  -e BEXIO_OAUTH_TOKEN_FILE=/Users/you/bexio-mcp-server/src/.bexio-oauth.json \
  -e BEXIO_OAUTH_CLIENT_ID=your-client-id \
  -e BEXIO_OAUTH_CLIENT_SECRET=your-client-secret \
  -- npx -y @akrodyn/bexio-mcp-server
```

### Cursor, Windsurf, Gemini CLI, LM Studio, LibreChat

These use the same `mcpServers` block as the Claude Desktop JSON config above:

| Client | Where |
|--------|-------|
| Cursor | `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project) |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` |
| LM Studio | *Program* tab → *Install* → *Edit mcp.json* |
| LibreChat | `mcpServers` in `librechat.yaml` (same keys, in YAML) |

### VS Code

GitHub Copilot's agent mode reads `.vscode/mcp.json` in your workspace (or *MCP: Open User
Configuration* for all workspaces). Note the different top-level key `servers`:

```json
{
  "servers": {
    "bexio": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@akrodyn/bexio-mcp-server"],
      "env": {
        "BEXIO_OAUTH_TOKEN_FILE": "/Users/you/bexio-mcp-server/src/.bexio-oauth.json",
        "BEXIO_OAUTH_CLIENT_ID": "your-client-id",
        "BEXIO_OAUTH_CLIENT_SECRET": "your-client-secret"
      }
    }
  }
}
```

### HTTP mode

For clients that connect over the network instead of starting the server themselves:

```bash
BEXIO_OAUTH_TOKEN_FILE=/path/to/.bexio-oauth.json \
BEXIO_OAUTH_CLIENT_ID=your-client-id BEXIO_OAUTH_CLIENT_SECRET=your-client-secret \
BEXIO_HTTP_TOKEN=$(openssl rand -hex 32) \
  npx @akrodyn/bexio-mcp-server --mode http --host 127.0.0.1 --port 8000
```

The MCP endpoint is **`http://localhost:8000/mcp`** (Streamable HTTP). Clients send
`Authorization: Bearer <BEXIO_HTTP_TOKEN>` on every request; `GET /` is an open health check.
For tools that cannot speak MCP, there are also plain REST endpoints: `GET /tools`,
`POST /tools/call` (`{"name": ..., "arguments": {...}}`) and `POST /n8n/call`
(`{"tool": ..., "params": {...}}`).

> **Security:** every tool reads or changes your books.
> - The server binds to `127.0.0.1` by default. On any other interface it **refuses to start
>   without `BEXIO_HTTP_TOKEN`** unless you set `BEXIO_HTTP_ALLOW_UNAUTHENTICATED=true`
>   (e.g. behind an authenticating reverse proxy).
> - Without a token on loopback, only requests addressed to `localhost` / `127.0.0.1` are
>   answered (DNS-rebinding guard).
> - CORS is off unless `BEXIO_HTTP_CORS_ORIGINS` lists the browser origins allowed.
> - JSON-RPC batches are limited to 50 requests; request bodies to `BEXIO_HTTP_BODY_LIMIT`
>   (default 25 MiB).
> - Local file paths (`upload_file` `file_path`, `download_file` `output_path`) are
>   refused over HTTP unless `BEXIO_FILE_DIR` names a directory to confine them to.
> - `BEXIO_READ_ONLY` / `BEXIO_DENY_TOOLS` apply to HTTP calls as well.

### n8n

1. Run the server in [HTTP mode](#http-mode) where n8n can reach it. If n8n runs in Docker
   on the same machine, start the server with `--host 0.0.0.0` (it then requires
   `BEXIO_HTTP_TOKEN`) and use `http://host.docker.internal:8000/mcp` as the address.
2. In your workflow, add an **AI Agent** node with any chat model (OpenAI, Anthropic,
   Gemini, Mistral, Ollama, …).
3. Under *Tools*, add an **MCP Client Tool**:
   - *Endpoint:* `http://localhost:8000/mcp`
   - *Server Transport:* HTTP Streamable
   - *Authentication:* Bearer Auth, with the value of `BEXIO_HTTP_TOKEN`
   - *Tools to Include:* only those the workflow needs. Fewer tools make the agent faster
     and more reliable.
4. For fixed steps without an agent (e.g. "every Monday, list overdue invoices"), call
   `POST /n8n/call` from an **HTTP Request** node instead.

The active company is process-global: for several companies run one instance each.

### ChatGPT desktop app and Codex

The ChatGPT desktop app, the Codex CLI and the Codex IDE extension share one MCP
configuration and can start local servers, so the server runs on your computer as with
Claude Desktop. Add it once:

```bash
codex mcp add bexio \
  --env BEXIO_OAUTH_TOKEN_FILE=/Users/you/bexio-mcp-server/src/.bexio-oauth.json \
  --env BEXIO_OAUTH_CLIENT_ID=your-client-id \
  --env BEXIO_OAUTH_CLIENT_SECRET=your-client-secret \
  -- npx -y @akrodyn/bexio-mcp-server
```

or edit `~/.codex/config.toml` directly:

```toml
[mcp_servers.bexio]
command = "npx"
args = ["-y", "@akrodyn/bexio-mcp-server"]
startup_timeout_sec = 30          # the first npx start downloads the package
# disabled_tools = ["send_invoice", "create_outgoing_payment"]

[mcp_servers.bexio.env]
BEXIO_OAUTH_TOKEN_FILE = "/Users/you/bexio-mcp-server/src/.bexio-oauth.json"
BEXIO_OAUTH_CLIENT_ID = "your-client-id"
BEXIO_OAUTH_CLIENT_SECRET = "your-client-secret"
```

In the ChatGPT desktop app, local servers are available in conversations that run locally
on your computer.

### ChatGPT in the browser

ChatGPT in the browser and the mobile app do not read the local configuration. They connect
only to MCP servers on the public internet over HTTPS, and only with OAuth or no
authentication. This server authenticates HTTP clients with a bearer token and has no OAuth
login for clients, so it cannot be connected there directly. **Do not expose it without
authentication**: anyone with the address could read and change your books. Use the desktop
app instead, or put an authenticating gateway that offers OAuth in front of the server.

### Other stdio clients

```bash
BEXIO_API_TOKEN=your-token npx @akrodyn/bexio-mcp-server
```

Or build from source:

```bash
git clone https://github.com/AkroBJ/bexio-mcp-server
cd bexio-mcp-server/src
npm install && npm run build
BEXIO_API_TOKEN=your-token node dist/index.js
```

## Features

This MCP server provides **349 tools** across all Bexio domains:

### Contacts & CRM
- Create, update, search contacts
- Contact groups, sectors, salutations, titles
- Contact relations management

### Invoices & Sales
- Full invoice lifecycle (create, issue, send, cancel)
- Quotes with accept/decline workflows
- Orders with delivery management
- Incoming payments tracking
- Interactive invoice preview (Claude Desktop)

### Items & Stock
- Items (articles) with prices, taxes, accounts and stock settings
- Inventory list (`get_stock_overview`): stock, reserved, available, ordered, minimum, value
- Stock count comparison (`compare_stock_count`): differences after a physical count, with value
- Stock locations and areas (read)
- bexio limit: the API sets the opening stock once (at creation, or later while the stock
  is 0 without movements) and has no stock correction; issued delivery notes lower stock.
  Book count differences in bexio itself.

### Banking & Payments
- Swiss QR-bill payment support (QR-IBAN)
- Standard IBAN payments (ISO 20022)
- bexio v4.0 bank payments (list, create, update, cancel)
- Currency management (CHF, EUR)
- Bank account management

### Projects & Time Tracking
- Project management with types and statuses
- Milestones and work packages
- Timesheet entries with duration tracking
- Business activities and communication types

### Accounting
- Chart of accounts
- Manual journal entries, incl. group entries (Sammelbuchung: one voucher, many postings)
- Receipts on manual entries: attach (from a local file path), list, detach; next reference number
- Journal by date range and account; computed account balances (Saldenliste)
- Business years and VAT periods
- Account groups

### Purchase & Expenses
- Bills (creditor invoices)
- Expenses and purchase orders; book or reopen expenses, duplicate expenses and bills, check document numbers
- Outgoing payments

### Files & Documents
- Document upload/download; upload straight from a local file path (no base64 through the chat)
- File search, file usage (which booking or bill a file is attached to), preview images
- File management

### Payroll (requires the bexio Payroll module)
- Employees
- Absences
- Payslip PDFs

## Examples

Illustrative conversations (names and figures are made up):

### Example 1: Finding Overdue Invoices

**Prompt:**
> "Show me all overdue invoices"

**What happens:**
Claude uses the `get_overdue_invoices` tool to query Bexio for all invoices past their due date.

**Response:**
> Found 3 overdue invoices:
>
> | Invoice # | Customer | Amount | Due Date | Days Overdue |
> |-----------|----------|--------|----------|--------------|
> | INV-2024-001 | Acme AG | CHF 2,450.00 | 2024-01-15 | 18 days |
> | INV-2024-003 | Tech GmbH | CHF 890.50 | 2024-01-20 | 13 days |
> | INV-2024-007 | Swiss Corp | CHF 5,200.00 | 2024-01-25 | 8 days |
>
> Total overdue: CHF 8,540.50

---

### Example 2: Creating an Invoice

**Prompt:**
> "Create an invoice for contact 'Sunrise AG' with two items: 10 hours of consulting at CHF 150/hour and a software license for CHF 500"

**What happens:**
Claude uses `find_contact_by_name` to locate the customer, then `create_invoice` with the specified line items.

**Response:**
> Created Invoice INV-2024-015 for Sunrise AG:
>
> - 10x Consulting Hours @ CHF 150.00 = CHF 1,500.00
> - 1x Software License @ CHF 500.00 = CHF 500.00
>
> Subtotal: CHF 2,000.00
> VAT (8.1%): CHF 162.00
> **Total: CHF 2,162.00**
>
> Invoice is in draft status. Say "issue invoice INV-2024-015" to finalize it.

---

### Example 3: Project Time Summary

**Prompt:**
> "How much time was logged on project 'Website Redesign' this month?"

**What happens:**
Claude uses `search_projects` to find the project, then `search_timesheets` to get time entries filtered by project and date range.

**Response:**
> Time logged on "Website Redesign" (January 2024):
>
> | Team Member | Hours | Activities |
> |-------------|-------|------------|
> | Anna M. | 24:30 | Design, Meetings |
> | Marco K. | 18:15 | Development |
> | Lisa B. | 8:00 | Content Writing |
>
> **Total: 50 hours 45 minutes**
>
> Budget used: 50.75 of 80 hours (63%)

---

### Example 4: Customer Revenue Report

**Prompt:**
> "What's my revenue from 'Tech Solutions GmbH' this year?"

**What happens:**
Claude uses `find_contact_by_name` to identify the customer, then `get_customer_revenue_report` to calculate total revenue from paid invoices.

**Response:**
> Revenue from Tech Solutions GmbH (2024):
>
> - Q1: CHF 12,450.00 (3 invoices)
> - Q2: CHF 8,200.00 (2 invoices)
> - Q3: CHF 15,800.00 (4 invoices)
> - Q4: CHF 6,500.00 (2 invoices, 1 pending)
>
> **Total paid: CHF 42,950.00**
> **Pending: CHF 3,200.00**

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BEXIO_API_TOKEN` | Yes* | - | Your Bexio API token (single company) |
| `BEXIO_API_TOKENS` | Yes* | - | Multiple companies — see [Multiple Companies](#multiple-companies-mandates) |
| `BEXIO_DEFAULT_COMPANY` | No | first | Which company is active at startup |
| `BEXIO_BASE_URL` | No | `https://api.bexio.com/2.0` | API endpoint URL |
| `BEXIO_ENABLED_CATEGORIES` | No | (all) | Comma-separated tool-category whitelist — see below |
| `BEXIO_READ_ONLY` | No | off | `1`/`true` registers only read-only tools; every write is refused — see below |
| `BEXIO_ALLOW_TOOLS` | No | - | With `BEXIO_READ_ONLY`, individual writes to allow back, by exact tool name |
| `BEXIO_DENY_TOOLS` | No | - | Tools refused by exact name, always, whatever else is configured — see below |
| `BEXIO_OAUTH_TOKEN_FILE` | No | - | JSON file holding an OAuth `access_token` and `refresh_token`; refreshed on 401 — see below |
| `BEXIO_OAUTH_CLIENT_ID` | With token file | - | Client ID of your app on developer.bexio.com |
| `BEXIO_OAUTH_CLIENT_SECRET` | With token file | - | Client secret of that app |
| `BEXIO_OAUTH_TOKEN_URL` | No | bexio's | Token endpoint, if you need to override it |
| `BEXIO_HTTP_TOKEN` | Required for HTTP on non-loopback hosts | - | Bearer token required on every HTTP endpoint except `GET /` |
| `BEXIO_HTTP_ALLOW_UNAUTHENTICATED` | No | off | Allow HTTP on a non-loopback host without `BEXIO_HTTP_TOKEN` (only behind an authenticating proxy) |
| `BEXIO_HTTP_CORS_ORIGINS` | No | (none) | Comma-separated browser origins allowed to call the HTTP server; `*` = any |
| `BEXIO_HTTP_BODY_LIMIT` | No | `26214400` | Maximum HTTP request body in bytes (uploads are base64, +33 %) |
| `BEXIO_LOG_LEVEL` | No | `info` | `debug` also logs request parameters (may contain customer data) |
| `BEXIO_FILE_DIR` | No | - | Directory that `upload_file` `file_path` / `download_file` `output_path` are confined to. Required for local paths over HTTP; optional extra confinement over stdio |
| `BEXIO_DOWNLOAD_INLINE_MAX_BYTES` | No | `64000` | `download_file` returns files up to this size inline as base64; larger ones are written to disk |

\* Provide `BEXIO_OAUTH_TOKEN_FILE` with client ID and secret ([OAuth](#recommended-oauth), one company), `BEXIO_API_TOKEN` (one company) or `BEXIO_API_TOKENS` (several).

### Read-Only Mode

Every tool reads or changes your books, and the category whitelist filters by
domain — `invoices`, `contacts` and `accounting` each contain writes, so it
cannot express "reads only". Set `BEXIO_READ_ONLY` to register read-only tools
only:

```bash
BEXIO_READ_ONLY=1
```

Writes are refused at the server, not merely hidden: both the tool definitions
and their handlers are filtered, so a client that supplies a tool name itself
gets nothing back. The count registered is logged to stderr at startup.

The filter is an allowlist on each tool's `readOnlyHint` annotation, so a tool
without one is excluded. Note that it cannot be a denylist on
`destructiveHint`: `create_outgoing_payment`, for instance, is annotated
`destructiveHint: false` — in MCP terms it creates rather than destroys — and a
denylist would still expose it.

Useful when the token has write permissions you do not want an assistant to
reach, for reporting and analysis sessions, and as a way to try the server
against production books without risk.

To allow a few writes back, name them in `BEXIO_ALLOW_TOOLS`:

```bash
BEXIO_READ_ONLY=1
BEXIO_ALLOW_TOOLS=create_invoice,create_expense,create_contact,upload_file
```

Read-only alone is rarely what an integration needs; naming the exceptions
keeps the grant small enough to audit at a glance, and anything the server
gains in a later release is not in the list, so it is not reachable.

### How OAuth Token Refresh Works

Setup: [Authentication → OAuth](#recommended-oauth). bexio issues an OAuth access token for
one hour, after which every call returns 401.

The access token is read from that file at startup, in preference to
`BEXIO_API_TOKEN`. On a 401 the server exchanges the refresh token, replays the
request once, and writes both tokens back to the file (mode 600) so the next
process starts live. Request the `offline_access` scope during authorization,
or bexio returns no refresh token.

Two details that are not obvious:

- **bexio rotates the refresh token on every exchange.** Refreshes are
  therefore single-flight: tool calls run in parallel, so an expiry mid-batch
  produces several 401s at once, and without the guard each would spend the
  refresh token while the later exchanges presented one that is no longer
  current.
- **Both the axios instance and the stored token are updated**, because the
  binary and multipart paths (PDF download, file upload) build their own
  headers and would otherwise keep presenting the expired one.

If the refresh itself fails — a revoked or expired refresh token — the error
says so and says to run the authorization flow again, rather than surfacing
the original 401, which only says "unauthorized".

### Refusing Individual Tools

`BEXIO_DENY_TOOLS` takes a comma-separated list of exact tool names and refuses
them, always, whatever else is configured. It is applied last and has the final
word; both the definition and the handler are dropped, so a client that
supplies the name itself gets `Tool <name> not found`.

```bash
BEXIO_DENY_TOOLS=send_invoice,mark_invoice_as_sent,create_outgoing_payment,create_manual_entry
```

This is for the common shape of an integration that needs most writes but must
never reach a few. An assistant that drafts invoices, books bills and files
expenses is useful; one that can send a document to a customer or initiate a
payment is a different proposition. Those acts are not reversible, and the
category whitelist cannot express them — `send_invoice` sits in the same domain
as `create_invoice`, and `create_outgoing_payment` in the same domain as
`create_bill`.

Pair it with `BEXIO_ENABLED_CATEGORIES` rather than relying on it alone: drop
whole domains you never want, so that tools added to them in later releases are
excluded without anyone editing a list, and name here only the ones inside the
domains you keep. A name that matches no tool refuses nothing, which is safe
but almost always a typo, so it is reported on stderr at startup along with the
names actually refused.

`BEXIO_READ_ONLY` with `BEXIO_ALLOW_TOOLS` expresses the opposite shape — reads
plus a short list of named exceptions — and is the better fit when the writes
you need are few enough to list.

### Reducing Token Budget — Category Whitelist

All tools are registered by default. For focused workflows or smaller models,
registering only a subset reduces the system-prompt token cost. Set
`BEXIO_ENABLED_CATEGORIES` to a comma-separated list:

```bash
BEXIO_ENABLED_CATEGORIES=contacts,invoices,purchase,banking,quotes,projects
```

Available categories: `reference`, `company`, `banking`, `projects`,
`timetracking`, `accounting`, `purchase`, `files`, `payroll`, `contacts`,
`invoices`, `orders`, `quotes`, `payments`, `reminders`, `deliveries`,
`items`, `reports`, `users`, `misc`, `notes`, `tasks`, `stock`, `docs`,
`positions`. Unknown names are ignored (logged to stderr); empty/unset = all
enabled (backward compatible).

## Multiple Companies (Mandates)

Bexio binds each API token to a **single company (mandate)** — there is no token that
spans companies. To work with several companies, generate one token per company (switch
to that company in Bexio first, then Settings → API Tokens), and configure them all on a
**single** server instance. Two new tools — `list_companies` and `select_company` — let
you switch the active company in conversation ("in Globex, list open invoices"). This
avoids running one server per company and the duplicated tool-context that comes with it.

Set `BEXIO_API_TOKENS` instead of (or alongside) `BEXIO_API_TOKEN`, as a comma-separated
list of `label:token` pairs (or a JSON object). `BEXIO_DEFAULT_COMPANY` picks the company
active at startup (defaults to the first):

```json
{
  "mcpServers": {
    "bexio": {
      "command": "npx",
      "args": ["@akrodyn/bexio-mcp-server"],
      "env": {
        "BEXIO_API_TOKENS": "Acme:token-for-acme,Globex:token-for-globex",
        "BEXIO_DEFAULT_COMPANY": "Acme"
      }
    }
  }
}
```

Then just ask Claude things like *"switch to Globex and show this month's invoices."*
`list_companies` shows the configured companies and which one is active; in
multi-company mode each response also notes the `active_company` so it's always clear
which company a result came from. Tokens are never logged or returned. The two control
tools appear only when `BEXIO_API_TOKENS` is set, so single-company setups are unchanged.

> **HTTP/n8n note:** the active company is process-global. For concurrent multi-tenant
> HTTP deployments, run one instance per company instead.

## Command Line Options

```bash
npx @akrodyn/bexio-mcp-server [options]

Options:
  --mode <stdio|http>  Transport mode (default: stdio)
  --host <address>     HTTP host (default: 127.0.0.1; other interfaces need BEXIO_HTTP_TOKEN)
  --port <number>      HTTP port (default: 8000)
```

## Troubleshooting

### OAuth: the server stops working after an hour
- Client ID or secret missing or wrong: the server logs this at startup.
- The refresh token was used by another process with the same token file, revoked, or
  expired after a long pause: run `node scripts/oauth-login.mjs --write` again.
- `BEXIO_OAUTH_TOKEN_FILE does not exist`: the path in the settings is wrong.

### "Invalid API token" error
- Verify your token at [developer.bexio.com](https://developer.bexio.com/) > Personal Access Tokens
- Ensure the token has not expired
- Check that the token has the required permissions

### "Connection refused" error
- Check your internet connection
- Verify BEXIO_BASE_URL is correct (default: https://api.bexio.com/2.0)

### Payroll tools return "module not available"
- Payroll tools require the Bexio Payroll module subscription
- Contact Bexio support to enable the module

### Claude Desktop doesn't see the server
- Quit Claude Desktop completely (not just the window) and restart it after configuration changes
- Check that it is connected: click **+** in the message box → **Connectors** → **Manage connectors**
- For the JSON config: check the file path for your OS and that the JSON is valid
- Check the logs: `~/Library/Logs/Claude/mcp-server-*.log` (macOS) or `%APPDATA%\Claude\logs` (Windows)

## Privacy Policy

This MCP server acts as a pass-through to the Bexio API and does not store any data. For full details, see our [Privacy Policy](PRIVACY.md).

Your data is processed according to [Bexio's Privacy Policy](https://www.bexio.com/en-CH/privacy-policy).

## Support

- **Issues & Bug Reports:** [GitHub Issues](https://github.com/AkroBJ/bexio-mcp-server/issues)
- **Email:** info@akrodyn.com

## Support the Original Author

If this project saves you time or helps your business, consider buying Lukas Hertig, the original author, a coffee! ☕

[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20A%20Coffee-support-yellow?style=flat&logo=buy-me-a-coffee)](https://buymeacoffee.com/lukashertig)

Your support helps keep this project maintained and improved!

## Author

Maintained by [Akrodyn GmbH](https://akrodyn.com): upgraded to run stable and extended.

Original v2 created by [Lukas Hertig](https://linkedin.com/in/lukashertig) from [PromptPartner.ai](https://promptpartner.ai).

## Acknowledgments

This project builds upon the original Bexio MCP server created by [Sebastian Bryner](https://www.linkedin.com/in/sebastian-bryner/) of [bryner.tech](https://bryner.tech/). His v1.0 implementation provided the foundational architecture and initial 83 tools that made this expanded v2.0 possible.

### Development Tools

The original v2 expansion from 83 to 310 tools was developed using:

- **[GSD Framework](https://github.com/casualjim/get-shit-done)** - The "Get Shit Done" planning framework for structured AI-assisted development workflows

These tools helped transform a 4-weeks estimated project into a 2-days reality. The Akrodyn edition (3.0.0) was upgraded, tested and extended with Claude.

## Disclaimer

This is an independent, community-driven project and is **not affiliated with, endorsed by, or officially connected to Bexio AG** in any way. "Bexio" is a trademark of Bexio AG. This project simply provides an integration layer to the publicly available Bexio API.

Use of this software is at your own risk. The authors are not responsible for any issues arising from its use with your Bexio account.

## License

MIT - See [LICENSE](LICENSE) for details.

## Star History

<a href="https://www.star-history.com/?repos=AkroBJ%2Fbexio-mcp-server&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=AkroBJ/bexio-mcp-server&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=AkroBJ/bexio-mcp-server&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=AkroBJ/bexio-mcp-server&type=date&legend=top-left" />
 </picture>
</a>

## Links

- [Bexio API Documentation](https://docs.bexio.com/)
- [MCP Protocol Specification](https://modelcontextprotocol.io/)
- [Akrodyn GmbH](https://akrodyn.com)
- [Original project by PromptPartner.ai](https://github.com/PromptPartner/bexio-mcp-server)
