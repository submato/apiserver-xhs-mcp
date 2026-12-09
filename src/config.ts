import "dotenv/config";

function positiveInteger(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function upstreamUrl(): string {
  const value = process.env.APISERVER_BASE_URL || "https://dataflowserver.org";

  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("APISERVER_BASE_URL must use HTTP or HTTPS");
  }
  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:" &&
    process.env.ALLOW_INSECURE_UPSTREAM !== "true"
  ) {
    throw new Error(
      "Production upstream must use HTTPS. Set ALLOW_INSECURE_UPSTREAM=true only for a trusted private network.",
    );
  }
  return url.toString();
}

function parseAllowedHosts(): string[] | undefined {
  const raw = process.env.ALLOWED_HOSTS?.trim();
  if (!raw) {
    return undefined;
  }
  const hosts = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return hosts.length > 0 ? hosts : undefined;
}

export type XhsUpstreamVersion = "v2" | "v3";

function parseUpstreamVersion(): XhsUpstreamVersion {
  const raw = process.env.XHS_UPSTREAM_VERSION?.trim().toLowerCase();
  if (!raw || raw === "v3") {
    return "v3";
  }
  if (raw === "v2") {
    return "v2";
  }
  throw new Error("XHS_UPSTREAM_VERSION must be 'v2' or 'v3'");
}

export const SERVER_VERSION = "0.3.1";

export const config = {
  apiServerBaseUrl: upstreamUrl(),
  upstreamVersion: parseUpstreamVersion(),
  publicMcpUrl: process.env.PUBLIC_MCP_URL || "https://dataflowserver.org/mcp",
  host: process.env.HOST || "0.0.0.0",
  port: positiveInteger("PORT", 3000),
  allowedHosts: parseAllowedHosts(),
  requestTimeoutMs: positiveInteger("REQUEST_TIMEOUT_MS", 30_000),
  maxResponseChars: positiveInteger("MAX_RESPONSE_CHARS", 200_000),
} as const;
