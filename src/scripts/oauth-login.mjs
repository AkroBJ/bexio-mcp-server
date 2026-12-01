#!/usr/bin/env node
/**
 * One-time OAuth login for BEXIO_OAUTH_TOKEN_FILE (token refresh, upstream PR #37).
 *
 *   cd src && node scripts/oauth-login.mjs            # read-only scopes (default)
 *   cd src && node scripts/oauth-login.mjs --write    # read + write scopes
 *   cd src && BEXIO_OAUTH_TOKEN_FILE=.bexio-oauth-test.json node scripts/oauth-login.mjs --write
 *                                                     # separate token, e.g. for a test company
 *
 * A token belongs to ONE bexio company: the one shown on bexio's consent page ("Zugriff auf
 * die Firma ..."). Switch to the right company in bexio before running this, and check
 * that line before you allow access.
 *
 * Needs BEXIO_OAUTH_CLIENT_ID and BEXIO_OAUTH_CLIENT_SECRET (environment or src/.env)
 * of an app on developer.bexio.com whose allowed redirect URL is
 * http://localhost:8765/callback (BEXIO_OAUTH_PORT changes the port).
 *
 * Opens bexio's login in the browser, receives the redirect on localhost, exchanges
 * the code (PKCE + state checked) and writes { access_token, refresh_token, ... } to
 * BEXIO_OAUTH_TOKEN_FILE (default src/.bexio-oauth.json, mode 0600, git-ignored).
 * Uses Node built-ins only. Tokens are never printed.
 */
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Minimal .env reader (KEY=VALUE lines), so the script needs no dependencies.
const envFile = path.join(srcDir, ".env");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const clientId = process.env.BEXIO_OAUTH_CLIENT_ID;
const clientSecret = process.env.BEXIO_OAUTH_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Set BEXIO_OAUTH_CLIENT_ID and BEXIO_OAUTH_CLIENT_SECRET (environment or src/.env).");
  process.exit(1);
}
const port = Number(process.env.BEXIO_OAUTH_PORT) || 8765;
const redirectUri = `http://localhost:${port}/callback`;
const tokenFile = path.resolve(srcDir, process.env.BEXIO_OAUTH_TOKEN_FILE || ".bexio-oauth.json");
const base = "https://auth.bexio.com/realms/bexio/protocol/openid-connect";

const READ = [
  "openid", "profile", "email", "offline_access", "company_profile", "contact_show",
  "kb_invoice_show", "kb_offer_show", "kb_order_show", "kb_delivery_show", "kb_article_order_show",
  "kb_bill_show", "kb_expense_show", "kb_credit_voucher_show", "article_show", "project_show",
  "monitoring_show", "note_show", "task_show", "bank_account_show", "bank_payment_show",
  "payroll_employee_show", "payroll_absence_show", "payroll_paystub_show",
  "accounting_settings_show", "accounting", "file", "lead_show",
];
const WRITE = [
  "contact_edit", "kb_invoice_edit", "kb_offer_edit", "kb_order_edit", "kb_delivery_edit",
  "kb_article_order_edit", "kb_bill_edit", "kb_expense_edit", "kb_credit_voucher_edit", "article_edit",
  "project_edit", "monitoring_edit", "note_edit", "task_edit", "bank_payment_edit",
  "payroll_employee_edit", "payroll_absence_edit", "stock_edit", "lead_edit",
  // Not grantable to apps (bexio answers invalid_scope): bank_account_edit,
  // bill_banking_payment_edit.
];
const scopes = process.argv.includes("--write") ? [...READ, ...WRITE] : READ;

const state = crypto.randomBytes(16).toString("base64url");
const verifier = crypto.randomBytes(32).toString("base64url");
const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
const authUrl = `${base}/auth?${new URLSearchParams({
  client_id: clientId,
  redirect_uri: redirectUri,
  response_type: "code",
  scope: scopes.join(" "),
  state,
  code_challenge: challenge,
  code_challenge_method: "S256",
})}`;

const page = (title, text) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;margin:3rem"><h2>${title}</h2><p>${text}</p></body>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  if (url.pathname !== "/callback") {
    res.writeHead(404).end();
    return;
  }
  const finish = (code, title, text, exitCode) => {
    res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" }).end(page(title, text));
    console.log(`${title}: ${text}`);
    server.close();
    clearTimeout(timer);
    process.exitCode = exitCode;
  };
  if (url.searchParams.get("state") !== state) return finish(400, "Fehler", "state stimmt nicht.", 1);
  if (url.searchParams.get("error")) return finish(400, "Fehler", url.searchParams.get("error"), 1);
  try {
    const r = await fetch(`${base}/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: url.searchParams.get("code") ?? "",
        redirect_uri: redirectUri,
        client_id: clientId,
        client_secret: clientSecret,
        code_verifier: verifier,
      }),
    });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body.access_token) {
      return finish(500, "Fehler", `Token-Tausch fehlgeschlagen (${r.status}): ${body.error_description ?? body.error ?? ""}`, 1);
    }
    const stored = {
      access_token: body.access_token,
      refresh_token: body.refresh_token,
      scope: body.scope,
      expires_at: new Date(Date.now() + (body.expires_in ?? 3600) * 1000).toISOString(),
    };
    fs.writeFileSync(tokenFile, JSON.stringify(stored, null, 2) + "\n", { mode: 0o600 });
    fs.chmodSync(tokenFile, 0o600);
    finish(200, "Fertig", `Tokens gespeichert in ${tokenFile}. Dieses Fenster kann geschlossen werden.`, 0);
  } catch (err) {
    finish(500, "Fehler", String(err?.message ?? err), 1);
  }
});

const timer = setTimeout(() => {
  console.error("Timeout: no login within 5 minutes.");
  server.close();
  process.exitCode = 1;
}, 5 * 60 * 1000);

server.listen(port, "127.0.0.1", () => {
  console.log(`Waiting on ${redirectUri} ...`);
  console.log(`If no browser opens, open this URL:\n${authUrl}\n`);
  const opener = process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  try {
    spawn(opener, [authUrl], { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    /* URL is printed above */
  }
});
