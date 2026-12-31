// @vitest-environment jsdom
import React from "react";

import { renderToString } from "react-dom/server";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Mock, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { BarcodeScanner } from "@client/components/BarcodeScanner";
import { saveScannerSettings } from "@client/util/scannerSettings";
import {
  ZXING_WASM_VERSION,
  failRead,
  getPendingReadCount,
  installFakeCamera,
  readRawValues,
  readerFileUrls,
  requestedFormats,
  seeUpc,
  setIsPageHidden,
  setIsReaderDownloadable,
} from "@client/util/testing/fakeBarcodeCamera";

type TContextValue = React.ContextType<typeof Context>;

const FIRST_UPC = "012345678905";
const SECOND_UPC = "036000291452";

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

/** Needs fake timers. */
function passTime(durationMs: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(durationMs);
  });
}

function isLeavePromptRequested(): boolean {
  const beforeUnloadEvent = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(beforeUnloadEvent);
  return beforeUnloadEvent.defaultPrevented;
}

async function expectKeyboardToWork(scanSuccessCallback: Mock) {
  fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
  fireEvent.change(screen.getByLabelText("UPC Number"), { target: { value: "012345678905" } });
  fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));
  await act(async () => {});
  expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
}

beforeEach(() => {
  // So that a single read is a scan
  saveScannerSettings({ isDoubleCheckOn: false });
  installFakeCamera();
  vi.stubGlobal(
    "Audio",
    class {
      play = () => Promise.resolve();
      load = () => {};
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
  it("asks the browser not to offer the preview in a floating window", () => {
    renderScanner();

    const preview = screen.getByLabelText("Camera preview");
    expect(preview.hasAttribute("disablepictureinpicture")).toBe(true);
  });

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
    return document.querySelector(".barcode-camera-view__scan-area--read") !== null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "Audio",
      class {
        play = playSound;
        load = () => {};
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
        load = () => {};
      }
    );
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    await seeUpc("012345678905");

    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });
});

