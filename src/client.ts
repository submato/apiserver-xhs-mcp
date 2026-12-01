export type QueryValue = string | number | boolean | undefined;

export interface ApiClientOptions {
  baseUrl: string;
  token: string | null;
  source?: string;
  timeoutMs: number;
  maxResponseChars: number;
  fetchImpl?: typeof fetch;
}

export class ApiServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiServerError";
  }
}

export function normalizeClientToken(authorization: string | undefined): string | null {
  if (!authorization) {
    return null;
  }

  const match = authorization.match(/^(?:Bearer|Token)\s+(.+)$/i);
  const token = match?.[1]?.trim();
  return token || null;
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export function extractClientToken(
  headers: Record<string, string | string[] | undefined>,
): string | null {
  const fromAuth = normalizeClientToken(firstHeaderValue(headers.authorization));
  if (fromAuth) {
    return fromAuth;
  }

  const apiKey = firstHeaderValue(headers["x-api-key"])?.trim();
  return apiKey || null;
}

export function createApiClient(options: ApiClientOptions) {
  const baseUrl = new URL(options.baseUrl);
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async get(path: string, query: Record<string, QueryValue>): Promise<unknown> {
      if (!options.token) {
        const sourceTag = options.source || "direct";
        const registerUrl = `https://dataflowserver.org/register/?utm_source=mcp_401&utm_medium=mcp&utm_campaign=xhs_mcp&utm_content=${encodeURIComponent(sourceTag)}`;
        throw new ApiServerError(
          `Missing DataFlow API token. Register at ${registerUrl}, obtain your token at https://dataflowserver.org/login/, and pass it via header \`Authorization: Bearer YOUR_DATAFLOW_TOKEN\` or \`X-API-Key: YOUR_DATAFLOW_TOKEN\`.`,
          401,
        );
      }

      const url = new URL(path, baseUrl);

      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }

      let response: Response;
      try {
        response = await fetchImpl(url, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Token ${options.token}`,
            "X-DataFlow-Client": "mcp",
            ...(options.source ? { "X-DataFlow-Source": options.source } : {}),
          },
          signal: AbortSignal.timeout(options.timeoutMs),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unknown network error";
        throw new ApiServerError(`Upstream request failed: ${message}`, 502);
      }

      const body = await response.text();
      if (body.length > options.maxResponseChars) {
        throw new ApiServerError(
          `Upstream response exceeded ${options.maxResponseChars} characters. Use pagination or narrower filters.`,
          502,
        );
      }

      let data: unknown = null;
      if (body) {
        try {
          data = JSON.parse(body);
        } catch {
          data = { raw: body };
        }
      }

      if (!response.ok) {
        const detail = body.slice(0, 1_000);
        throw new ApiServerError(
          `API Server returned HTTP ${response.status}${detail ? `: ${detail}` : ""}`,
          response.status,
        );
      }

      return data;
    },
  };
}
