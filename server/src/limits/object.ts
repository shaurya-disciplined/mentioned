import { emptyLedger, type IpScope, reserveOn, settleOn, takeOn, type Ledger } from "./ledger";

type DurableState = {
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
  storage: {
    get<T>(key: string): Promise<T | undefined>;
    put<T>(key: string, value: T): Promise<void>;
  };
};

type Action =
  | { action: "probe" }
  | { action: "take"; ip: string; limit: number; now: number }
  | { action: "reserve"; usd: number; budgetUsd: number; now: number; scope?: IpScope }
  | { action: "settle"; id: string; usd: number; now: number };

function isAction(value: unknown): value is Action {
  if (!value || typeof value !== "object") return false;
  const action = (value as { action?: unknown }).action;
  return action === "probe" || action === "take" || action === "reserve" || action === "settle";
}

export class Limits {
  #state: DurableState;

  constructor(state: DurableState) {
    this.#state = state;
  }

  async fetch(request: Request): Promise<Response> {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return Response.json({ ok: false, unreadable: true }, { status: 500 });
    }
    if (!isAction(body)) return Response.json({ ok: false, unreadable: true }, { status: 500 });
    try {
      const result = await this.#state.blockConcurrencyWhile(() => this.#handle(body));
      return Response.json(result);
    } catch {
      return Response.json({ ok: false, unreadable: true }, { status: 500 });
    }
  }

  async #handle(action: Action): Promise<unknown> {
    if (action.action === "probe") {
      await this.#state.storage.get("ledger");
      return { ok: true };
    }
    const stored = await this.#state.storage.get<Ledger>("ledger");
    const ledger = stored ?? emptyLedger(action.now);
    if (action.action === "take") {
      const next = takeOn(ledger, action.ip, action.limit, action.now);
      await this.#state.storage.put("ledger", next.ledger);
      return next.result;
    }
    if (action.action === "reserve") {
      const next = reserveOn(ledger, action.usd, action.budgetUsd, action.now, action.scope);
      await this.#state.storage.put("ledger", next.ledger);
      return next.result;
    }
    const next = settleOn(ledger, action.id, action.usd, action.now);
    await this.#state.storage.put("ledger", next);
    return { ok: true };
  }
}

type DurableId = { toString(): string };

export type LimitsNamespace = {
  idFromName(name: string): DurableId;
  get(id: DurableId): { fetch(input: string, init?: RequestInit): Promise<Response> };
};

export function createDurableLimits(namespace: LimitsNamespace | undefined): import("./store").LimitStore {
  const stub = () => {
    if (!namespace) return undefined;
    return namespace.get(namespace.idFromName("global"));
  };
  const post = async (action: Action): Promise<unknown> => {
    const binding = stub();
    if (!binding) return { ok: false, unreadable: true };
    const response = await binding.fetch("https://limits.internal/", {
      method: "POST",
      body: JSON.stringify(action),
    });
    if (!response.ok) return { ok: false, unreadable: true };
    return response.json();
  };
  return {
    async probe() {
      const result = await post({ action: "probe" });
      return Boolean(result && typeof result === "object" && "ok" in result && result.ok === true);
    },
    async take(ip, limit, now) {
      const result = await post({ action: "take", ip, limit, now });
      if (!result || typeof result !== "object" || !("ok" in result)) return { ok: false, unreadable: true };
      return result as Awaited<ReturnType<import("./store").LimitStore["take"]>>;
    },
    async reserve(usd, budgetUsd, now, scope) {
      const result = await post({ action: "reserve", usd, budgetUsd, now, ...(scope ? { scope } : {}) });
      if (!result || typeof result !== "object" || !("ok" in result)) return { ok: false, unreadable: true };
      return result as Awaited<ReturnType<import("./store").LimitStore["reserve"]>>;
    },
    async settle(id, usd, now) {
      const result = await post({ action: "settle", id, usd, now });
      if (!result || typeof result !== "object" || !("ok" in result) || result.ok !== true) {
        throw new Error("unreadable");
      }
    },
  };
}
