import { describe, it, expect } from "vitest";
import { pageOfChar } from "@/lib/text/pages";

describe("pageOfChar", () => {
  it("binary searches page starts", () => {
    const p = [0, 100, 250];
    expect(pageOfChar(p, 0)).toBe(0);
    expect(pageOfChar(p, 99)).toBe(0);
    expect(pageOfChar(p, 100)).toBe(1);
    expect(pageOfChar(p, 9999)).toBe(2);
  });
});
