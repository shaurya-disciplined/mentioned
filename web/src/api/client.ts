import {
  apiError,
  apiErrorEnvelopeSchema,
  ERROR_STATUS,
  parseTaskRequest,
  parseTaskResponse,
  tasks,
  type ApiError,
  type TaskName,
  type TaskRequestOf,
  type TaskResponseOf,
} from "@mentioned/core/contract";

/** Same-origin calls give up after this long and become `ai_busy`. */
export const API_TIMEOUT_MS = 90_000;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export type ApiCallInit = {
  signal?: AbortSignal;
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type ApiClient = {
  call<N extends TaskName>(
    name: N,
    body: TaskRequestOf<N>,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<N>>>;
  status(init?: ApiCallInit): Promise<ApiResult<TaskResponseOf<"status">>>;
  liveStt(
    body: TaskRequestOf<"liveStt">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"liveStt">>>;
  fullStt(
    body: TaskRequestOf<"fullStt">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"fullStt">>>;
  tellTurn(
    body: TaskRequestOf<"tellTurn">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"tellTurn">>>;
  medicineNormalise(
    body: TaskRequestOf<"medicineNormalise">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"medicineNormalise">>>;
  visitPrepare(
    body: TaskRequestOf<"visitPrepare">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"visitPrepare">>>;
  visitChecklist(
    body: TaskRequestOf<"visitChecklist">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"visitChecklist">>>;
  visitCatch(
    body: TaskRequestOf<"visitCatch">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"visitCatch">>>;
  visitAfter(
    body: TaskRequestOf<"visitAfter">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"visitAfter">>>;
  mindTurn(
    body: TaskRequestOf<"mindTurn">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"mindTurn">>>;
  mindPatterns(
    body: TaskRequestOf<"mindPatterns">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"mindPatterns">>>;
  therapyPrepare(
    body: TaskRequestOf<"therapyPrepare">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"therapyPrepare">>>;
  sessionCheck(
    body: TaskRequestOf<"sessionCheck">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"sessionCheck">>>;
  sessionAfter(
    body: TaskRequestOf<"sessionAfter">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"sessionAfter">>>;
  safetyScreen(
    body: TaskRequestOf<"safetyScreen">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"safetyScreen">>>;
  researchLookup(
    body: TaskRequestOf<"researchLookup">,
    init?: ApiCallInit,
  ): Promise<ApiResult<TaskResponseOf<"researchLookup">>>;
  voice(body: TaskRequestOf<"voice">, init?: ApiCallInit): Promise<ApiResult<TaskResponseOf<"voice">>>;
};

type ClientOptions = {
  fetch: FetchLike;
  timeoutMs: number;
};

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}

function errorFromStatus(status: number, body: unknown): ApiError {
  const parsed = apiErrorEnvelopeSchema.safeParse(body);
  if (parsed.success && ERROR_STATUS[parsed.data.error.code] === status) {
    const wire = parsed.data.error;
    if (wire.code === "ai_busy") return apiError("ai_busy", wire.retryAfterSeconds);
    return apiError(wire.code);
  }
  if (status === ERROR_STATUS.too_large) return apiError("too_large");
  if (status === ERROR_STATUS.invalid_request) return apiError("invalid_request");
  return apiError("ai_busy");
}

function linkAbort(from: AbortSignal, to: AbortController): () => void {
  if (from.aborted) {
    to.abort();
    return () => undefined;
  }
  const onAbort = () => {
    to.abort();
  };
  from.addEventListener("abort", onAbort);
  return () => {
    from.removeEventListener("abort", onAbort);
  };
}

function startTimeout(timeoutMs: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  return {
    signal: controller.signal,
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

async function readJson(response: Response): Promise<unknown> {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return undefined;
  }
  if (text.length === 0) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

async function callTask<N extends TaskName>(
  options: ClientOptions,
  name: N,
  body: TaskRequestOf<N>,
  init?: ApiCallInit,
): Promise<ApiResult<TaskResponseOf<N>>> {
  const userSignal = init?.signal;
  if (userSignal?.aborted) throw abortError();

  const request = parseTaskRequest(name, body);
  if (!request.ok) return { ok: false, error: apiError(request.issue) };

  const task = tasks[name];
  const timeout = startTimeout(options.timeoutMs);
  const controller = new AbortController();
  const unlinkTimeout = linkAbort(timeout.signal, controller);
  const unlinkUser = userSignal ? linkAbort(userSignal, controller) : () => undefined;

  try {
    if (userSignal?.aborted) throw abortError();
    if (controller.signal.aborted) return { ok: false, error: apiError("ai_busy") };

    const headers: Record<string, string> = { accept: "application/json" };
    const requestInit: RequestInit = {
      method: task.method,
      headers,
      signal: controller.signal,
    };
    if (task.method !== "GET") {
      headers["content-type"] = "application/json";
      requestInit.body = JSON.stringify(request.data);
    }

    const response = await options.fetch(task.path, requestInit);
    if (userSignal?.aborted) throw abortError();
    const payload = await readJson(response);
    if (response.status === 200) {
      if (payload === undefined) return { ok: false, error: apiError("ai_busy") };
      const parsed = parseTaskResponse(name, request.data, payload);
      if (!parsed.ok) return { ok: false, error: apiError("ai_busy") };
      return { ok: true, data: parsed.data };
    }
    return { ok: false, error: errorFromStatus(response.status, payload) };
  } catch {
    if (userSignal?.aborted) throw abortError();
    return { ok: false, error: apiError("ai_busy") };
  } finally {
    unlinkTimeout();
    unlinkUser();
    timeout.cancel();
  }
}

const defaultFetch: FetchLike = (url, init) => fetch(url, init);

export function createApiClient(options?: { fetch?: FetchLike; timeoutMs?: number }): ApiClient {
  const resolved: ClientOptions = {
    fetch: options?.fetch ?? defaultFetch,
    timeoutMs: options?.timeoutMs ?? API_TIMEOUT_MS,
  };
  const send = <N extends TaskName>(name: N, body: TaskRequestOf<N>, init?: ApiCallInit) =>
    callTask(resolved, name, body, init);

  return {
    call: send,
    status: (init) => send("status", undefined, init),
    liveStt: (body, init) => send("liveStt", body, init),
    fullStt: (body, init) => send("fullStt", body, init),
    tellTurn: (body, init) => send("tellTurn", body, init),
    medicineNormalise: (body, init) => send("medicineNormalise", body, init),
    visitPrepare: (body, init) => send("visitPrepare", body, init),
    visitChecklist: (body, init) => send("visitChecklist", body, init),
    visitCatch: (body, init) => send("visitCatch", body, init),
    visitAfter: (body, init) => send("visitAfter", body, init),
    mindTurn: (body, init) => send("mindTurn", body, init),
    mindPatterns: (body, init) => send("mindPatterns", body, init),
    therapyPrepare: (body, init) => send("therapyPrepare", body, init),
    sessionCheck: (body, init) => send("sessionCheck", body, init),
    sessionAfter: (body, init) => send("sessionAfter", body, init),
    safetyScreen: (body, init) => send("safetyScreen", body, init),
    researchLookup: (body, init) => send("researchLookup", body, init),
    voice: (body, init) => send("voice", body, init),
  };
}
