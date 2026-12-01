import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { mkdtempSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BexioClient } from "./bexio-client.js";
import { parseCompanyTokens } from "./company-manager.js";
import { refreshConfigured, oauthSetupProblem } from "./oauth-refresh.js";

const ENV_KEYS = [
  "BEXIO_OAUTH_TOKEN_FILE",
  "BEXIO_OAUTH_CLIENT_ID",
  "BEXIO_OAUTH_CLIENT_SECRET",
  "BEXIO_OAUTH_TOKEN_URL",
] as const;

function unauthorized(url: string): AxiosError {
  const config = { url, method: "get", headers: new AxiosHeaders() };
  return new AxiosError("Request failed with status code 401", "ERR_BAD_REQUEST", config, {}, {
    status: 401,
    statusText: "Unauthorized",
    data: { message: "expired" },
    headers: {},
    config,
  });
}

let tokenFile: string;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  const dir = mkdtempSync(path.join(tmpdir(), "bexio-oauth-"));
  tokenFile = path.join(dir, "tokens.json");
  writeFileSync(tokenFile, JSON.stringify({ access_token: "old-access", refresh_token: "r1" }));
  // Set AFTER the modules were imported: the settings must be read lazily (#37 follow-up),
  // since index.ts imports these modules before it loads .env.
  process.env["BEXIO_OAUTH_TOKEN_FILE"] = tokenFile;
  process.env["BEXIO_OAUTH_CLIENT_ID"] = "cid";
  process.env["BEXIO_OAUTH_CLIENT_SECRET"] = "secret";
  delete process.env["BEXIO_OAUTH_TOKEN_URL"];
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ access_token: "new-access", refresh_token: "r2", expires_in: 3600 }), { status: 200 }))
  );
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("OAuth refresh settings", () => {
  it("reads the env lazily (values set after import are seen)", () => {
    expect(refreshConfigured()).toBe(true);
    delete process.env["BEXIO_OAUTH_CLIENT_SECRET"];
    expect(refreshConfigured()).toBe(false);
  });

  it("marks only the token-file entry as refreshable", () => {
    const tokens = parseCompanyTokens({ BEXIO_API_TOKENS: "Acme:pat-acme" });
    expect(tokens).toEqual([
      { label: "Acme", token: "pat-acme" },
      { label: "default", token: "old-access", oauth: true },
    ]);
  });
});

describe("OAuth setup check at startup (Claude Desktop extension settings)", () => {
  it("is quiet when OAuth is complete or not configured", () => {
    expect(oauthSetupProblem()).toBeUndefined();
    delete process.env["BEXIO_OAUTH_TOKEN_FILE"];
    expect(oauthSetupProblem()).toBeUndefined();
  });

  it("an empty extension field counts as not configured", () => {
    process.env["BEXIO_OAUTH_TOKEN_FILE"] = "  ";
    expect(oauthSetupProblem()).toBeUndefined();
  });

  it("names a missing file instead of 'BEXIO_API_TOKEN is required'", () => {
    process.env["BEXIO_OAUTH_TOKEN_FILE"] = tokenFile + ".missing";
    expect(oauthSetupProblem()).toMatch(/does not exist/);
  });

  it("warns at startup, not an hour later, when client id or secret is missing", () => {
    process.env["BEXIO_OAUTH_CLIENT_ID"] = "";
    expect(oauthSetupProblem()).toMatch(/CLIENT_ID.*missing/);
  });
});

describe("manifest maps the OAuth settings to the server's env", () => {
  it("exposes token file, client id and a keychain-stored secret; PAT optional", async () => {
    const { readFileSync: rf } = await import("node:fs");
    const m = JSON.parse(rf(new URL("../manifest.json", import.meta.url), "utf8"));
    const env = m.server.mcp_config.env;
    expect(env.BEXIO_OAUTH_TOKEN_FILE).toBe("${user_config.oauth_token_file}");
    expect(env.BEXIO_OAUTH_CLIENT_ID).toBe("${user_config.oauth_client_id}");
    expect(env.BEXIO_OAUTH_CLIENT_SECRET).toBe("${user_config.oauth_client_secret}");
    expect(m.user_config.oauth_token_file.type).toBe("file");
    expect(m.user_config.oauth_client_secret.sensitive).toBe(true);
    expect(m.user_config.api_token.required).toBe(false);
  });
});

describe("401 handling on v3.0/v4.0 calls", () => {
  it("refreshes once and retries with the new token for the OAuth client", async () => {
    const seen: string[] = [];
    vi.spyOn(axios, "request").mockImplementation(async (cfg: { url?: string; headers?: Record<string, string> }) => {
      seen.push(String(cfg.headers?.Authorization));
      if (seen.length === 1) throw unauthorized(cfg.url!);
      return { data: { ok: true } };
    });
    const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "old-access", oauthRefresh: true });
    await expect(client.listBusinessYears()).resolves.toEqual({ ok: true });
    expect(seen).toEqual(["Bearer old-access", "Bearer new-access"]);
    const stored = JSON.parse(readFileSync(tokenFile, "utf8"));
    expect(stored).toMatchObject({ access_token: "new-access", refresh_token: "r2" });
    expect(statSync(tokenFile).mode & 0o777).toBe(0o600);
  });

  it("never swaps the OAuth token into another company's client", async () => {
    const fetchSpy = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    vi.spyOn(axios, "request").mockImplementation(async (cfg: { url?: string }) => {
      throw unauthorized(cfg.url!);
    });
    const other = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "pat-other-company" });
    await expect(other.listBusinessYears()).rejects.toMatchObject({ statusCode: 401 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does not loop when the refreshed token is rejected too", async () => {
    let calls = 0;
    vi.spyOn(axios, "request").mockImplementation(async (cfg: { url?: string }) => {
      calls++;
      throw unauthorized(cfg.url!);
    });
    const client = new BexioClient({ baseUrl: "https://api.bexio.com/2.0", apiToken: "old-access", oauthRefresh: true });
    await expect(client.listBusinessYears()).rejects.toMatchObject({ statusCode: 401 });
    expect(calls).toBe(2);
  });
});
