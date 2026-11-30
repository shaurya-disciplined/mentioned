type Fetcher = {
  fetch: (input: Request | string, init?: RequestInit) => Promise<Response>;
};

type PagesEnv = {
  API?: Fetcher;
  HOSTED_API_URL?: string;
};

type PagesContext = {
  request: Request;
  env: PagesEnv;
};

const PAGES_HOST = "mentioned-web.pages.dev";

const BUSY_BODY = JSON.stringify({
  error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
});

const INVALID_BODY = JSON.stringify({
  error: { code: "invalid_request", message: "That request is not valid." },
});

function parseOrigin(raw: string | undefined): URL | null {
  const value = raw?.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  if (url.protocol === "https:") return url;
  if (url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return url;
  return null;
}

function parseExactOrigin(raw: string): URL | null {
  const value = raw.trim();
  if (!value || value.toLowerCase() === "null" || value.endsWith("/")) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username !== "" || url.password !== "") return null;
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return null;
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url;
}

function isPagesHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === PAGES_HOST || host.endsWith(`.${PAGES_HOST}`);
}

function isAllowedOrigin(request: Request): boolean {
  const rawOrigin = request.headers.get("origin");
  if (rawOrigin === null) return true;
  const origin = parseExactOrigin(rawOrigin);
  if (!origin) return false;
  if (isPagesHost(origin.hostname)) {
    return origin.protocol === "https:" && origin.port === "";
  }
  let requestOrigin: string;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    return false;
  }
  return origin.origin === requestOrigin;
}

function errorResponse(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

function busyResponse(): Response {
  return errorResponse(503, BUSY_BODY);
}

export async function onRequest(context: PagesContext): Promise<Response> {
  if (!isAllowedOrigin(context.request)) {
    return errorResponse(403, INVALID_BODY);
  }
  const base = parseOrigin(context.env.HOSTED_API_URL);
  if (!base && context.env.API) {
    return context.env.API.fetch(context.request);
  }
  if (!base) {
    return busyResponse();
  }
  const incoming = new URL(context.request.url);
  const target = new URL(`${incoming.pathname}${incoming.search}`, base.origin);
  const headers = new Headers(context.request.headers);
  headers.delete("host");
  const init: RequestInit = {
    method: context.request.method,
    headers,
    redirect: "manual",
  };
  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    init.body = context.request.body;
  }
  try {
    return await fetch(target.toString(), init);
  } catch {
    return busyResponse();
  }
}
