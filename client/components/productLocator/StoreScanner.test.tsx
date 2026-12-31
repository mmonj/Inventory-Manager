// @vitest-environment jsdom
import React from "react";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { ToastHost } from "@client/components/ToastHost";
import { StoreScanner } from "@client/components/productLocator/StoreScanner";
import { installFakeCamera, setIsPageHidden } from "@client/util/testing/fakeBarcodeCamera";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const OPENED_AT_MS = new Date(2026, 11, 30, 14, 14).getTime();
const STALE_WARNING = "Saved locations are 3+ hours old";

vi.mock("barcode-detector/ponyfill", () => import("@client/util/testing/fakeBarcodeCamera"));

const fetchStub = vi.fn();

function replyWithSnapshot() {
  fetchStub.mockImplementation(() =>
    Promise.resolve(
      new Response(
        JSON.stringify({ snapshot: { taken_at_ms: Date.now(), products: [], planograms: [] } }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    )
  );
}

function loseSignal() {
  fetchStub.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
}

function renderStoreScanner() {
  const contextValue = {
    csrf_token: "test-csrf-token",
    STATIC_URL: "/static/",
  } as unknown as React.ContextType<typeof Context>;
  const store = { pk: 8, name: "Corner Store" };

  return render(
    <Context.Provider value={contextValue}>
      <StoreScanner
        store={store}
        openingSnapshot={{ taken_at_ms: OPENED_AT_MS, products: [], planograms: [] }}
      />
      <ToastHost />
    </Context.Provider>
  );
}

function passTime(durationMs: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(durationMs);
  });
}

function getRefreshIcon() {
  return screen.getByRole("button", { name: /^Refresh saved locations/ });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(OPENED_AT_MS);
  // Untapped, so the camera stays off
  installFakeCamera({ isPageTapped: false });
  vi.stubGlobal("fetch", fetchStub);
  vi.stubGlobal(
    "Audio",
    class {
      play = () => Promise.resolve();
      load = () => {};
    }
  );
  replyWithSnapshot();
});

afterEach(async () => {
  // Lets toasts expire, since they outlive the component
  await passTime(10_000);
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

describe("StoreScanner's automatic refresh", () => {
  it("refreshes silently once the snapshot is 3 hours old, and again 3 hours later", async () => {
    renderStoreScanner();
    await passTime(3 * HOUR_MS - MINUTE_MS);
    expect(fetchStub).not.toHaveBeenCalled();

    await passTime(MINUTE_MS);
    expect(fetchStub).toHaveBeenCalledOnce();
    expect(screen.queryByText(STALE_WARNING)).toBeNull();
    expect(screen.queryByText("Locations refreshed.")).toBeNull();

    await passTime(3 * HOUR_MS);
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it("waits for the rep to return when the page is hidden", async () => {
    renderStoreScanner();
    await setIsPageHidden(true);
    await passTime(4 * HOUR_MS);
    expect(fetchStub).not.toHaveBeenCalled();

    await setIsPageHidden(false);
    await passTime(0);

    expect(fetchStub).toHaveBeenCalledOnce();
  });

  it("notices on return when the phone suspended the timer", async () => {
    renderStoreScanner();
    // Moves the clock without firing timers, as a locked phone does
    vi.setSystemTime(OPENED_AT_MS + 5 * HOUR_MS);
    await setIsPageHidden(false);
    await passTime(0);

    expect(fetchStub).toHaveBeenCalledOnce();
  });

  it("warns without an error when it fails, and retries once back online", async () => {
    loseSignal();
    renderStoreScanner();
    await passTime(3 * HOUR_MS);

    expect(screen.getByText(STALE_WARNING)).toBeTruthy();
    expect(screen.getByText("Locations saved at 2:14 PM")).toBeTruthy();
    expect(screen.queryByText("Couldn't refresh the saved locations.")).toBeNull();
    expect(screen.getAllByRole("button", { name: /Refresh/ })).toHaveLength(1);

    await passTime(30 * MINUTE_MS);
    expect(fetchStub).toHaveBeenCalledOnce();

    replyWithSnapshot();
    fireEvent(window, new Event("online"));
    await passTime(0);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(STALE_WARNING)).toBeNull();
    expect(getRefreshIcon()).toBeTruthy();
  });

  it("tries once more when back online during an attempt that then fails", async () => {
    let failFirstAttempt = (_error: Error): void => {};
    fetchStub.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          failFirstAttempt = reject;
        })
    );
    renderStoreScanner();
    await passTime(3 * HOUR_MS);
    fireEvent(window, new Event("online"));
    expect(fetchStub).toHaveBeenCalledOnce();

    failFirstAttempt(new TypeError("Failed to fetch"));
    await passTime(0);

    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(STALE_WARNING)).toBeNull();
  });

  it("still happens when the device's clock was set back while the page was open", async () => {
    renderStoreScanner();
    await passTime(HOUR_MS);
    vi.setSystemTime(OPENED_AT_MS + HOUR_MS - MINUTE_MS);
    await passTime(2 * HOUR_MS);
    expect(fetchStub).not.toHaveBeenCalled();

    await passTime(MINUTE_MS);
    expect(fetchStub).toHaveBeenCalledOnce();
  });

  it("replaces an earlier refresh's error with the warning", async () => {
    loseSignal();
    renderStoreScanner();
    fireEvent.click(getRefreshIcon());
    await passTime(0);
    expect(screen.getByText("Couldn't refresh the saved locations.")).toBeTruthy();

    await passTime(3 * HOUR_MS);

    expect(screen.getByText(STALE_WARNING)).toBeTruthy();
    expect(screen.queryByText("Couldn't refresh the saved locations.")).toBeNull();
  });

  it("ignores the online signal while the snapshot is fresh", async () => {
    renderStoreScanner();
    fireEvent(window, new Event("online"));
    await passTime(0);

    expect(fetchStub).not.toHaveBeenCalled();
  });
});

