import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosError, AxiosHeaders } from "axios";
import { mkdtempSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BexioClient } from "./bexio-client.js";
import { parseCompanyTokens } from "./company-manager.js";
import { refreshConfigured } from "./oauth-refresh.js";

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
