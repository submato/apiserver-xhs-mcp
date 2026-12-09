import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Express, NextFunction, Request, Response } from "express";

import { createApiClient, extractClientToken } from "./client.js";
import { config, SERVER_VERSION, type XhsUpstreamVersion } from "./config.js";
import { registerXhsTools } from "./tools.js";

export interface AppOptions {
  apiServerBaseUrl?: string;
  upstreamVersion?: XhsUpstreamVersion;
  publicMcpUrl?: string;
  host?: string;
  allowedHosts?: string[] | undefined;
  requestTimeoutMs?: number;
  maxResponseChars?: number;
  fetchImpl?: typeof fetch;
}

function buildServerCard(
  publicMcpUrl: string,
  upstreamVersion: XhsUpstreamVersion,
) {
  const v3OrV2Cost = upstreamVersion === "v3" ? 45 : 60;
  return {
    serverInfo: {
      name: "apiserver-xhs-mcp",
      title: "DataFlow Xiaohongshu (RedNote) MCP",
      version: SERVER_VERSION,
    },
    description:
      "Hosted read-only Xiaohongshu (RedNote) data MCP server. Search notes, read note details and comments, and query user profiles without any XHS account, cookie, or local browser automation.",
    transport: {
      type: "streamable-http",
      endpoint: publicMcpUrl,
    },
    authentication: {
      requiredForTools: true,
      schemes: [
        {
          type: "http",
          scheme: "bearer",
          header: "Authorization",
          format: "Bearer <DATAFLOW_TOKEN>",
        },
        {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
        },
      ],
      tokenUrl: "https://dataflowserver.org/login/?utm_source=mcp_server_card&utm_medium=mcp&utm_campaign=xhs_mcp",
      registerUrl: "https://dataflowserver.org/register/?utm_source=mcp_server_card&utm_medium=mcp&utm_campaign=xhs_mcp",
    },
    documentationUrl: "https://dataflow.apifox.cn/",
    repositoryUrl: "https://github.com/submato/apiserver-xhs-mcp",
    tools: [
      { name: "xhs_v2_search_notes", costTokens: v3OrV2Cost },
      { name: "xhs_v2_get_note", costTokens: 45 },
      { name: "xhs_v2_get_full_note", costTokens: v3OrV2Cost },
      { name: "xhs_v2_get_comments", costTokens: 45 },
      { name: "xhs_v2_get_subcomments", costTokens: 45 },
      { name: "xhs_v2_get_user", costTokens: 45 },
      { name: "xhs_v2_get_full_user", costTokens: v3OrV2Cost },
      { name: "xhs_v2_list_user_notes", costTokens: v3OrV2Cost },
    ],
  };
}

const SOURCE_HOST_MAP: Array<[string, string]> = [
  ["modelscope.cn", "modelscope"],
  ["glama.ai", "glama"],
  ["github.com", "github"],
  ["mcp.so", "mcp_so"],
  ["mcpservers.org", "mcpservers_org"],
  ["pulsemcp.com", "pulsemcp"],
  ["modelcontextprotocol.io", "mcp_registry"],
  ["dataflowserver.org", "landing"],
];

function sanitizeSource(raw: unknown): string {
  if (typeof raw !== "string") {
    return "";
  }
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

export function extractRequestSource(request: Request): string {
  const fromQuery =
    sanitizeSource(request.query.src) ||
    sanitizeSource(request.query.utm_source) ||
    sanitizeSource(request.query.source);
  if (fromQuery) {
    return fromQuery;
  }

  const fromHeader = sanitizeSource(request.headers["x-dataflow-source"]);
  if (fromHeader) {
    return fromHeader;
  }

  const rawRef =
    (typeof request.headers.referer === "string" && request.headers.referer) ||
    (typeof request.headers.origin === "string" && request.headers.origin) ||
    "";
  if (rawRef) {
    try {
      const host = new URL(rawRef).hostname.toLowerCase();
      for (const [pattern, channel] of SOURCE_HOST_MAP) {
        if (host === pattern || host.endsWith(`.${pattern}`)) {
          return channel;
        }
      }
      if (host) {
        return `ref_${sanitizeSource(host)}`.slice(0, 64);
      }
    } catch {
      // Ignore malformed referer/origin headers
    }
  }

  return "direct";
}

function hashTokenId(token: string | null): string | null {
  if (!token) {
    return null;
  }
  return createHash("sha256").update(token).digest("hex").slice(0, 12);
}

function parseRpcLogMeta(body: unknown): {
  rpcMethod: string | null;
  tool: string | null;
  clientName: string | null;
  clientVersion: string | null;
} {
  if (!body || typeof body !== "object") {
    return { rpcMethod: null, tool: null, clientName: null, clientVersion: null };
  }
  const msg = Array.isArray(body) ? body[0] : body;
  if (!msg || typeof msg !== "object") {
    return { rpcMethod: null, tool: null, clientName: null, clientVersion: null };
  }
  const record = msg as Record<string, unknown>;
  const rpcMethod = typeof record.method === "string" ? record.method : null;
  const params =
    record.params && typeof record.params === "object"
      ? (record.params as Record<string, unknown>)
      : null;
  const tool =
    rpcMethod === "tools/call" && params && typeof params.name === "string"
      ? params.name
      : null;
  const clientInfo =
    rpcMethod === "initialize" &&
    params?.clientInfo &&
    typeof params.clientInfo === "object"
      ? (params.clientInfo as Record<string, unknown>)
      : null;
  const clientName =
    clientInfo && typeof clientInfo.name === "string" ? clientInfo.name : null;
  const clientVersion =
    clientInfo && typeof clientInfo.version === "string"
      ? clientInfo.version
      : null;

  return { rpcMethod, tool, clientName, clientVersion };
}

function corsMiddleware(request: Request, response: Response, next: NextFunction): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, Authorization, X-API-Key, X-DataFlow-Source, Mcp-Session-Id, MCP-Protocol-Version",
  );
  response.setHeader("Access-Control-Expose-Headers", "Mcp-Session-Id");

  if (request.method === "OPTIONS") {
    response.status(204).end();
    return;
  }

  next();
}