describe("StoreScanner's refresh button", () => {
  it("says so when a refresh succeeds", async () => {
    renderStoreScanner();
    fireEvent.click(getRefreshIcon());
    await passTime(0);

    expect(fetchStub).toHaveBeenCalledOnce();
    expect(screen.getByText("Locations refreshed.")).toBeTruthy();
  });

  it("shows an error when a refresh fails", async () => {
    loseSignal();
    renderStoreScanner();
    fireEvent.click(getRefreshIcon());
    await passTime(0);

    expect(screen.getByText("Couldn't refresh the saved locations.")).toBeTruthy();
    expect(screen.queryByText("Locations refreshed.")).toBeNull();
  });

  it("explains itself on hover", () => {
    renderStoreScanner();
    expect(screen.queryByRole("tooltip")).toBeNull();

    fireEvent.pointerEnter(getRefreshIcon(), { pointerType: "mouse" });
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Refresh saved locations. Last saved 2:14 PM."
    );

    fireEvent.pointerLeave(getRefreshIcon(), { pointerType: "mouse" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("explains itself on a long press without refreshing", async () => {
    renderStoreScanner();
    fireEvent.pointerDown(getRefreshIcon(), { pointerType: "touch" });
    await passTime(600);
    expect(screen.getByRole("tooltip")).toBeTruthy();

    fireEvent.pointerUp(getRefreshIcon(), { pointerType: "touch" });
    fireEvent.click(getRefreshIcon(), { detail: 1 });
    expect(fetchStub).not.toHaveBeenCalled();

    await passTime(5_000);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("explains itself as soon as the phone counts the press as long", () => {
    renderStoreScanner();
    fireEvent.pointerDown(getRefreshIcon(), { pointerType: "touch" });
    // Android's own long press can be shorter than ours, and sends no click afterwards
    const isPhoneMenuAllowed = fireEvent.contextMenu(getRefreshIcon());

    expect(isPhoneMenuAllowed).toBe(false);
    expect(screen.getByRole("tooltip")).toBeTruthy();
  });

  it("only refreshes on a normal tap", async () => {
    renderStoreScanner();
    fireEvent.pointerEnter(getRefreshIcon(), { pointerType: "touch" });
    fireEvent.pointerDown(getRefreshIcon(), { pointerType: "touch" });
    await passTime(100);
    fireEvent.pointerUp(getRefreshIcon(), { pointerType: "touch" });
    fireEvent.click(getRefreshIcon(), { detail: 1 });
    await passTime(1_000);

    expect(fetchStub).toHaveBeenCalledOnce();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
