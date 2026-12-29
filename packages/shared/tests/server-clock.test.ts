import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOCK_RETRY_MS, CLOCK_SAMPLE_TIMEOUT_MS, clockSample, createClockSampler, privateTimeLeft, secondsLeft, type ClockSample } from "../src/index.js";

type Reply = (error: Error | null, serverNow: number) => void;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("the server's time on a device", () => {
  it("splits the round trip, and refuses a reply that took too long", () => {
    expect(clockSample(50_000, 1_000, 1_200)).toEqual({ offset: 48_900, latestOffset: 49_000 });
    expect(clockSample(50_000, 0, CLOCK_SAMPLE_TIMEOUT_MS)).toEqual({ offset: 48_500, latestOffset: 50_000 });
    expect(clockSample(50_000, 0, CLOCK_SAMPLE_TIMEOUT_MS + 1)).toBeNull();
  });

  it.each([
    ["no time", undefined, 0, 10], ["NaN", NaN, 0, 10], ["infinity", Infinity, 0, 10], ["text", "50000", 0, 10],
    ["a negative round trip", 50_000, 10, 9], ["an unknown round trip", 50_000, 0, NaN], ["an endless round trip", 50_000, 0, Infinity],
  ])("refuses %s", (_name, serverNow, sentAt, receivedAt) => {
    expect(clockSample(serverNow as number, sentAt, receivedAt)).toBeNull();
  });

  it("never keeps a private view open past the server's deadline, however uneven the way out and back", () => {
    const trueOffset = 1_000_000;
    const deadline = 1_030_000;
    const serverDeadline = deadline - trueOffset; // On this device's performance.now().
    for (const [out, back] of [[20, 200], [200, 20], [0, 1_700], [1_700, 0], [5, 5]] as const) {
      const clock = clockSample(trueOffset + 1_000 + out, 1_000, 1_000 + out + back)!;
      const closesAt = performance.now() + privateTimeLeft(deadline, clock)!;
      expect(closesAt).toBe(serverDeadline - out);
    }
  });

  it("counts elapsed time only, whatever happens to the wall clock", () => {
    const offset = 1_000_000 - performance.now();
    const deadline = 1_030_000;
    for (const skew of [-45_000, 45_000]) {
      vi.setSystemTime(Date.now() + skew);
      expect(secondsLeft(deadline, offset)).toBe(30);
    }
    vi.advanceTimersByTime(29_999);
    expect(secondsLeft(deadline, offset)).toBe(1);
    vi.advanceTimersByTime(1);
    vi.setSystemTime(0);
    expect(secondsLeft(deadline, offset)).toBe(0);
  });

  it("is unknown, not expired, without a sample or a deadline", () => {
    expect(secondsLeft(1, null)).toBeNull();
    expect(secondsLeft(undefined, 0)).toBeNull();
    expect(privateTimeLeft(1, null)).toBeNull();
    expect(privateTimeLeft(undefined, { offset: 0, latestOffset: 0 })).toBeNull();
  });
});

describe("the clock sampler", () => {
  const start = () => {
    const asked: Reply[] = [];
    const offsets: (number | null)[] = [];
    const onSample = (clock: ClockSample | null) => offsets.push(clock && clock.offset);
    return { asked, offsets, ...createClockSampler((reply) => asked.push(reply), onSample) };
  };

  it("forgets the old sample at once and ignores its late reply", () => {
    const clock = start();
    clock.sample();
    clock.sample();
    clock.asked[1]!(null, 9_000);
    clock.asked[0]!(null, 1_000);
    expect(clock.offsets).toEqual([null, null, 9_000 - performance.now()]);
    clock.sample();
    expect(clock.offsets.at(-1)).toBeNull();
  });

  it("ignores a reply, or an error, from a lost connection", () => {
    const clock = start();
    clock.sample();
    clock.clear();
    clock.asked[0]!(null, 1_000);
    clock.asked[0]!(new Error("disconnected"), 0);
    expect(clock.offsets).toEqual([null, null]);
    expect(clock.asked).toHaveLength(1);
  });

  it("asks again after a timeout or a slow reply, and stops once it has a sample", () => {
    const clock = start();
    clock.sample();
    clock.asked[0]!(new Error("timeout"), 0);
    vi.advanceTimersByTime(CLOCK_RETRY_MS);
    vi.advanceTimersByTime(CLOCK_SAMPLE_TIMEOUT_MS + 1);
    clock.asked[1]!(null, 1_000);
    vi.advanceTimersByTime(CLOCK_RETRY_MS);
    expect(clock.asked).toHaveLength(3);
    clock.asked[2]!(null, 5_000);
    expect(clock.offsets.at(-1)).toBe(5_000 - performance.now());
    vi.advanceTimersByTime(600_000);
    expect(clock.asked).toHaveLength(3);
  });

  it("asks once per pause while the replies are unusable, and leaves the time unknown", () => {
    const clock = start();
    clock.sample();
    for (let count = 1; count <= 5; count += 1) {
      clock.asked.at(-1)!(null, NaN);
      clock.asked.at(-1)!(null, NaN);
      vi.advanceTimersByTime(CLOCK_RETRY_MS - 1);
      expect(clock.asked).toHaveLength(count);
      vi.advanceTimersByTime(1);
      expect(clock.asked).toHaveLength(count + 1);
    }
    expect(clock.offsets.every((offset) => offset === null)).toBe(true);
  });

  it("drops a waiting retry when the connection is lost or a new question is asked", () => {
    const clock = start();
    clock.sample();
    clock.asked[0]!(null, NaN);
    clock.clear();
    vi.advanceTimersByTime(600_000);
    expect(clock.asked).toHaveLength(1);
    clock.sample();
    clock.asked[1]!(null, NaN);
    clock.sample();
    vi.advanceTimersByTime(600_000);
    expect(clock.asked).toHaveLength(3);
  });
});
