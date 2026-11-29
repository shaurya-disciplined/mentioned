export class UpstreamError extends Error {
  readonly status: number | null;
  readonly inTokens: number;
  readonly outTokens: number;
  readonly costUsd: number | undefined;

  constructor(status: number | null, usage?: { inTokens?: number; outTokens?: number; costUsd?: number }) {
    super("upstream");
    this.name = "UpstreamError";
    this.status = status;
    this.inTokens = usage?.inTokens ?? 0;
    this.outTokens = usage?.outTokens ?? 0;
    this.costUsd = usage?.costUsd;
  }
}

export type CompleteArgs = {
  baseUrl: string;
  apiKey: string;
  model: string;
  system: string;
  user: string;
  audio?: { data: string; format: "wav" | "mp3" };
  maxTokens: number;
  signal: AbortSignal;
  fetchImpl: typeof fetch;
};

export type Completion = {
  text: string;
  inTokens: number;
  outTokens: number;
  costUsd?: number;
  truncated: boolean;
};

const RESPONSE_CAP = 2_000_000;

function numberAt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function usageOf(body: unknown): { inTokens: number; outTokens: number; costUsd?: number } {
  if (!body || typeof body !== "object") return { inTokens: 0, outTokens: 0 };
  const root = body as Record<string, unknown>;
  const usage = root.usage;
  const record = usage && typeof usage === "object" ? (usage as Record<string, unknown>) : {};
  const inTokens = numberAt(record.prompt_tokens) ?? numberAt(record.input_tokens) ?? 0;
  const outTokens = numberAt(record.completion_tokens) ?? numberAt(record.output_tokens) ?? 0;
  const costUsd =
    numberAt(record.cost) ?? numberAt(record.total_cost) ?? numberAt(root.cost) ?? numberAt(record.usd);
  return costUsd === undefined ? { inTokens, outTokens } : { inTokens, outTokens, costUsd };
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  let text = "";
  for (const part of content) {
    if (part && typeof part === "object" && "text" in part && typeof part.text === "string") text += part.text;
  }
  return text;
}

async function readLimited(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > RESPONSE_CAP) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function completeChat(args: CompleteArgs): Promise<Completion> {
  const content = args.audio
    ? [
        { type: "text", text: args.user },
        { type: "input_audio", input_audio: { data: args.audio.data, format: args.audio.format } },
      ]
    : args.user;
  let response: Response;
  try {
    response = await args.fetchImpl(`${args.baseUrl}/chat/completions`, {
      method: "POST",
      redirect: "manual",
      signal: args.signal,
      headers: {
        authorization: `Bearer ${args.apiKey}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        model: args.model,
        messages: [
          { role: "system", content: args.system },
          { role: "user", content },
        ],
        max_tokens: args.maxTokens,
        ...(args.model.startsWith("anthropic/") ? {} : { response_format: { type: "json_object" } }),
      }),
    });
  } catch {
    throw new UpstreamError(null);
  }
  if (response.status >= 300 && response.status < 400) throw new UpstreamError(response.status);
  const raw = await readLimited(response);
  if (raw === null) throw new UpstreamError(response.status);
  let body: unknown;
  try {
    body = raw.length === 0 ? {} : (JSON.parse(raw) as unknown);
  } catch {
    throw new UpstreamError(response.status);
  }
  const usage = usageOf(body);
  if (!response.ok) throw new UpstreamError(response.status, usage);
  if (!body || typeof body !== "object") throw new UpstreamError(response.status, usage);
  const choice = (body as { choices?: unknown }).choices;
  const first = Array.isArray(choice) ? choice[0] : undefined;
  if (!first || typeof first !== "object") throw new UpstreamError(response.status, usage);
  const finish = (first as { finish_reason?: unknown }).finish_reason;
  const message = (first as { message?: { content?: unknown } }).message;
  const text = contentText(message?.content);
  const truncated = finish === "length" || finish === "max_tokens";
  return {
    text,
    inTokens: usage.inTokens,
    outTokens: usage.outTokens,
    ...(usage.costUsd !== undefined ? { costUsd: usage.costUsd } : {}),
    truncated,
  };
}
