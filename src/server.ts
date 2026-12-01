import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createMcpExpressApp } from "@modelcontextprotocol/sdk/server/express.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Express, NextFunction, Request, Response } from "express";

import { createApiClient, extractClientToken } from "./client.js";
import { config, SERVER_VERSION } from "./config.js";
import { registerXhsTools } from "./tools.js";

export interface AppOptions {
  apiServerBaseUrl?: string;
  publicMcpUrl?: string;
  host?: string;
  allowedHosts?: string[] | undefined;
  requestTimeoutMs?: number;
  maxResponseChars?: number;
  fetchImpl?: typeof fetch;
}

function buildServerCard(publicMcpUrl: string) {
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
      tokenUrl: "https://dataflowserver.org/login/",
      registerUrl: "https://dataflowserver.org/register/",
    },
    documentationUrl: "https://dataflow.apifox.cn/",
    repositoryUrl: "https://github.com/submato/apiserver-xhs-mcp",
    tools: [
      { name: "xhs_v2_search_notes", costTokens: 60 },
      { name: "xhs_v2_get_note", costTokens: 45 },
      { name: "xhs_v2_get_full_note", costTokens: 60 },
      { name: "xhs_v2_get_comments", costTokens: 45 },
      { name: "xhs_v2_get_subcomments", costTokens: 45 },
      { name: "xhs_v2_get_user", costTokens: 45 },
      { name: "xhs_v2_get_full_user", costTokens: 60 },
      { name: "xhs_v2_list_user_notes", costTokens: 60 },
    ],
  };
}

function corsMiddleware(request: Request, response: Response, next: NextFunction): void {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  response.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, Authorization, X-API-Key, Mcp-Session-Id, MCP-Protocol-Version",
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

  const serverCard = buildServerCard(publicMcpUrl);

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
    const token = extractClientToken(request.headers);

    const api = createApiClient({
      baseUrl: apiServerBaseUrl,
      token,
      timeoutMs: requestTimeoutMs,
      maxResponseChars,
      ...(fetchImpl ? { fetchImpl } : {}),
    });
    const server = new McpServer({
      name: "apiserver-xhs-mcp",
      version: SERVER_VERSION,
    });
    registerXhsTools(server, api);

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
