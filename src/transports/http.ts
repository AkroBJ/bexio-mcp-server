/**
 * HTTP Transport for Bexio MCP Server.
 * Provides HTTP/REST access for n8n and other remote clients.
 *
 * IMPORTANT: All logging uses logger (stderr), stdout reserved for nothing in HTTP mode.
 */

import { timingSafeEqual } from "node:crypto";
import Fastify, { FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import { logger } from "../logger.js";
import { SERVER_VERSION } from "../version.js";
import { getAllToolDefinitions, createHandlerRegistry } from "../tools/index.js";

export interface HttpServerOptions {
  host: string;
  port: number;
  /** BEXIO_HTTP_TOKEN: when set, every route except GET / requires this bearer token. */
  authToken?: string;
  /** Environment to read the HTTP security settings from (tests pass their own). */
  env?: NodeJS.ProcessEnv;
}

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

/** Largest JSON-RPC batch accepted on POST /mcp (each entry can hit the bexio API). */
export const MAX_BATCH_SIZE = 50;

const truthy = (v: string | undefined) => /^(1|true|yes|on)$/i.test(v?.trim() ?? "");

/**
 * Origins allowed to call the server from a browser (BEXIO_HTTP_CORS_ORIGINS,
 * comma-separated; "*" = any). Default: none. n8n and other server-side clients do
 * not need CORS; reflecting every origin (the old default) let any web page open in
 * the user's browser drive the tools.
 */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): true | string[] {
  const list = (env["BEXIO_HTTP_CORS_ORIGINS"] ?? "")
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return list.includes("*") ? true : list;
}

/** Host header names that address this machine (DNS-rebinding guard for loopback binds). */
function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const name = hostHeader.startsWith("[")
    ? hostHeader.slice(1, hostHeader.indexOf("]"))
    : hostHeader.split(":")[0]!;
  return LOOPBACK_HOSTS.has(name.toLowerCase());
}