export function createApp(options: AppOptions = {}): Express {
  const apiServerBaseUrl = options.apiServerBaseUrl ?? config.apiServerBaseUrl;
  const upstreamVersion = options.upstreamVersion ?? config.upstreamVersion;
  const publicMcpUrl = options.publicMcpUrl ?? config.publicMcpUrl;
  const host = options.host ?? config.host;
  const allowedHosts = options.allowedHosts ?? config.allowedHosts;
  const requestTimeoutMs = options.requestTimeoutMs ?? config.requestTimeoutMs;
  const maxResponseChars = options.maxResponseChars ?? config.maxResponseChars;
  const fetchImpl = options.fetchImpl;

  const app = createMcpExpressApp(
    allowedHosts ? { host, allowedHosts } : { host },
  );
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(corsMiddleware);

  const serverCard = buildServerCard(publicMcpUrl, upstreamVersion);

  app.get("/", (_request: Request, response: Response) => {
    response.json({
      name: "DataFlow Xiaohongshu (RedNote) MCP",
      version: SERVER_VERSION,
      protocol: "Model Context Protocol",
      transport: "Streamable HTTP",
      endpoint: publicMcpUrl,
      health: "/mcp/health",
      serverCard: "/.well-known/mcp/server-card.json",
      docs: "https://dataflow.apifox.cn/",
      register: "https://dataflowserver.org/register/",
      repository: "https://github.com/submato/apiserver-xhs-mcp",
    });
  });

  const healthHandler = (_request: Request, response: Response) => {
    response.json({
      status: "ok",
      service: "apiserver-xhs-mcp",
      version: SERVER_VERSION,
      transport: "streamable-http",
      endpoint: publicMcpUrl,
    });
  };

  app.get("/health", healthHandler);
  app.get("/mcp/health", healthHandler);

  app.get("/.well-known/mcp/server-card.json", (_request: Request, response: Response) => {
    response.json(serverCard);
  });

  app.post("/mcp", async (request: Request, response: Response) => {
    const startedAt = Date.now();
    const token = extractClientToken(request.headers);
    const source = extractRequestSource(request);
    const rpcMeta = parseRpcLogMeta(request.body);

    response.on("finish", () => {
      const entry = {
        event: "mcp_request",
        ts: new Date().toISOString(),
        source,
        rpcMethod: rpcMeta.rpcMethod,
        tool: rpcMeta.tool,
        clientName: rpcMeta.clientName,
        clientVersion: rpcMeta.clientVersion,
        hasToken: Boolean(token),
        tokenId: hashTokenId(token),
        status: response.statusCode,
        durationMs: Date.now() - startedAt,
        ip: request.ip || null,
      };
      console.log(JSON.stringify(entry));
    });

    const api = createApiClient({
      baseUrl: apiServerBaseUrl,
      token,
      source,
      timeoutMs: requestTimeoutMs,
      maxResponseChars,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const server = new McpServer({
      name: "apiserver-xhs-mcp",
      version: SERVER_VERSION,
    });
    registerXhsTools(server, api, upstreamVersion);

    const transport = new StreamableHTTPServerTransport();

    try {
      await server.connect(transport);
      response.on("close", () => {
        void transport.close();
        void server.close();
      });
      await transport.handleRequest(request, response, request.body);
    } catch (error) {
      console.error("MCP request failed", error);
      if (!response.headersSent) {
        response.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: request.body?.id ?? null,
        });
      }
    }
  });

  function methodNotAllowed(request: Request, response: Response): void {
    response.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: `Method ${request.method} is not allowed on the stateless MCP endpoint. Send JSON-RPC POST requests to /mcp.`,
      },
      id: null,
    });
  }

  app.get("/mcp", methodNotAllowed);
  app.delete("/mcp", methodNotAllowed);
  app.put("/mcp", methodNotAllowed);
  app.patch("/mcp", methodNotAllowed);

  return app;
}

const isMainModule =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1];

if (isMainModule) {
  const app = createApp();
  const httpServer = app.listen(config.port, config.host, () => {
    console.log(
      `DataFlow Xiaohongshu MCP v${SERVER_VERSION} listening on http://${config.host}:${config.port}/mcp`,
    );
  });

  httpServer.on("error", (error) => {
    console.error("Failed to start MCP server", error);
    process.exit(1);
  });

  const shutdown = (): void => {
    httpServer.close((error) => {
      if (error) {
        console.error("Failed to stop MCP server cleanly", error);
        process.exit(1);
      }
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}
