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

const BUSY_BODY = JSON.stringify({
  error: { code: "ai_busy", message: "AI is busy. Try again in a moment." },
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

function busyResponse(): Response {
  return new Response(BUSY_BODY, {
    status: 503,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

export async function onRequest(context: PagesContext): Promise<Response> {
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
