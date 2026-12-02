import { CREDITS_PER_CHAR } from "./constants";

export const estimateCredits = (chars: number): number => Math.ceil(chars * CREDITS_PER_CHAR);

export const canAutoChain = (remaining: number, cost: number, threshold: number): boolean =>
  remaining - cost >= threshold;
