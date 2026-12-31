// @vitest-environment jsdom
import React from "react";

import { renderToString } from "react-dom/server";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Mock, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { BarcodeScanner } from "@client/components/BarcodeScanner";
import {
  ZXING_WASM_VERSION,
  failRead,
  getPendingReadCount,
  installFakeCamera,
  prepareZXingModule,
  readRawValues,
  readerFileUrls,
  requestedFormats,
  seeUpc,
} from "@client/util/testing/fakeBarcodeCamera";

type TContextValue = React.ContextType<typeof Context>;

vi.mock("barcode-detector/ponyfill", () => import("@client/util/testing/fakeBarcodeCamera"));

function getScannerElement(props: Partial<React.ComponentProps<typeof BarcodeScanner>> = {}) {
  return (
    <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
      <BarcodeScanner scanSuccessCallback={vi.fn()} scanErrorCallback={vi.fn()} {...props} />
    </Context.Provider>
  );
}

function renderScanner(scanSuccessCallback = vi.fn(), scanErrorCallback = vi.fn()) {
  return render(getScannerElement({ scanSuccessCallback, scanErrorCallback }));
}

function isLeavePromptRequested(): boolean {
  const beforeUnloadEvent = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(beforeUnloadEvent);
  return beforeUnloadEvent.defaultPrevented;
}

beforeEach(() => {
  installFakeCamera();
  vi.stubGlobal(
    "Audio",
    class {
      play = () => Promise.resolve();
    }
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("BarcodeScanner's leave prompt", () => {
  it("is requested only while the scanner is on screen", () => {
    expect(isLeavePromptRequested()).toBe(false);

    const { unmount } = renderScanner();
    expect(isLeavePromptRequested()).toBe(true);

    unmount();
    expect(isLeavePromptRequested()).toBe(false);
  });
});

// Browsers ignore the leave prompt on a page the user hasn't tapped yet
describe("BarcodeScanner's camera start", () => {
  it("waits for a tap on Start scanning when the page hasn't been tapped", () => {
    const { getUserMedia } = installFakeCamera({ isPageTapped: false });
    renderScanner();
    expect(getUserMedia).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Start scanning" }));

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Start scanning" })).toBeNull();
  });

  it("happens right away when the page was already tapped", () => {
    const { getUserMedia } = installFakeCamera({ isPageTapped: true });
    renderScanner();

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Start scanning" })).toBeNull();
  });

  it("waits for a tap when the browser can't tell whether the page was tapped", () => {
    const { getUserMedia } = installFakeCamera();
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    renderScanner();

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Start scanning" })).toBeTruthy();
  });
});

describe("BarcodeScanner's contiguous re-scans", () => {
  const FIRST_UPC = "012345678905";
  const SECOND_UPC = "036000291452";

  function setUpScanning() {
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    return {
      getScannedUpcs: () => scanSuccessCallback.mock.calls.map(([upc]) => upc as string),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("scans a UPC once for as long as it stays in view", async () => {
    const { getScannedUpcs } = setUpScanning();

    for (let i = 0; i < 24; i++) {
      await seeUpc(FIRST_UPC);
      await vi.advanceTimersByTimeAsync(500);
    }

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("scans the same UPC again only after 5 seconds out of view", async () => {
    const { getScannedUpcs } = setUpScanning();

    await seeUpc(FIRST_UPC);
    await vi.advanceTimersByTimeAsync(4999);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);

    await vi.advanceTimersByTimeAsync(5000);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC]);
  });

  it("scans a UPC again right away after a different one", async () => {
    const { getScannedUpcs } = setUpScanning();

    await seeUpc(FIRST_UPC);
    await seeUpc(SECOND_UPC);
    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC, FIRST_UPC]);
  });

  it("always lets a typed UPC through", async () => {
    const { getScannedUpcs } = setUpScanning();
    await seeUpc(FIRST_UPC);

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    fireEvent.change(screen.getByLabelText("UPC Number"), { target: { value: FIRST_UPC } });
    fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));

    expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC, FIRST_UPC]);
  });
});

describe("BarcodeScanner's sign that a barcode was read", () => {
  const playSound = vi.fn(() => Promise.resolve());

  function isFlashing(): boolean {
    return document.querySelector(".barcode-camera-view__crosshairs--read") !== null;
  }

  function passTime(durationMs: number): Promise<void> {
    return act(async () => {
      await vi.advanceTimersByTimeAsync(durationMs);
    });
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "Audio",
      class {
        play = playSound;
      }
    );
  });

  it("is a beep and a flash of about half a second, without waiting for the server", async () => {
    renderScanner(vi.fn(() => new Promise<void>(() => {})));
    await readRawValues();
    expect(isFlashing()).toBe(false);

    await seeUpc("012345678905");
    expect(isFlashing()).toBe(true);
    expect(playSound).toHaveBeenCalledOnce();

    await passTime(400);
    expect(isFlashing()).toBe(true);
    await passTime(200);
    expect(isFlashing()).toBe(false);
  });

  it("isn't given for a barcode that stays in view", async () => {
    renderScanner();
    await seeUpc("012345678905");
    await passTime(1000);

    await seeUpc("012345678905");

    expect(isFlashing()).toBe(false);
    expect(playSound).toHaveBeenCalledOnce();
  });

  it("isn't given while paused", async () => {
    const { rerender } = renderScanner();
    await readRawValues();
    await passTime(100);
    rerender(getScannerElement({ isPaused: true }));

    // This read was already under way
    await seeUpc("012345678905");

    expect(isFlashing()).toBe(false);
    expect(playSound).not.toHaveBeenCalled();
  });
});

