import { describe, expect, it } from "vitest";
import { computeStreak, localDay } from "@/lib/stats";

const d = (day: string, seconds: number) => ({ day, seconds });

describe("computeStreak", () => {
  it("counts consecutive days ending today", () => {
    expect(computeStreak([d("2026-12-01", 60), d("2026-12-02", 100), d("2026-12-03", 70)], "2026-12-03")).toBe(3);
  });
  it("ends yesterday if today < 60 s", () => {
    expect(computeStreak([d("2026-12-01", 60), d("2026-12-02", 100), d("2026-12-03", 10)], "2026-12-03")).toBe(2);
  });
  it("stops at a gap", () => {
    expect(computeStreak([d("2026-11-29", 90), d("2026-12-01", 60), d("2026-12-02", 100), d("2026-12-03", 70)], "2026-12-03")).toBe(3);
  });
  it("is 0 with nothing", () => {
    expect(computeStreak([], "2026-12-03")).toBe(0);
  });
  it("localDay formats local date", () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
