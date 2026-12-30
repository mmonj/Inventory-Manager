// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useIsSnapshotStale } from "./useIsSnapshotStale";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const OPENED_AT_MS = new Date("2026-12-30T14:00:00Z").getTime();

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(OPENED_AT_MS);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function pass(durationMs: number) {
  act(() => {
    vi.advanceTimersByTime(durationMs);
  });
}

describe("useIsSnapshotStale", () => {
  it("turns stale at 3 hours without any other render", () => {
    const { result } = renderHook(() => useIsSnapshotStale(OPENED_AT_MS));

    pass(3 * HOUR_MS - MINUTE_MS);
    expect(result.current).toBe(false);

    pass(MINUTE_MS);
    expect(result.current).toBe(true);
  });

  it("is stale from the start for a snapshot that is already old", () => {
    const { result } = renderHook(() => useIsSnapshotStale(OPENED_AT_MS - 4 * HOUR_MS));

    expect(result.current).toBe(true);
  });

  it("notices on return to the page when the phone suspended the timer", () => {
    const { result } = renderHook(() => useIsSnapshotStale(OPENED_AT_MS));

    // Moves the clock without firing timers, as a locked phone does
    vi.setSystemTime(OPENED_AT_MS + 5 * HOUR_MS);
    expect(result.current).toBe(false);
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(result.current).toBe(true);
  });

  it("starts over with a refreshed snapshot", () => {
    const { result, rerender } = renderHook((takenAtMs: number) => useIsSnapshotStale(takenAtMs), {
      initialProps: OPENED_AT_MS,
    });
    pass(3 * HOUR_MS);
    expect(result.current).toBe(true);

    rerender(OPENED_AT_MS + 3 * HOUR_MS);
    expect(result.current).toBe(false);

    pass(3 * HOUR_MS);
    expect(result.current).toBe(true);
  });
});
