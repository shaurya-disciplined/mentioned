import {
  emptyLedger,
  reserveOn,
  settleOn,
  takeOn,
  type IpScope,
  type Ledger,
  type ReserveOutcome,
  type TakeOutcome,
} from "./ledger";

export type LimitStore = {
  probe(): Promise<boolean>;
  take(ip: string, limit: number, now: number): Promise<TakeOutcome | { ok: false; unreadable: true }>;
  reserve(usd: number, budgetUsd: number, now: number, scope?: IpScope): Promise<ReserveOutcome | { ok: false; unreadable: true }>;
  settle(id: string, usd: number, now: number): Promise<void>;
};

export function createMemoryLimits(now = Date.now()): LimitStore {
  let ledger: Ledger = emptyLedger(now);
  let chain: Promise<void> = Promise.resolve();
  const lock = <T>(fn: () => T): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  return {
    probe() {
      return Promise.resolve(true);
    },
    take(ip, limit, at) {
      return lock(() => {
        const next = takeOn(ledger, ip, limit, at);
        ledger = next.ledger;
        return next.result;
      });
    },
    reserve(usd, budgetUsd, at, scope) {
      return lock(() => {
        const next = reserveOn(ledger, usd, budgetUsd, at, scope);
        ledger = next.ledger;
        return next.result;
      });
    },
    settle(id, usd, at) {
      return lock(() => {
        ledger = settleOn(ledger, id, usd, at);
      });
    },
  };
}

export function createClosedLimits(): LimitStore {
  return {
    probe() {
      return Promise.resolve(false);
    },
    take() {
      return Promise.resolve({ ok: false, unreadable: true });
    },
    reserve() {
      return Promise.resolve({ ok: false, unreadable: true });
    },
    settle() {
      return Promise.resolve();
    },
  };
}
