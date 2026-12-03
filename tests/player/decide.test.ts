import { describe, expect, it } from "vitest";
import { decideOnEnded, isLiveEvent, shouldAdoptServerProgress, shouldAutoChain, sleepDeadline, sleepDue } from "@/lib/player/decide";
import type { PlayerSegment } from "@/lib/player/timeline";

const seg = (id: number, chapterId: number, status: PlayerSegment["status"] = "ready"): PlayerSegment =>
  ({ id, chapterId, idx: id, start: 0, end: 10, status, duration: 5, error: null });

describe("isLiveEvent", () => {
  it("ignores the muted silent clip and a stale src", () => {
    expect(isLiveEvent({ muted: false, dataset: { seg: "3" } }, { id: 3 })).toBe(true);
    expect(isLiveEvent({ muted: true, dataset: { seg: "3" } }, { id: 3 })).toBe(false);
    expect(isLiveEvent({ muted: false, dataset: {} }, { id: 3 })).toBe(false);
    expect(isLiveEvent({ muted: false, dataset: { seg: "2" } }, { id: 3 })).toBe(false);
    expect(isLiveEvent({ muted: false, dataset: { seg: "3" } }, null)).toBe(false);
  });
});

describe("shouldAutoChain", () => {
  const base = { paused: false, time: 60, duration: 100, alreadyRequested: false, next: seg(2, 1, "none") };
  it("fires at 50 % while playing", () => expect(shouldAutoChain(base)).toBe(true));
  it("not before 50 %", () => expect(shouldAutoChain({ ...base, time: 49 })).toBe(false));
  it("not when paused (seek or restored position)", () => expect(shouldAutoChain({ ...base, paused: true })).toBe(false));
  it("not twice, not without duration, not if next is not 'none'", () => {
    expect(shouldAutoChain({ ...base, alreadyRequested: true })).toBe(false);
    expect(shouldAutoChain({ ...base, duration: 0 })).toBe(false);
    expect(shouldAutoChain({ ...base, next: seg(2, 1, "generating") })).toBe(false);
    expect(shouldAutoChain({ ...base, next: null })).toBe(false);
  });
});

describe("decideOnEnded", () => {
  it("ends at the last segment", () => expect(decideOnEnded({ current: seg(1, 1), next: null, stopAtChapterEnd: false })).toEqual({ kind: "end" }));
  it("swaps to a ready next", () => expect(decideOnEnded({ current: seg(1, 1), next: seg(2, 1), stopAtChapterEnd: false })).toEqual({ kind: "swap" }));
  it("sleep timer stops only at a chapter boundary", () => {
    expect(decideOnEnded({ current: seg(1, 1), next: seg(2, 1), stopAtChapterEnd: true })).toEqual({ kind: "swap" });
    expect(decideOnEnded({ current: seg(1, 1), next: seg(2, 2), stopAtChapterEnd: true })).toEqual({ kind: "stop-chapter" });
  });
  it("waits for a next that is not ready, asking for it only when nothing is running", () => {
    expect(decideOnEnded({ current: seg(1, 1), next: seg(2, 1, "none"), stopAtChapterEnd: false })).toEqual({ kind: "wait", generate: true });
    expect(decideOnEnded({ current: seg(1, 1), next: seg(2, 1, "generating"), stopAtChapterEnd: false })).toEqual({ kind: "wait", generate: false });
  });
});

describe("sleep timer", () => {
  it("computes a deadline for minute options only", () => {
    expect(sleepDeadline("15", 1000)).toBe(1000 + 15 * 60_000);
    expect(sleepDeadline("off", 1000)).toBeNull();
    expect(sleepDeadline("chapter", 1000)).toBeNull();
  });
  it("is due at or after the deadline (checked from tick when setTimeout is throttled)", () => {
    expect(sleepDue(null, 5)).toBe(false);
    expect(sleepDue(100, 99)).toBe(false);
    expect(sleepDue(100, 100)).toBe(true);
  });
});

describe("shouldAdoptServerProgress", () => {
  const local = { segmentId: 1, position: 10 };
  it("adopts another device's newer, different position", () => {
    expect(shouldAdoptServerProgress({ local, server: { segmentId: 2, position: 0, updatedAt: "b" }, knownStamp: "a" })).toBe(true);
    expect(shouldAdoptServerProgress({ local, server: { segmentId: 1, position: 40, updatedAt: "b" }, knownStamp: "a" })).toBe(true);
  });
  it("ignores our own write and tiny differences", () => {
    expect(shouldAdoptServerProgress({ local, server: { segmentId: 2, position: 0, updatedAt: "a" }, knownStamp: "a" })).toBe(false);
    expect(shouldAdoptServerProgress({ local, server: { segmentId: 1, position: 11, updatedAt: "b" }, knownStamp: "a" })).toBe(false);
    expect(shouldAdoptServerProgress({ local, server: null, knownStamp: "a" })).toBe(false);
  });
});
