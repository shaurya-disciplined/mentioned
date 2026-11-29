import { describe, expect, it } from "vitest";
import { dayInputValue, dayLabel, timeValue } from "./format";

describe("local dates", () => {
  it("keeps the local calendar day and does not show a raw ISO string", () => {
    const local = new Date(2026, 10, 29, 0, 30);
    const iso = local.toISOString();
    expect(dayInputValue(iso)).toBe("2026-11-29");
    expect(dayInputValue(iso)).toBe(
      `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`,
    );
    const utcDay = iso.slice(0, 10);
    if (utcDay !== "2026-11-29") expect(dayInputValue(iso)).not.toBe(utcDay);
    expect(dayLabel("2026-11-29")).toBe(
      new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(2026, 10, 29)),
    );
    expect(dayLabel("2026-11-29")).not.toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(dayLabel(iso)).not.toBe(iso);
    expect(timeValue("2026-11-29")).toBe(new Date(2026, 10, 29).getTime());
  });
});