describe("BarcodeScanner's scan sound", () => {
  it.each([
    ["never finishes loading", () => new Promise<void>(() => {})],
    ["can't be loaded", () => Promise.reject(new Error("No supported source was found"))],
  ])("doesn't hold up a scan when it %s", async (_description, play) => {
    vi.stubGlobal(
      "Audio",
      class {
        play = play;
      }
    );
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    await seeUpc("012345678905");

    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });
});

describe("BarcodeScanner's reads", () => {
  it("reports the 13 digits the reader returns as a 12-digit UPC", async () => {
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    await readRawValues("0012345678905");

    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });

  it("ignores anything that isn't a UPC, and frames without a barcode", async () => {
    const scanSuccessCallback = vi.fn();
    const scanErrorCallback = vi.fn();
    renderScanner(scanSuccessCallback, scanErrorCallback);

    await readRawValues("4006381333931");
    await readRawValues("01234565");
    await readRawValues("https://example.com");
    await readRawValues();

    expect(scanSuccessCallback).not.toHaveBeenCalled();
    expect(scanErrorCallback).not.toHaveBeenCalled();
    expect([...new Set(requestedFormats.flat())]).toEqual(["upc_a"]);
  });

  it("reports a frame that couldn't be read, then carries on", async () => {
    const scanSuccessCallback = vi.fn();
    const scanErrorCallback = vi.fn();
    renderScanner(scanSuccessCallback, scanErrorCallback);

    await failRead("Out of memory");
    await seeUpc("012345678905");

    expect(scanErrorCallback).toHaveBeenCalledExactlyOnceWith("Out of memory");
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });

  it("start one at a time, at most 15 times a second", async () => {
    vi.useFakeTimers();
    renderScanner();

    // The first read is still busy
    await vi.advanceTimersByTimeAsync(1000);
    expect(getPendingReadCount()).toBe(1);

    await readRawValues();
    await readRawValues();
    expect(getPendingReadCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(getPendingReadCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(getPendingReadCount()).toBe(1);
  });
});

describe("BarcodeScanner's pausing", () => {
  const FIRST_UPC = "012345678905";
  const SECOND_UPC = "036000291452";

  function setUpPausing() {
    const { stopTrack, getUserMedia } = installFakeCamera();
    const scanSuccessCallback = vi.fn();
    const scanErrorCallback = vi.fn();
    const callbacks = { scanSuccessCallback, scanErrorCallback };
    const { rerender } = render(getScannerElement(callbacks));

    return {
      ...callbacks,
      stopTrack,
      getUserMedia,
      setIsPaused: (isPaused: boolean) => rerender(getScannerElement({ ...callbacks, isPaused })),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("stops the reads but leaves the camera on, then continues right away", async () => {
    const { scanSuccessCallback, stopTrack, getUserMedia, setIsPaused } = setUpPausing();
    await seeUpc(FIRST_UPC);

    setIsPaused(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(getPendingReadCount()).toBe(0);
    expect(stopTrack).not.toHaveBeenCalled();

    setIsPaused(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(getPendingReadCount()).toBe(1);
    await seeUpc(SECOND_UPC);

    expect(scanSuccessCallback.mock.calls).toEqual([[FIRST_UPC], [SECOND_UPC]]);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("drops a UPC whose read was under way, so it still scans afterwards", async () => {
    const { scanSuccessCallback, setIsPaused } = setUpPausing();
    await vi.advanceTimersByTimeAsync(100);

    setIsPaused(true);
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).not.toHaveBeenCalled();

    setIsPaused(false);
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
  });

  it("drops the error of a read that was under way", async () => {
    const { scanErrorCallback, setIsPaused } = setUpPausing();
    await vi.advanceTimersByTimeAsync(100);

    setIsPaused(true);
    await failRead("Out of memory");

    expect(scanErrorCallback).not.toHaveBeenCalled();
  });
});

describe("BarcodeScanner's reader file", () => {
  it("is loaded from our static files before the camera starts", () => {
    const { getUserMedia } = installFakeCamera({ isPageTapped: false });
    renderScanner();

    expect(readerFileUrls).toEqual([
      `/static/public/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm`,
    ]);
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("isn't loaded during server-side rendering", () => {
    renderToString(
      <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
        <BarcodeScanner scanSuccessCallback={vi.fn()} scanErrorCallback={vi.fn()} />
      </Context.Provider>
    );

    expect(readerFileUrls).toEqual([]);
  });
});

describe("BarcodeScanner's camera", () => {
  it("is the rear one, at 1920x1080 if it can", () => {
    const { getUserMedia } = installFakeCamera();
    renderScanner();

    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({
      audio: false,
      video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    const preview = screen.getByLabelText<HTMLVideoElement>("Camera preview");
    expect(preview.muted).toBe(true);
    expect(preview.hasAttribute("playsinline")).toBe(true);
  });

  it("is turned off when the scanner goes away", async () => {
    const { stopTrack } = installFakeCamera();
    const { unmount } = renderScanner();
    await readRawValues();
    expect(stopTrack).not.toHaveBeenCalled();

    unmount();

    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it("is turned off when the scanner goes away while it's still starting", async () => {
    const { stopTrack } = installFakeCamera();
    const { unmount } = renderScanner();

    unmount();
    await act(async () => {});

    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it("is turned off on the Keyboard tab, and started again on return", async () => {
    const { getUserMedia, stopTrack } = installFakeCamera();
    renderScanner();
    await readRawValues();

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    expect(stopTrack).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Scanner" }));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });
});

describe("BarcodeScanner's zoom", () => {
  const zoomRange = { min: 1, max: 5, step: 0.1 };

  function getSlider() {
    return screen.findByRole<HTMLInputElement>("slider", { name: "Zoom" });
  }

  it("starts at 1.5x and follows the slider", async () => {
    const { getAppliedZooms } = installFakeCamera({ zoomRange });
    renderScanner();

    const slider = await getSlider();
    expect(slider.value).toBe("1.5");
    expect(screen.getByText("1.5x")).toBeTruthy();
    fireEvent.change(slider, { target: { value: "3" } });

    expect(screen.getByText("3.0x")).toBeTruthy();
    expect(getAppliedZooms()).toEqual([1.5, 3]);
  });

  it("starts within the camera's range", async () => {
    const { getAppliedZooms } = installFakeCamera({ zoomRange: { min: 2, max: 5, step: 0.1 } });
    renderScanner();

    expect((await getSlider()).value).toBe("2");
    expect(getAppliedZooms()).toEqual([2]);
  });

  it("has no slider when the camera can't zoom", async () => {
    const { getAppliedZooms } = installFakeCamera();
    renderScanner();
    await readRawValues();

    expect(screen.queryByRole("slider")).toBeNull();
    expect(getAppliedZooms()).toEqual([]);
  });

  it("is kept after a visit to the Keyboard tab", async () => {
    const { getAppliedZooms } = installFakeCamera({ zoomRange });
    renderScanner();
    fireEvent.change(await getSlider(), { target: { value: "3" } });

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    fireEvent.click(screen.getByRole("button", { name: "Scanner" }));

    expect((await getSlider()).value).toBe("3");
    expect(getAppliedZooms()).toEqual([1.5, 3, 3]);
  });

  it("is set again once the page is no longer hidden", async () => {
    const { getAppliedZooms } = installFakeCamera({ zoomRange });
    renderScanner();
    fireEvent.change(await getSlider(), { target: { value: "3" } });
    const visibilityState = vi.spyOn(document, "visibilityState", "get");

    visibilityState.mockReturnValue("hidden");
    fireEvent(document, new Event("visibilitychange"));
    expect(getAppliedZooms()).toEqual([1.5, 3]);

    visibilityState.mockReturnValue("visible");
    fireEvent(document, new Event("visibilitychange"));
    expect(getAppliedZooms()).toEqual([1.5, 3, 3]);
  });
});

describe("BarcodeScanner's failures", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  async function expectKeyboardToWork(scanSuccessCallback: Mock) {
    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    fireEvent.change(screen.getByLabelText("UPC Number"), { target: { value: "012345678905" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));
    await act(async () => {});
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  }

  it("shows a message when the camera can't start", async () => {
    const { getUserMedia } = installFakeCamera();
    getUserMedia.mockRejectedValue(new DOMException("Permission denied", "NotAllowedError"));
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    expect((await screen.findByRole("alert")).textContent).toContain("The camera couldn't be");
    await expectKeyboardToWork(scanSuccessCallback);
  });

  it("shows a message and turns the camera off when the reader can't be loaded", async () => {
    const { stopTrack } = installFakeCamera();
    prepareZXingModule.mockImplementation(() => Promise.reject(new Error("Failed to fetch")));
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    expect((await screen.findByRole("alert")).textContent).toContain("The barcode reader couldn't");
    expect(stopTrack).toHaveBeenCalledOnce();
    await expectKeyboardToWork(scanSuccessCallback);
  });
});