// iPhones only let a sound play later on if a tap has loaded or played it before
describe("BarcodeScanner's scan sound on iPhones", () => {
  it("is loaded by the first tap, which can be the one on Start scanning", () => {
    const loadSound = vi.fn();
    vi.stubGlobal(
      "Audio",
      class {
        play = () => Promise.resolve();
        load = loadSound;
      }
    );
    installFakeCamera({ isPageTapped: false });
    const { unmount } = renderScanner();
    expect(loadSound).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Start scanning" }));
    expect(loadSound).toHaveBeenCalledOnce();

    // Loading it again could cut off a beep
    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    unmount();
    fireEvent.click(document.body);
    expect(loadSound).toHaveBeenCalledOnce();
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

  it("start one at a time, at most 10 times a second by default", async () => {
    vi.useFakeTimers();
    renderScanner();

    // The first read is still busy
    await vi.advanceTimersByTimeAsync(1000);
    expect(getPendingReadCount()).toBe(1);

    await readRawValues();
    await readRawValues();
    expect(getPendingReadCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(90);
    expect(getPendingReadCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(getPendingReadCount()).toBe(1);
  });
});

describe("BarcodeScanner's pausing", () => {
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

  async function getSlider() {
    const slider = await screen.findByRole<HTMLInputElement>("slider", { name: "Zoom" });
    // The slider can be on screen just before the zoom is set
    await act(() => Promise.resolve());
    return slider;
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

    await setIsPageHidden(true);
    expect(getAppliedZooms()).toEqual([1.5, 3]);

    await setIsPageHidden(false);
    expect(getAppliedZooms()).toEqual([1.5, 3, 3]);
  });
});

describe("BarcodeScanner's recovery after the page was hidden", () => {
  async function setUpScanning(cameraOptions: Parameters<typeof installFakeCamera>[0] = {}) {
    const camera = installFakeCamera(cameraOptions);
    const callbacks = { scanSuccessCallback: vi.fn(), scanErrorCallback: vi.fn() };
    const { rerender, unmount } = render(getScannerElement(callbacks));
    await passTime(100);
    expect(getPendingReadCount()).toBe(1);

    return {
      ...camera,
      ...callbacks,
      unmount,
      setIsPaused: (isPaused: boolean) => rerender(getScannerElement({ ...callbacks, isPaused })),
    };
  }

  function getStartButton() {
    return screen.queryByRole("button", { name: "Start scanning" });
  }

  /** The next camera to be opened stays pending until `finishOpening` is called. */
  function holdNextCamera({ getUserMedia }: ReturnType<typeof installFakeCamera>) {
    const openCamera = getUserMedia.getMockImplementation()!;
    let finishOpening = () => {};
    getUserMedia.mockImplementationOnce(
      (constraints) =>
        new Promise((resolve) => {
          finishOpening = () => resolve(openCamera(constraints));
        })
    );
    return {
      finishOpening: () =>
        act(async () => {
          finishOpening();
          await Promise.resolve();
        }),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("stops the reads while hidden, then continues with the same camera", async () => {
    const { scanSuccessCallback, getUserMedia, stopTrack } = await setUpScanning();
    await seeUpc(FIRST_UPC);

    await setIsPageHidden(true);
    await passTime(10_000);
    expect(getPendingReadCount()).toBe(0);

    await setIsPageHidden(false);
    await seeUpc(SECOND_UPC);
    expect(scanSuccessCallback.mock.calls).toEqual([[FIRST_UPC], [SECOND_UPC]]);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(stopTrack).not.toHaveBeenCalled();
  });

  it("drops the outcome of a read that was under way when the page was hidden", async () => {
    const { scanSuccessCallback, scanErrorCallback } = await setUpScanning();

    await setIsPageHidden(true);
    await seeUpc(FIRST_UPC);
    await setIsPageHidden(false);
    await passTime(100);
    await setIsPageHidden(true);
    await failRead("Out of memory");

    expect(scanSuccessCallback).not.toHaveBeenCalled();
    expect(scanErrorCallback).not.toHaveBeenCalled();
  });

  it("drops the outcome of a read from before the page was hidden, even once it's visible again", async () => {
    const { scanSuccessCallback, scanErrorCallback } = await setUpScanning();

    await setIsPageHidden(true);
    await setIsPageHidden(false);
    await passTime(100);
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).not.toHaveBeenCalled();

    await passTime(100);
    expect(getPendingReadCount()).toBe(1);
    await setIsPageHidden(true);
    await setIsPageHidden(false);
    await failRead("Out of memory");
    expect(scanErrorCallback).not.toHaveBeenCalled();

    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback.mock.calls).toEqual([[FIRST_UPC]]);
  });

  // The preview may still show the frame from before the phone was locked, and reading that would scan
  // the same UPC again
  describe("doesn't read an old frame", () => {
    it("before the preview is playing again", async () => {
      const { playVideo } = await setUpScanning();
      await readRawValues();
      let finishPlaying = () => {};
      playVideo.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishPlaying = resolve;
          })
      );

      await setIsPageHidden(true);
      await setIsPageHidden(false);
      await passTime(1000);
      expect(getPendingReadCount()).toBe(0);

      finishPlaying();
      await passTime(100);
      expect(getPendingReadCount()).toBe(1);
    });

    it("while the camera is still muted", async () => {
      const { setIsCameraMuted } = await setUpScanning();
      await readRawValues();

      await setIsPageHidden(true);
      await setIsCameraMuted(true);
      await setIsPageHidden(false);
      await passTime(1000);
      expect(getPendingReadCount()).toBe(0);

      await setIsCameraMuted(false);
      await passTime(100);
      expect(getPendingReadCount()).toBe(1);
    });

    describe("in browsers that report new frames", () => {
      let showNewFrame = () => {};

      beforeEach(() => {
        Object.defineProperty(HTMLVideoElement.prototype, "requestVideoFrameCallback", {
          configurable: true,
          value: (handleFrame: () => void) => {
            showNewFrame = handleFrame;
          },
        });
      });

      afterEach(() => {
        Reflect.deleteProperty(HTMLVideoElement.prototype, "requestVideoFrameCallback");
      });

      async function setUpReturn() {
        installFakeCamera();
        renderScanner();
        await passTime(100);
        showNewFrame();
        await readRawValues();
        await setIsPageHidden(true);
        await setIsPageHidden(false);
        await passTime(100);
        expect(getPendingReadCount()).toBe(0);
      }

      it("until there is a new one", async () => {
        await setUpReturn();

        showNewFrame();
        await passTime(100);

        expect(getPendingReadCount()).toBe(1);
      });

      it("nor when the page is hidden again before that", async () => {
        await setUpReturn();

        await setIsPageHidden(true);
        showNewFrame();
        await passTime(1000);

        expect(getPendingReadCount()).toBe(0);
      });

      it("but doesn't wait forever", async () => {
        await setUpReturn();

        await passTime(1000);

        expect(getPendingReadCount()).toBe(1);
      });
    });
  });

  it("never reads twice at once when the page is hidden and shown quickly", async () => {
    const { getUserMedia } = await setUpScanning();

    for (let i = 0; i < 5; i++) {
      await setIsPageHidden(true);
      await setIsPageHidden(false);
    }
    await passTime(1000);
    expect(getPendingReadCount()).toBe(1);

    await readRawValues();
    for (let i = 0; i < 5; i++) {
      await setIsPageHidden(true);
      await setIsPageHidden(false);
    }
    await passTime(1000);
    expect(getPendingReadCount()).toBe(1);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("restarts a camera that was ended, with the zoom level kept", async () => {
    const { scanSuccessCallback, getUserMedia, getOpenCameraCount, getAppliedZooms, endCamera } =
      await setUpScanning({ zoomRange: { min: 1, max: 5, step: 0.1 } });
    fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });
    await readRawValues();

    await setIsPageHidden(true);
    await endCamera();
    expect(getUserMedia).toHaveBeenCalledOnce();

    await setIsPageHidden(false);
    await seeUpc(FIRST_UPC);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getOpenCameraCount()).toBe(1);
    expect(getAppliedZooms()).toEqual([1.5, 3, 3]);
    expect(screen.getByRole<HTMLInputElement>("slider").value).toBe("3");
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
  });

  it("restarts a camera that ends just after the return", async () => {
    const { getUserMedia, getOpenCameraCount, endCamera } = await setUpScanning();
    await setIsPageHidden(true);
    await setIsPageHidden(false);

    await endCamera();

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getOpenCameraCount()).toBe(1);
  });

  it("shows Start scanning when the camera can't be restarted, which then works", async () => {
    const { scanSuccessCallback, getUserMedia, getOpenCameraCount, endCamera } =
      await setUpScanning();
    await readRawValues();
    await setIsPageHidden(true);
    await endCamera();
    getUserMedia.mockRejectedValueOnce(new DOMException("Not now", "NotAllowedError"));
    expect(getStartButton()).toBeNull();

    await setIsPageHidden(false);
    expect(getStartButton()).toBeTruthy();
    // It may only need a tap, so nothing is reported as wrong yet
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(getStartButton()!);
    await seeUpc(FIRST_UPC);
    expect(getStartButton()).toBeNull();
    expect(getOpenCameraCount()).toBe(1);
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
  });

  it("says what's wrong when Start scanning doesn't help", async () => {
    const { getUserMedia, endCamera } = await setUpScanning();
    await setIsPageHidden(true);
    await endCamera();
    getUserMedia.mockRejectedValue(new DOMException("In use", "NotReadableError"));
    await setIsPageHidden(false);

    fireEvent.click(getStartButton()!);
    await passTime(0);

    expect(screen.getByRole("alert").textContent).toContain("another app");
    expect(getStartButton()).toBeTruthy();
  });

  it("plays the preview again when the browser paused it", async () => {
    const { getUserMedia, pauseVideo, isVideoPlaying } = await setUpScanning();
    await setIsPageHidden(true);
    pauseVideo();

    await setIsPageHidden(false);

    expect(isVideoPlaying()).toBe(true);
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("restarts the camera when the preview can't be played again", async () => {
    const { getUserMedia, getOpenCameraCount, playVideo } = await setUpScanning();
    await setIsPageHidden(true);
    playVideo.mockRejectedValueOnce(new DOMException("Not now", "NotAllowedError"));

    await setIsPageHidden(false);

    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getOpenCameraCount()).toBe(1);
    expect(getStartButton()).toBeNull();
  });

  it("leaves the camera alone when playing fails because the page was hidden again", async () => {
    const { getUserMedia, playVideo } = await setUpScanning();
    let interruptPlaying = () => {};
    playVideo.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          interruptPlaying = () => reject(new DOMException("Interrupted", "AbortError"));
        })
    );
    await setIsPageHidden(true);
    await setIsPageHidden(false);
    await setIsPageHidden(true);

    interruptPlaying();
    await passTime(100);
    await setIsPageHidden(false);

    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(getStartButton()).toBeNull();
  });

  it("shows Start scanning when the restarted camera can't be played either", async () => {
    const { getOpenCameraCount, playVideo } = await setUpScanning();
    await setIsPageHidden(true);
    playVideo.mockRejectedValue(new DOMException("Not now", "NotAllowedError"));

    await setIsPageHidden(false);

    expect(getStartButton()).toBeTruthy();
    expect(getOpenCameraCount()).toBe(0);
  });

  it("gives a muted camera a moment to come back before restarting it", async () => {
    const { getUserMedia, getOpenCameraCount, setIsCameraMuted } = await setUpScanning();

    await setIsPageHidden(true);
    await setIsCameraMuted(true);
    await setIsPageHidden(false);
    await passTime(500);
    await setIsCameraMuted(false);
    await passTime(10_000);
    expect(getUserMedia).toHaveBeenCalledOnce();

    await setIsPageHidden(true);
    await setIsCameraMuted(true);
    await setIsPageHidden(false);
    await passTime(5000);
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getOpenCameraCount()).toBe(1);
  });

  it("opens one camera when the page is hidden and shown during a restart", async () => {
    const camera = await setUpScanning();
    await setIsPageHidden(true);
    await camera.endCamera();
    const { finishOpening } = holdNextCamera(camera);

    await setIsPageHidden(false);
    await setIsPageHidden(true);
    await setIsPageHidden(false);
    await finishOpening();
    await passTime(1000);

    expect(camera.getUserMedia).toHaveBeenCalledTimes(2);
    expect(camera.getOpenCameraCount()).toBe(1);
    expect(getPendingReadCount()).toBe(1);
  });

  it("turns the camera off when the scanner goes away during a restart", async () => {
    const camera = await setUpScanning();
    await setIsPageHidden(true);
    await camera.endCamera();
    const { finishOpening } = holdNextCamera(camera);
    await setIsPageHidden(false);

    camera.unmount();
    await finishOpening();
    await setIsPageHidden(true);
    await setIsPageHidden(false);

    expect(camera.getUserMedia).toHaveBeenCalledTimes(2);
    expect(camera.getOpenCameraCount()).toBe(0);
  });

  it("tries again on return when the camera failed to start while hidden", async () => {
    const { getUserMedia } = installFakeCamera();
    getUserMedia.mockRejectedValueOnce(new DOMException("Hidden", "NotReadableError"));
    const scanSuccessCallback = vi.fn();
    await setIsPageHidden(true);
    renderScanner(scanSuccessCallback);
    await passTime(100);

    await setIsPageHidden(false);
    await seeUpc(FIRST_UPC);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
  });

  it("stays paused on return, and stays hidden when pausing ends", async () => {
    const { scanSuccessCallback, setIsPaused } = await setUpScanning();
    await readRawValues();

    setIsPaused(true);
    await setIsPageHidden(true);
    await setIsPageHidden(false);
    await passTime(1000);
    expect(getPendingReadCount()).toBe(0);

    await setIsPageHidden(true);
    setIsPaused(false);
    await passTime(1000);
    expect(getPendingReadCount()).toBe(0);

    await setIsPageHidden(false);
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
  });

  it("leaves the Keyboard tab working when the camera can't be restarted", async () => {
    const { scanSuccessCallback, getUserMedia, endCamera } = await setUpScanning();
    await setIsPageHidden(true);
    await endCamera();
    getUserMedia.mockRejectedValue(new DOMException("Not now", "NotAllowedError"));
    await setIsPageHidden(false);

    await expectKeyboardToWork(scanSuccessCallback);
  });
});

