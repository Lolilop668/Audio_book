import { describe, it, expect } from "vitest";
import { canAutoChain, estimateCredits } from "@/lib/credits";

describe("credits", () => {
  it("estimateCredits rounds up at 0.5 credit per char", () => {
    expect(estimateCredits(4999)).toBe(2500);
    expect(estimateCredits(5000)).toBe(2500);
    expect(estimateCredits(0)).toBe(0);
  });
  it("canAutoChain keeps the threshold in reserve", () => {
    expect(canAutoChain(12500, 2500, 10000)).toBe(true);
    expect(canAutoChain(12499, 2500, 10000)).toBe(false);
  });
});
