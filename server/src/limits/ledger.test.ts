import { describe, expect, it } from "vitest";
import { reserveOn, settleOn, takeOn, emptyLedger, SHARED_IP_KEY, type Ledger } from "./ledger";
import { createMemoryLimits } from "./store";

describe("spend ledger", () => {
  it("stops a second parallel reservation from crossing the cap", async () => {
    const limits = createMemoryLimits(Date.UTC(2026, 10, 29, 12));
    const now = Date.UTC(2026, 10, 29, 12);
    const [first, second] = await Promise.all([
      limits.reserve(0.000002, 0.000002, now),
      limits.reserve(0.000002, 0.000002, now),
    ]);
    const ok = [first, second].filter((item) => item.ok);
    expect(ok).toHaveLength(1);
    const denied = [first, second].find((item) => !item.ok);
    expect(denied && "retryAfterSeconds" in denied && denied.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("releases a reservation on settle and resets after the UTC day", () => {
    const now = Date.UTC(2026, 10, 29, 12);
    const reserved = reserveOn(emptyLedger(now), 0.5, 1, now);
    expect(reserved.result.ok).toBe(true);
    if (!reserved.result.ok) return;
    const settled = settleOn(reserved.ledger, reserved.result.id, 0.25, now);
    expect(settled.reserved).toBe(0);
    expect(settled.spent).toBe(250_000);
    const nextDay = settleOn(reserved.ledger, reserved.result.id, 0.25, now + 86_400_000);
    expect(nextDay.spent).toBe(0);
    expect(nextDay.reserved).toBe(0);
  });

  it("returns retryAfterSeconds when one address is over the window", () => {
    let ledger = emptyLedger(1_000);
    for (let index = 0; index < 2; index += 1) {
      const next = takeOn(ledger, "203.0.113.10", 2, 1_000 + index);
      ledger = next.ledger;
      expect(next.result.ok).toBe(true);
    }
    const blocked = takeOn(ledger, "203.0.113.10", 2, 1_500);
    expect(blocked.result.ok).toBe(false);
    if (blocked.result.ok) return;
    expect(blocked.result.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(takeOn(blocked.ledger, "203.0.113.11", 2, 1_500).result.ok).toBe(true);
  });

  describe("per-IP daily cap", () => {
    const now = Date.UTC(2026, 10, 29, 12);
    const scope = (ip: string | null, budgetUsd = 0.1) => ({ ip, budgetUsd });

    it("caps one IP while another IP still succeeds", async () => {
      const limits = createMemoryLimits(now);
      expect((await limits.reserve(0.06, 1, now, scope("203.0.113.1"))).ok).toBe(true);
      const blocked = await limits.reserve(0.06, 1, now, scope("203.0.113.1"));
      expect(blocked.ok).toBe(false);
      if (!blocked.ok && "retryAfterSeconds" in blocked) {
        expect(blocked.retryAfterSeconds).toBe(12 * 3600);
      }
      expect((await limits.reserve(0.06, 1, now, scope("203.0.113.2"))).ok).toBe(true);
    });

    it("does not reserve against the global total when the IP is refused", () => {
      const first = reserveOn(emptyLedger(now), 0.09, 1, now, scope("a"));
      const refused = reserveOn(first.ledger, 0.05, 1, now, scope("a"));
      expect(refused.result.ok).toBe(false);
      expect(refused.ledger.reserved).toBe(90_000);
      expect(refused.ledger.seq).toBe(1);
    });

    it("still enforces the global cap for an IP under its own cap", () => {
      const first = reserveOn(emptyLedger(now), 0.08, 0.1, now, scope("a", 0.1));
      expect(first.result.ok).toBe(true);
      expect(reserveOn(first.ledger, 0.05, 0.1, now, scope("b", 0.1)).result.ok).toBe(false);
    });

    it("settle moves both totals and frees the unused part of the reservation", () => {
      const reserved = reserveOn(emptyLedger(now), 0.08, 1, now, scope("a"));
      if (!reserved.result.ok) throw new Error("reserve failed");
      expect(reserved.ledger.ips?.a).toEqual({ spent: 0, reserved: 80_000 });
      const settled = settleOn(reserved.ledger, reserved.result.id, 0.02, now);
      expect(settled.spent).toBe(20_000);
      expect(settled.reserved).toBe(0);
      expect(settled.ips?.a).toEqual({ spent: 20_000, reserved: 0 });
      expect(settled.reservationIps).toEqual({});
      // 0.08 of headroom is back for this IP (0.1 cap - 0.02 spent).
      expect(reserveOn(settled, 0.08, 1, now, scope("a")).result.ok).toBe(true);
      expect(reserveOn(settled, 0.09, 1, now, scope("a")).result.ok).toBe(false);
    });

    it("a refund (settle at zero) gives the IP its whole share back", () => {
      const reserved = reserveOn(emptyLedger(now), 0.1, 1, now, scope("a"));
      if (!reserved.result.ok) throw new Error("reserve failed");
      const refunded = settleOn(reserved.ledger, reserved.result.id, 0, now);
      expect(refunded.ips?.a).toEqual({ spent: 0, reserved: 0 });
      expect(reserveOn(refunded, 0.1, 1, now, scope("a")).result.ok).toBe(true);
    });

    it("resets at UTC midnight", () => {
      const spent = reserveOn(emptyLedger(now), 0.1, 1, now, scope("a"));
      expect(reserveOn(spent.ledger, 0.01, 1, now, scope("a")).result.ok).toBe(false);
      const tomorrow = now + 86_400_000;
      const again = reserveOn(spent.ledger, 0.01, 1, tomorrow, scope("a"));
      expect(again.result.ok).toBe(true);
      expect(again.ledger.ips?.a).toEqual({ spent: 0, reserved: 10_000 });
    });

    it("counts every unknown IP under one shared bucket", () => {
      const first = reserveOn(emptyLedger(now), 0.07, 1, now, scope(null));
      expect(first.ledger.ips?.[SHARED_IP_KEY]?.reserved).toBe(70_000);
      expect(reserveOn(first.ledger, 0.07, 1, now, scope(null)).result.ok).toBe(false);
      expect(reserveOn(first.ledger, 0.07, 1, now, scope("a")).result.ok).toBe(true);
    });

    it("an IP cap of zero refuses that IP, and no scope means no IP cap", () => {
      expect(reserveOn(emptyLedger(now), 0.01, 1, now, scope("a", 0)).result.ok).toBe(false);
      expect(reserveOn(emptyLedger(now), 0.5, 1, now).result.ok).toBe(true);
    });

    it("keeps the per-IP map bounded and never drops an open reservation", () => {
      let ledger: Ledger = emptyLedger(now);
      for (let index = 0; index < 1_100; index += 1) {
        const next = reserveOn(ledger, 0.000001, 1_000, now, scope(`10.0.${index >> 8}.${index & 255}`, 1));
        expect(next.result.ok).toBe(true);
        ledger = next.ledger;
        if (next.result.ok && index % 2 === 0) ledger = settleOn(ledger, next.result.id, 0.000001, now);
      }
      expect(Object.keys(ledger.ips ?? {}).length).toBeLessThanOrEqual(1_000);
      // Every open reservation still points at a bucket that holds it.
      for (const key of Object.values(ledger.reservationIps ?? {})) expect(ledger.ips?.[key]).toBeDefined();
    }, 60_000);

    it("loads a ledger saved before the per-IP cap existed", () => {
      const old = { ...emptyLedger(now), spent: 5, reserved: 0 } as Ledger;
      delete old.ips;
      delete old.reservationIps;
      const next = reserveOn(old, 0.01, 1, now, scope("a"));
      expect(next.result.ok).toBe(true);
      if (!next.result.ok) return;
      expect(settleOn(next.ledger, next.result.id, 0.01, now).ips?.a?.spent).toBe(10_000);
    });
  });
});
