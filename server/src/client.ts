import {
  denyRequest,
  isLoopbackHost,
  loadPolicy,
  type Policy,
} from "./policy.js";

export type GiteaConfig = {
  baseUrl: string;
  token: string;
  policy: Policy;
  timeoutMs: number;
};

const MAX_BODY_CHARS = 200_000;
const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 30_000;

export class GiteaError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = "GiteaError";
  }
}

export function parseGiteaUrl(rawUrl: string, allowHttp: boolean): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`GITEA_URL is not a valid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("GITEA_URL must use http or https.");
  }
  if (parsed.protocol === "http:" && !allowHttp && !isLoopbackHost(parsed.hostname)) {
    throw new Error(
      "GITEA_URL must use https except for localhost. Set GITEA_ALLOW_HTTP=true only for a trusted private network.",
    );
  }
  if (parsed.username || parsed.password) {
    throw new Error("Do not put credentials in GITEA_URL. Use GITEA_TOKEN instead.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GiteaConfig {
  const rawUrl = env.GITEA_URL || env.GITEA_HOST || "";
  const token = env.GITEA_TOKEN || env.GITEA_ACCESS_TOKEN || "";
  const policy = loadPolicy(env);

  if (!rawUrl) {
    throw new Error(
      "GITEA_URL is required. Set it to your Gitea base URL, e.g. https://git.example.com",
    );
  }
  if (!token) {
    throw new Error(
      "GITEA_TOKEN is required. Create a token in Gitea → Settings → Applications.",
    );
  }

  return {
    baseUrl: parseGiteaUrl(rawUrl, policy.allowHttp),
    token,
    policy,
    timeoutMs: DEFAULT_TIMEOUT_MS,
  };
}

export function resolveSameOriginRedirect(apiPrefix: string, current: URL, location: string): URL {
  const next = new URL(location, current);
  const prefix = apiPrefix.replace(/\/+$/, "");
  const href = next.href;
  const allowed =
    next.origin === current.origin &&
    (href === prefix || href.startsWith(`${prefix}/`) || href.startsWith(`${prefix}?`));
  if (!allowed) {
    throw new Error(
      `Refusing redirect to ${next.origin}${next.pathname} (must stay under ${prefix}).`,
    );
  }
  return next;
}

export class GiteaClient {
  readonly baseUrl: string;
  readonly policy: Policy;
  private readonly token: string;
  private readonly timeoutMs: number;
  private readonly apiPrefix: string;

  constructor(config: GiteaConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.token = config.token;
    this.policy = config.policy;
    this.timeoutMs = config.timeoutMs;
    this.apiPrefix = `${this.baseUrl}/api/v1`;
  }

  apiUrl(path: string, query?: Record<string, unknown>): URL {
    const normalized = normalizeApiPath(path);
    const url = new URL(`${this.apiPrefix}${normalized}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === "") continue;
        url.searchParams.set(key, String(value));
      }
    }
    return url;
  }

  async request<T = unknown>(
    method: string,
    path: string,
    options: {
      query?: Record<string, unknown>;
      body?: unknown;
      headers?: Record<string, string>;
    } = {},
  ): Promise<{ status: number; data: T; headers: Record<string, string> }> {
    const normalized = normalizeApiPath(path);
    const denied = denyRequest(method, normalized, this.policy);
    if (denied) throw new Error(denied);

    const url = this.apiUrl(normalized, options.query);
    const headers: Record<string, string> = {
      Authorization: `token ${this.token}`,
      Accept: "application/json",
      "User-Agent": "maksit-gitea-cursor/0.1.1",
      ...options.headers,
    };

    let body: string | undefined;
    if (options.body !== undefined && options.body !== null) {
      body = typeof options.body === "string" ? options.body : JSON.stringify(options.body);
      if (!headers["Content-Type"]) headers["Content-Type"] = "application/json";
    }

    const response = await this.fetchSameOrigin(url, {
      method: method.toUpperCase(),
      headers,
      body,
    });
    const text = await response.text();
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    if (!response.ok) {
      throw new GiteaError(
        `Gitea ${method.toUpperCase()} ${url.pathname} failed: ${response.status} ${response.statusText}`,
        response.status,
        truncate(text),
      );
    }

    if (!text) {
      return { status: response.status, data: null as T, headers: responseHeaders };
    }

    try {
      return { status: response.status, data: JSON.parse(text) as T, headers: responseHeaders };
    } catch {
      return { status: response.status, data: truncate(text) as T, headers: responseHeaders };
    }
  }

  private async fetchSameOrigin(url: URL, init: RequestInit): Promise<Response> {
    let current = url;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      const response = await fetch(current, {
        ...init,
        redirect: "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          throw new Error(`Redirect ${response.status} from ${current.pathname} had no Location header.`);
        }
        current = resolveSameOriginRedirect(this.apiPrefix, current, location);
        continue;
      }
      return response;
    }
    throw new Error("Too many redirects.");
  }
}

export function normalizeApiPath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) throw new Error("API path is required.");
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) || trimmed.includes("://")) {
    throw new Error("Path must be relative to /api/v1, not an absolute URL.");
  }
  if (trimmed.includes("\\") || trimmed.split("/").includes("..")) {
    throw new Error("Path must not contain '..' or backslashes.");
  }
  let p = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  p = p.replace(/^\/api\/v1(?=\/|$)/, "");
  if (!p.startsWith("/")) p = `/${p}`;
  return p;
}

export function encodePathParam(name: string, value: string): string {
  if (name === "filepath" || name === "archive" || name === "ref" || name === "basehead") {
    return value
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
  }
  return encodeURIComponent(value);
}

export function truncate(value: string, max = MAX_BODY_CHARS): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n… truncated ${value.length - max} characters`;
}

export function jsonResult(data: unknown): string {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 2);
  return truncate(text);
}
