# bexio MCP Server (Akrodyn edition)

MCP server that connects Claude Desktop to [Bexio](https://www.bexio.com/), the Swiss accounting platform. 347 tools for invoices, contacts, projects, time tracking, banking, account balances, and more.

> **Akrodyn edition.** Maintained by [Akrodyn GmbH](https://akrodyn.com). Built on [bexio-mcp-server](https://github.com/PromptPartner/bexio-mcp-server) by Lukas Hertig: the original was upgraded and now runs stable (security hardening, tools tested against the live bexio API and the bugs found there fixed) and its functionality was extended (OAuth in Claude Desktop, sending, copying and payment workflows, alignment with docs.bexio.com). Full list: [docs/FORK-CHANGES.md](docs/FORK-CHANGES.md).

## Install

### Option 1: Download Extension (Recommended)

1. Download the latest `.mcpb` file from [GitHub Releases](https://github.com/AkroBJ/bexio-mcp-server/releases/latest)
2. Install it in Claude Desktop, either way works:
   - **Double-click** the `.mcpb` file (or drag it onto the Claude Desktop window), or
   - go to **Settings → Extensions → Advanced settings**, and under **Extension Developer** click **Install Extension…** and select the file
3. Enter your Bexio API token when prompted. It is stored in your operating system's keychain.
4. Optional: switch on **Interactive panels** in the extension's settings for invoice previews, contact cards and a dashboard.

No Node.js installation is needed: Claude Desktop runs extensions with its built-in Node.js.
Updating from 2.6.1 or older? Re-enter your token if Claude Desktop asks for it.

### Option 2: npm

```bash
npx @promptpartner/bexio-mcp-server
```

Or add it to Claude Desktop manually. Requires [Node.js](https://nodejs.org/) (LTS). In Claude Desktop, open **Settings → Developer → Edit Config**
and add:

```json
{
  "mcpServers": {
    "bexio": {
      "command": "npx",
      "args": ["-y", "@promptpartner/bexio-mcp-server"],
      "env": {
        "BEXIO_API_TOKEN": "your-token-here"
      }
    }
  }
}
```

Config location:
- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

Then **quit Claude Desktop completely and restart it**. Note that this file keeps your token in plain
text; the extension (Option A) stores it in the keychain instead.

### Option 3: Build from Source

```bash
git clone https://github.com/AkroBJ/bexio-mcp-server
cd bexio-mcp-server/src
npm install && npm run build
BEXIO_API_TOKEN=your-token node dist/index.js
```

### n8n and HTTP Clients

Start in HTTP mode for n8n or other HTTP-based MCP clients, with a bearer token:

```bash
BEXIO_API_TOKEN=your-token BEXIO_HTTP_TOKEN=$(openssl rand -hex 32) \
  npx @promptpartner/bexio-mcp-server --mode http --host 127.0.0.1 --port 8000
```

Clients then send `Authorization: Bearer <BEXIO_HTTP_TOKEN>` on every request (`GET /`,
the health check, stays open).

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

## Compatibility

| Client | Transport | Status |
|--------|-----------|--------|
| [Claude Desktop](https://claude.ai/download) | stdio | Fully supported |
| [n8n](https://n8n.io/) | HTTP | Fully supported |
| Other MCP clients | stdio/HTTP | Should work |

## Getting Your Bexio API Token

1. Go to [developer.bexio.com](https://developer.bexio.com/)
2. Log in with your regular Bexio account
3. Navigate to **Personal Access Tokens**
4. Click **Create New Token**
5. Copy the token and use it in your configuration

## Features

This MCP server provides **347 tools** across all Bexio domains:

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
- Manual journal entries
- Receipts on manual entries: attach (from a local file path), list, detach; next reference number
- Business years and VAT periods
- Account groups

### Purchase & Expenses
- Bills (creditor invoices)
- Expenses and purchase orders; book or reopen expenses, duplicate expenses and bills, check document numbers
- Outgoing payments

### Files & Documents
- Document upload/download
- File search, file usage (which booking or bill a file is attached to), preview images
- File management

### Payroll (requires Bexio Payroll module)
- Employee management
- Absence tracking
- Payroll documents

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BEXIO_API_TOKEN` | Yes | - | Your Bexio API token |
| `BEXIO_BASE_URL` | No | `https://api.bexio.com/2.0` | API endpoint URL |
| `BEXIO_HTTP_TOKEN` | Required for HTTP on non-loopback hosts | - | Bearer token required on every HTTP endpoint except `GET /` |
| `BEXIO_HTTP_ALLOW_UNAUTHENTICATED` | No | off | Allow HTTP on a non-loopback host without `BEXIO_HTTP_TOKEN` (only behind an authenticating proxy) |
| `BEXIO_HTTP_CORS_ORIGINS` | No | (none) | Comma-separated browser origins allowed to call the HTTP server; `*` = any |
| `BEXIO_HTTP_BODY_LIMIT` | No | `26214400` | Maximum HTTP request body in bytes (uploads are base64, +33 %) |
| `BEXIO_LOG_LEVEL` | No | `info` | `debug` also logs request parameters (may contain customer data) |
| `BEXIO_FILE_DIR` | No | - | Directory that local file paths (`upload_file` / `download_file`) are confined to. Required for local paths over HTTP |

## Command Line Options

```bash
npx @promptpartner/bexio-mcp-server [options]

Options:
  --mode <stdio|http>  Transport mode (default: stdio)
  --host <address>     HTTP host (default: 127.0.0.1; other interfaces need BEXIO_HTTP_TOKEN)
  --port <number>      HTTP port (default: 8000)
```

## Troubleshooting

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

## Disclaimer

This is an independent, community-driven project and is **not affiliated with, endorsed by, or officially connected to Bexio AG** in any way. "Bexio" is a trademark of Bexio AG. This project simply provides an integration layer to the publicly available Bexio API.

Use of this software is at your own risk. The authors are not responsible for any issues arising from its use with your Bexio account.

## License

MIT - See [LICENSE](LICENSE) for details.

## Links

- [Bexio API Documentation](https://docs.bexio.com/)
- [MCP Protocol Specification](https://modelcontextprotocol.io/)
- [Akrodyn GmbH](https://akrodyn.com)
- [Original project by PromptPartner.ai](https://github.com/PromptPartner/bexio-mcp-server)
