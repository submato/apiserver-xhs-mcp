import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const toolsSource = readFileSync(new URL("../src/tools.ts", import.meta.url), "utf8");

describe("Public tool naming & upstream routing surface", () => {
  it("routes all tool calls only through /api/xhs/v2 or /api/xhs/v3", () => {
    const routes = [
      ...toolsSource.matchAll(/"(\/api\/xhs\/v[23]\/[^"]+)"/g),
    ].map((match) => match[1]);

    expect(routes.length).toBeGreaterThanOrEqual(8);
    expect(
      routes.every(
        (route) =>
          route?.startsWith("/api/xhs/v2/") || route?.startsWith("/api/xhs/v3/"),
      ),
    ).toBe(true);
    expect(routes).toContain("/api/xhs/v3/appsearch");
    expect(routes).toContain("/api/xhs/v3/notedetailv2");
    expect(routes).toContain("/api/xhs/v3/appuserinfo");
    expect(routes).toContain("/api/xhs/v3/appuserposted");
    expect(routes).toContain("/api/xhs/v2/getcomment");
    expect(routes).toContain("/api/xhs/v2/getsubcomments");
    expect(routes).not.toContain("/api/xhs/v3/getcomment");
    expect(routes).not.toContain("/api/xhs/v3/getsubcomments");
  });

  it("keeps every public tool name as xhs_v2_* for backward compatibility", () => {
    const toolNames = [
      ...toolsSource.matchAll(/server\.registerTool\(\s*"([^"]+)"/g),
    ].map((match) => match[1]);

    expect(toolNames).toHaveLength(8);
    expect(toolNames.every((name) => name?.startsWith("xhs_v2_"))).toBe(true);
  });
});
