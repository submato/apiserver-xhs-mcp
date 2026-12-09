import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

import { extractClientToken } from "../src/client.js";
import { createApp } from "../src/server.js";

async function startTestServer(
  fetchImpl?: typeof fetch,
  upstreamVersion?: "v2" | "v3",
) {
  const app = createApp({
    apiServerBaseUrl: "https://api.example.com",
    ...(upstreamVersion ? { upstreamVersion } : {}),
    publicMcpUrl: "https://dataflowserver.org/mcp",
    host: "0.0.0.0",
    requestTimeoutMs: 5_000,
    maxResponseChars: 100_000,
    ...(fetchImpl ? { fetchImpl } : {}),
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    server,
    baseUrl: `http://127.0.0.1:${port}`,
  };
}

async function parseMcpResponse(response: Response): Promise<any> {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();
  if (contentType.includes("text/event-stream")) {
    const dataLine = text
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`No data line in SSE response: ${text}`);
    }
    return JSON.parse(dataLine.slice(6));
  }
  return JSON.parse(text);
}

describe("extractClientToken", () => {
  it("supports Authorization Bearer, Authorization Token, and X-API-Key", () => {
    expect(extractClientToken({ authorization: "Bearer tk-1" })).toBe("tk-1");
    expect(extractClientToken({ authorization: "Token tk-2" })).toBe("tk-2");
    expect(extractClientToken({ "x-api-key": "tk-3" })).toBe("tk-3");
    expect(extractClientToken({})).toBeNull();
  });
});

