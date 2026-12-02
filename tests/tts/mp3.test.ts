import { describe, it, expect } from "vitest";
import { mp3Duration } from "@/lib/tts/mp3";

describe("mp3Duration", () => {
  it("walks frames after an ID3 tag", () => {
    const id3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
    const frame = new Uint8Array(208);
    frame.set([0xff, 0xfb, 0x50, 0xc4]);
    const buf = new Uint8Array(10 + 208 * 100);
    buf.set(id3);
    for (let i = 0; i < 100; i++) buf.set(frame, 10 + i * 208);
    expect(Math.abs(mp3Duration(buf) - (100 * 1152) / 44100)).toBeLessThan(1e-6);
  });
});