describe("BarcodeScanner's idle auto-pause", () => {
  const MINUTE_MS = 60_000;

  function getResumeButton(): HTMLElement | null {
    return screen.queryByRole("button", { name: "Resume scanning" });
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("turns the camera off after 5 minutes, and one tap turns it on again", async () => {
    const { getOpenCameraCount } = installFakeCamera();
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    await readRawValues();

    await passTime(4.9 * MINUTE_MS);
    expect(getOpenCameraCount()).toBe(1);
    expect(getResumeButton()).toBeNull();

    await passTime(0.2 * MINUTE_MS);
    expect(getOpenCameraCount()).toBe(0);
    expect(screen.getByText("Camera turned off to save battery")).toBeTruthy();

    // This read was already under way
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).not.toHaveBeenCalled();

    fireEvent.click(getResumeButton()!);
    expect(getResumeButton()).toBeNull();
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith(FIRST_UPC);
    expect(getOpenCameraCount()).toBe(1);

    await passTime(5.1 * MINUTE_MS);
    expect(getResumeButton()).not.toBeNull();
  });

  it.each([
    ["a tap", () => fireEvent.pointerDown(document.body)],
    ["a scroll", () => fireEvent.scroll(document.body)],
    ["a key press", () => fireEvent.keyDown(document.body)],
    ["typing", () => fireEvent.input(document.body)],
    ["a scan", () => seeUpc(FIRST_UPC)],
  ])("starts the 5 minutes over on %s", async (_activity, act) => {
    renderScanner();
    await passTime(4 * MINUTE_MS);
    await act();
    await passTime(4 * MINUTE_MS);
    expect(getResumeButton()).toBeNull();

    await passTime(1.1 * MINUTE_MS);
    expect(getResumeButton()).not.toBeNull();
  });

  it("isn't held off by a barcode that stays in view", async () => {
    renderScanner();
    for (let i = 0; i < 160 && getResumeButton() === null; i++) {
      await seeUpc(FIRST_UPC);
      await passTime(2000);
    }
    expect(getResumeButton()).not.toBeNull();
  });

  it("doesn't scan the barcode it was left on again right after resuming", async () => {
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    await seeUpc(FIRST_UPC);
    await passTime(5.1 * MINUTE_MS);

    fireEvent.click(getResumeButton()!);
    // The read from before is dropped
    await readRawValues();
    await seeUpc(FIRST_UPC);
    expect(scanSuccessCallback).toHaveBeenCalledOnce();
  });

  it("starts the 5 minutes over on a return to the page, however long that took", async () => {
    renderScanner();
    await readRawValues();
    await setIsPageHidden(true);
    await passTime(20 * MINUTE_MS);
    await setIsPageHidden(false);
    expect(getResumeButton()).toBeNull();

    await passTime(4.9 * MINUTE_MS);
    expect(getResumeButton()).toBeNull();
    await passTime(0.2 * MINUTE_MS);
    expect(getResumeButton()).not.toBeNull();
  });

  it("goes straight to scanning after resuming from a frozen picture", async () => {
    saveScannerSettings({ isPauseAfterScanOn: true });
    const { getOpenCameraCount } = installFakeCamera();
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    await seeUpc(FIRST_UPC);
    await passTime(5.1 * MINUTE_MS);
    expect(getOpenCameraCount()).toBe(0);
    expect(screen.queryByRole("button", { name: "Scan Next" })).toBeNull();

    fireEvent.click(getResumeButton()!);
    expect(screen.queryByRole("button", { name: "Scan Next" })).toBeNull();
    await seeUpc(SECOND_UPC);
    expect(scanSuccessCallback).toHaveBeenLastCalledWith(SECOND_UPC);
  });

  it("also happens while the settings are open, which stay open", async () => {
    const { getOpenCameraCount } = installFakeCamera();
    renderScanner();
    await readRawValues();
    fireEvent.click(screen.getByRole("button", { name: "Scanner settings" }));
    await passTime(5.1 * MINUTE_MS);

    expect(getOpenCameraCount()).toBe(0);
    expect(screen.getByRole("dialog", { name: "Scanner settings" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await passTime(1000);
    expect(getResumeButton()).not.toBeNull();
  });

  it("also happens while the page has scanning paused", async () => {
    const { getOpenCameraCount } = installFakeCamera();
    render(getScannerElement({ isPaused: true }));
    await passTime(5.1 * MINUTE_MS);
    expect(getOpenCameraCount()).toBe(0);
    expect(getResumeButton()).not.toBeNull();
  });

  it("leaves a camera problem on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    installFakeCamera().getUserMedia.mockRejectedValue(new DOMException("", "NotFoundError"));
    renderScanner();
    await passTime(5.1 * MINUTE_MS);
    expect(getResumeButton()).toBeNull();
    expect(screen.getByText(/No camera was found/)).toBeTruthy();
  });
});

describe("BarcodeScanner's failures", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    ["access is blocked", "NotAllowedError", "Camera access is blocked"],
    ["there is none", "NotFoundError", "No camera was found"],
    ["another app is using it", "NotReadableError", "another app"],
    ["something else goes wrong", "AbortError", "The camera couldn't be started"],
  ])("shows a message about the camera when %s", async (_description, errorName, message) => {
    const { getUserMedia } = installFakeCamera();
    getUserMedia.mockRejectedValue(new DOMException("Failed", errorName));
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    expect((await screen.findByRole("alert")).textContent).toContain(message);
    await expectKeyboardToWork(scanSuccessCallback);
  });

  it("starts the camera from Start scanning once the problem is fixed", async () => {
    const { getUserMedia } = installFakeCamera();
    getUserMedia.mockRejectedValueOnce(new DOMException("In use", "NotReadableError"));
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    fireEvent.click(await screen.findByRole("button", { name: "Start scanning" }));
    await seeUpc("012345678905");

    expect(screen.queryByRole("alert")).toBeNull();
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });

  it("shows a message and turns the camera off when the reader can't be loaded", async () => {
    const { stopTrack } = installFakeCamera();
    setIsReaderDownloadable(false);
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);

    expect((await screen.findByRole("alert")).textContent).toContain("The barcode reader couldn't");
    expect(stopTrack).toHaveBeenCalledOnce();
    await expectKeyboardToWork(scanSuccessCallback);
  });

  it("downloads the reader again on Retry, then scans", async () => {
    setIsReaderDownloadable(false);
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    const firstRetryButton = await screen.findByRole("button", { name: "Retry" });
    expect(readerFileUrls).toHaveLength(1);

    fireEvent.click(firstRetryButton);
    expect(screen.queryByRole("alert")).toBeNull();
    await screen.findByRole("alert");
    expect(readerFileUrls).toHaveLength(2);

    setIsReaderDownloadable(true);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await seeUpc("012345678905");

    expect(readerFileUrls).toHaveLength(3);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });
});