describe("hosted remote MCP HTTP server", () => {
  const servers: Array<{ close: (cb?: () => void) => void }> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const s = servers.pop();
      await new Promise<void>((resolve) => s?.close(() => resolve()));
    }
  });

  it("answers unauthenticated initialize and tools/list for MCP registries and clients", async () => {
    const { server, baseUrl } = await startTestServer();
    servers.push(server);

    const initResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-03-26",
          capabilities: {},
          clientInfo: { name: "test-client", version: "1.0.0" },
        },
      }),
    });

    expect(initResp.status).toBe(200);
    const initJson = await parseMcpResponse(initResp);
    expect(initJson.result.serverInfo.name).toBe("apiserver-xhs-mcp");

    const listResp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
        params: {},
      }),
    });

    expect(listResp.status).toBe(200);
    const listJson = await parseMcpResponse(listResp);
    expect(listJson.result.tools).toHaveLength(8);
  });

  it("requires a DataFlow token on tools/call and supports X-API-Key", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ code: 0, data: { title: "ok" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const { server, baseUrl } = await startTestServer(fetchMock as typeof fetch);
    servers.push(server);

    const unauthCall = await fetch(`${baseUrl}/mcp?src=modelscope`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "xhs_v2_get_note",
          arguments: { noteId: "abc123" },
        },
      }),
    });

    expect(unauthCall.status).toBe(200);
    const unauthJson = await parseMcpResponse(unauthCall);
    expect(unauthJson.result.isError).toBe(true);
    expect(unauthJson.result.content[0].text).toContain(
      "https://dataflowserver.org/register/?utm_source=mcp_401&utm_medium=mcp&utm_campaign=xhs_mcp&utm_content=modelscope",
    );
    expect(fetchMock).not.toHaveBeenCalled();

    const authCall = await fetch(`${baseUrl}/mcp?src=modelscope`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        "X-API-Key": "my-secret-token",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "xhs_v2_get_note",
          arguments: { noteId: "abc123" },
        },
      }),
    });

    expect(authCall.status).toBe(200);
    const authJson = await parseMcpResponse(authCall);
    expect(authJson.result.isError).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init?.headers).toMatchObject({
      Authorization: "Token my-secret-token",
      "X-DataFlow-Client": "mcp",
      "X-DataFlow-Source": "modelscope",
    });
  });

  it("exposes health, server-card, and CORS preflight", async () => {
    const { server, baseUrl } = await startTestServer();
    servers.push(server);

    const optResp = await fetch(`${baseUrl}/mcp`, { method: "OPTIONS" });
    expect(optResp.status).toBe(204);
    expect(optResp.headers.get("access-control-allow-origin")).toBe("*");

    const healthResp = await fetch(`${baseUrl}/mcp/health`);
    expect(healthResp.status).toBe(200);
    const healthJson = await healthResp.json();
    expect(healthJson.status).toBe("ok");

    const cardResp = await fetch(`${baseUrl}/.well-known/mcp/server-card.json`);
    expect(cardResp.status).toBe(200);
    const cardJson = await cardResp.json();
    expect(cardJson.transport.endpoint).toBe("https://dataflowserver.org/mcp");
    expect(cardJson.tools).toHaveLength(8);
    expect(cardJson.tools.every((tool: { costTokens: number }) => tool.costTokens === 45)).toBe(true);
  });

  it("routes non-comment tools to V3 and keeps comment/subcomment tools on V2 by default", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ code: 0, data: JSON.stringify({ ok: true }) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const { server, baseUrl } = await startTestServer(fetchMock as typeof fetch);
    servers.push(server);

    const calls: Array<{
      name: string;
      args: Record<string, unknown>;
      expectedPath: string;
      expectedQuery: Record<string, string>;
    }> = [
      {
        name: "xhs_v2_search_notes",
        args: { keyword: "露营", page: 2, sort: "最新", noteType: "视频笔记", noteTime: "一周内" },
        expectedPath: "/api/xhs/v3/appsearch",
        expectedQuery: {
          keyword: "露营",
          page: "2",
          sort_type: "最新",
          note_type: "视频笔记",
          note_time: "一周内",
        },
      },
      {
        name: "xhs_v2_get_note",
        args: { noteId: "n1" },
        expectedPath: "/api/xhs/v3/notedetailv2",
        expectedQuery: { noteId: "n1" },
      },
      {
        name: "xhs_v2_get_full_note",
        args: { noteId: "n2" },
        expectedPath: "/api/xhs/v3/notedetailv2",
        expectedQuery: { noteId: "n2" },
      },
      {
        name: "xhs_v2_get_comments",
        args: { noteId: "n3", start: "c0", sort: "最新" },
        expectedPath: "/api/xhs/v2/getcomment",
        expectedQuery: { noteId: "n3", start: "c0", sort: "最新" },
      },
      {
        name: "xhs_v2_get_subcomments",
        args: { noteId: "n3", commentId: "c1", start: "s0" },
        expectedPath: "/api/xhs/v2/getsubcomments",
        expectedQuery: { noteId: "n3", commentId: "c1", start: "s0" },
      },
      {
        name: "xhs_v2_get_user",
        args: { userId: "u1" },
        expectedPath: "/api/xhs/v3/appuserinfo",
        expectedQuery: { userId: "u1" },
      },
      {
        name: "xhs_v2_get_full_user",
        args: { userId: "u2" },
        expectedPath: "/api/xhs/v3/appuserinfo",
        expectedQuery: { userId: "u2" },
      },
      {
        name: "xhs_v2_list_user_notes",
        args: { userId: "u3", cursor: "cur1" },
        expectedPath: "/api/xhs/v3/appuserposted",
        expectedQuery: { userId: "u3", cursor: "cur1" },
      },
    ];

    for (const [index, item] of calls.entries()) {
      const resp = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer test-token",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 100 + index,
          method: "tools/call",
          params: {
            name: item.name,
            arguments: item.args,
          },
        }),
      });
      expect(resp.status).toBe(200);
      const rpcJson = await parseMcpResponse(resp);
      expect(rpcJson.result.isError).toBeUndefined();

      const calledUrl = new URL(String(fetchMock.mock.calls[index]![0]));
      expect(calledUrl.pathname).toBe(item.expectedPath);
      expect(Object.fromEntries(calledUrl.searchParams.entries())).toEqual(item.expectedQuery);
    }
  });

  it("supports rolling back all tools to V2 when upstreamVersion is v2", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ code: 0, data: JSON.stringify({ ok: true }) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const { server, baseUrl } = await startTestServer(fetchMock as typeof fetch, "v2");
    servers.push(server);

    const resp = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer test-token",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 200,
        method: "tools/call",
        params: {
          name: "xhs_v2_search_notes",
          arguments: { keyword: "露营" },
        },
      }),
    });
    expect(resp.status).toBe(200);
    const calledUrl = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(calledUrl.pathname).toBe("/api/xhs/v2/appsearch");
    expect(calledUrl.searchParams.get("sort")).toBe("综合");

    const cardResp = await fetch(`${baseUrl}/.well-known/mcp/server-card.json`);
    const cardJson = await cardResp.json();
    const searchTool = cardJson.tools.find(
      (tool: { name: string }) => tool.name === "xhs_v2_search_notes",
    );
    expect(searchTool.costTokens).toBe(60);
  });
});