function bearerMatches(header: string | undefined, expected: Buffer): boolean {
  const given = Buffer.from(/^Bearer\s+(.+)$/i.exec(header ?? "")?.[1]?.trim() ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Creates an HTTP server for the MCP server.
 * This enables n8n and other HTTP clients to interact with the Bexio API.
 */
export async function createHttpServer(
  options: HttpServerOptions
): Promise<FastifyInstance> {
  const { host, port, authToken } = options;
  const env = options.env ?? process.env;
  const loopback = LOOPBACK_HOSTS.has(host);

  // Every tool reads or writes the company's books. Refuse to expose them on a
  // network interface without a credential, unless the operator explicitly accepts
  // that (e.g. behind an authenticating reverse proxy).
  if (!authToken && !loopback && !truthy(env["BEXIO_HTTP_ALLOW_UNAUTHENTICATED"])) {
    throw new Error(
      `Refusing to listen on ${host} without BEXIO_HTTP_TOKEN: anyone who can reach port ${port} could read and change your bexio data. ` +
        "Set BEXIO_HTTP_TOKEN (clients send 'Authorization: Bearer <token>'), bind to 127.0.0.1 with --host, " +
        "or set BEXIO_HTTP_ALLOW_UNAUTHENTICATED=true if an authenticating proxy sits in front."
    );
  }

  // Handler registry resolves the active company's client per call (multi-company).
  const handlerRegistry = createHandlerRegistry();

  const app: FastifyInstance = Fastify({
    logger: false, // We use our own logger
    // #32: Fastify's default 1 MiB rejected every upload_file over ~768 KB (base64
    // adds a third). 25 MiB fits bexio's 12 MB file limit; BEXIO_HTTP_BODY_LIMIT
    // (bytes) overrides it.
    bodyLimit: resolveBodyLimit(),
  });

  // CORS only for explicitly allowed origins (BEXIO_HTTP_CORS_ORIGINS).
  const corsOrigins = resolveCorsOrigins(env);
  if (corsOrigins === true || corsOrigins.length > 0) {
    await app.register(cors, { origin: corsOrigins });
  }

  // DNS rebinding: a page on evil.example can resolve its own name to 127.0.0.1 and
  // then call a loopback server same-origin, which CORS does not stop. Without a
  // token, a loopback-bound server only answers requests addressed to localhost.
  if (!authToken && loopback) {
    app.addHook("onRequest", async (request, reply) => {
      if (!isLoopbackHostHeader(request.headers.host)) {
        return reply.code(421).send({ error: "Misdirected request: unexpected Host header" });
      }
    });
  }

  logger.info("HTTP server initializing...");

  // Every tool reads or writes the company's books, so the HTTP surface needs a
  // credential. Opt-in for now (existing n8n setups keep working); without it, say
  // plainly what is exposed.
  if (authToken) {
    const expected = Buffer.from(authToken);
    app.addHook("onRequest", async (request, reply) => {
      if (request.method === "OPTIONS") return; // CORS preflight carries no credentials
      if (request.method === "GET" && request.url.split("?")[0] === "/") return; // health check
      if (!bearerMatches(request.headers.authorization, expected)) {
        return reply.code(401).header("WWW-Authenticate", "Bearer").send({ error: "Unauthorized" });
      }
    });
    logger.info("HTTP bearer auth enabled (BEXIO_HTTP_TOKEN).");
  } else if (loopback) {
    logger.warn(
      "No BEXIO_HTTP_TOKEN set: the HTTP endpoints are unauthenticated. Bound to loopback, so other programs on this machine can call them. Set BEXIO_HTTP_TOKEN to require a bearer token."
    );
  } else {
    logger.warn(
      `!!! No BEXIO_HTTP_TOKEN set and listening on ${host}: ANYONE who can reach port ${port} can read and change your bexio data. Set BEXIO_HTTP_TOKEN (clients send "Authorization: Bearer <token>"), or bind to 127.0.0.1 with --host.`
    );
  }

  // Health check endpoint
  app.get("/", async () => {
    return {
      status: "running",
      server: "bexio-mcp-server",
      version: SERVER_VERSION,
      mode: "http",
    };
  });

  // List tools endpoint (GET for simplicity)
  app.get("/tools", async () => {
    const tools = getAllToolDefinitions();
    return { tools, count: tools.length };
  });

  // MCP-style JSON-RPC endpoint
  app.post<{
    Body: {
      jsonrpc?: string;
      id?: string | number;
      method: string;
      params?: unknown;
    } | Array<{
      jsonrpc?: string;
      id?: string | number;
      method: string;
      params?: unknown;
    }>;
  }>("/mcp", async (request, reply) => {
    const body = request.body;

    // Handle batch requests
    if (Array.isArray(body)) {
      if (body.length > MAX_BATCH_SIZE) {
        return reply.code(413).send({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: `Batch too large: at most ${MAX_BATCH_SIZE} requests per call` },
        });
      }
      const results = await Promise.all(
        body.map((req) => handleJsonRpcRequest(req, handlerRegistry))
      );
      return results;
    }

    // Handle single request
    return handleJsonRpcRequest(body, handlerRegistry);
  });

  // Direct tool call endpoint (simpler than JSON-RPC)
  app.post<{
    Body: {
      name: string;
      arguments?: unknown;
    };
  }>("/tools/call", async (request, reply) => {
    const toolName = request.body?.name;
    try {
      const { name, arguments: args = {} } = request.body;

      if (!name) {
        return reply.code(400).send({ error: "Tool name is required" });
      }

      const handler = handlerRegistry.get(name);
      if (!handler) {
        return reply.code(404).send({ error: `Unknown tool: ${name}` });
      }

      const result = await handler(args);
      return {
        success: true,
        data: result,
        tool: name,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return reply.code(500).send({
        success: false,
        error: errorMessage,
        tool: toolName || "unknown",
        timestamp: new Date().toISOString(),
      });
    }
  });

  // n8n-specific endpoint for easier integration
  app.post<{
    Body: {
      tool: string;
      params?: unknown;
    };
  }>("/n8n/call", async (request, reply) => {
    try {
      const { tool, params = {} } = request.body;

      if (!tool) {
        return reply.code(400).send({ error: "Tool name is required" });
      }

      const handler = handlerRegistry.get(tool);
      if (!handler) {
        return reply.code(404).send({ error: `Unknown tool: ${tool}` });
      }

      const result = await handler(params);
      return {
        success: true,
        data: result,
        tool,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      return reply.code(500).send({
        success: false,
        error: errorMessage,
        tool: request.body?.tool || "unknown",
        timestamp: new Date().toISOString(),
      });
    }
  });

  // Start server
  try {
    await app.listen({ host, port });
    logger.info(`HTTP server listening on ${host}:${port}`);
    logger.info("Available endpoints:");
    logger.info("  GET  /          - Health check");
    logger.info("  GET  /tools     - List all tools");
    logger.info("  POST /mcp       - JSON-RPC endpoint");
    logger.info("  POST /tools/call - Direct tool call");
    logger.info("  POST /n8n/call  - n8n-friendly endpoint");
  } catch (error) {
    logger.error("Failed to start HTTP server:", error);
    throw error;
  }

  return app;
}

/**
 * Handle a JSON-RPC request.
 */
async function handleJsonRpcRequest(
  request: {
    jsonrpc?: string;
    id?: string | number;
    method: string;
    params?: unknown;
  },
  handlerRegistry: Map<string, (args: unknown) => Promise<unknown>>
): Promise<unknown> {
  const { id, method, params } = request;

  try {
    // Handle MCP protocol methods
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: {
            name: "bexio-mcp-server",
            version: SERVER_VERSION,
          },
        },
      };
    }

    if (method === "tools/list") {
      const tools = getAllToolDefinitions();
      return {
        jsonrpc: "2.0",
        id,
        result: { tools },
      };
    }

    if (method === "tools/call") {
      const callParams = params as { name: string; arguments?: unknown } | undefined;
      if (!callParams?.name) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: "Invalid params: name is required" },
        };
      }

      const handler = handlerRegistry.get(callParams.name);
      if (!handler) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Unknown tool: ${callParams.name}` },
        };
      }

      const result = await handler(callParams.arguments ?? {});
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(result, null, 2),
            },
          ],
        },
      };
    }

    // Unknown method
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: errorMessage },
    };
  }
}

/** Request body limit for HTTP mode (#32): BEXIO_HTTP_BODY_LIMIT bytes, default 25 MiB. */
export function resolveBodyLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env["BEXIO_HTTP_BODY_LIMIT"]);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 25 * 1024 * 1024;
}
