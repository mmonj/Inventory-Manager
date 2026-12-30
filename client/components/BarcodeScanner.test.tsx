// @vitest-environment jsdom
import React from "react";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { BarcodeScanner } from "@client/components/BarcodeScanner";

type TContextValue = React.ContextType<typeof Context>;

// The camera library needs a real camera, so tests only watch whether it was asked to start
const { startCamera } = vi.hoisted(() => ({ startCamera: vi.fn() }));

vi.mock("html5-qrcode", () => ({
  Html5QrcodeScanner: class {
    render = startCamera;
    clear = () => Promise.resolve();
  },
  Html5QrcodeSupportedFormats: { UPC_A: 14 },
}));

function renderScanner(scanSuccessCallback = vi.fn()) {
  return render(
    <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
      <BarcodeScanner scanSuccessCallback={scanSuccessCallback} scanErrorCallback={vi.fn()} />
    </Context.Provider>
  );
}

function isLeavePromptRequested(): boolean {
  const beforeUnloadEvent = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(beforeUnloadEvent);
  return beforeUnloadEvent.defaultPrevented;
}

afterEach(() => {
  cleanup();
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
  function setPageTapped(isPageTapped: boolean) {
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: isPageTapped } });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("waits for a tap on Start scanning when the page hasn't been tapped", () => {
    setPageTapped(false);
    renderScanner();
    expect(startCamera).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Start scanning" }));

    expect(startCamera).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Start scanning" })).toBeNull();
  });

  it("happens right away when the page was already tapped", () => {
    setPageTapped(true);
    renderScanner();

    expect(startCamera).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Start scanning" })).toBeNull();
  });

  it("waits for a tap when the browser can't tell whether the page was tapped", () => {
    vi.stubGlobal("navigator", {});
    renderScanner();

    expect(startCamera).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Start scanning" })).toBeTruthy();
  });
});

describe("BarcodeScanner's contiguous re-scans", () => {
  const FIRST_UPC = "012345678905";
  const SECOND_UPC = "036000291452";

  function setUpScanning() {
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    const reportCameraSighting = startCamera.mock.calls[0][0] as (upc: string) => void;

    return {
      seeUpc: async (upc: string) => {
        reportCameraSighting(upc);
        await vi.advanceTimersByTimeAsync(0);
      },
      getScannedUpcs: () => scanSuccessCallback.mock.calls.map(([upc]) => upc as string),
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
    vi.stubGlobal(
      "Audio",
      class {
        play = () => Promise.resolve();
      }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("scans a UPC once for as long as it stays in view", async () => {
    const { seeUpc, getScannedUpcs } = setUpScanning();

    for (let i = 0; i < 24; i++) {
      await seeUpc(FIRST_UPC);
      await vi.advanceTimersByTimeAsync(500);
    }

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("scans the same UPC again only after 5 seconds out of view", async () => {
    const { seeUpc, getScannedUpcs } = setUpScanning();

    await seeUpc(FIRST_UPC);
    await vi.advanceTimersByTimeAsync(4999);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);

    await vi.advanceTimersByTimeAsync(5000);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC]);
  });

  it("scans a UPC again right away after a different one", async () => {
    const { seeUpc, getScannedUpcs } = setUpScanning();

    await seeUpc(FIRST_UPC);
    await seeUpc(SECOND_UPC);
    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC, FIRST_UPC]);
  });

  it("always lets a typed UPC through", async () => {
    const { seeUpc, getScannedUpcs } = setUpScanning();
    await seeUpc(FIRST_UPC);

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    fireEvent.change(screen.getByLabelText("UPC Number"), { target: { value: FIRST_UPC } });
    fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));

    expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC, FIRST_UPC]);
  });
});

describe("BarcodeScanner's scan sound", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ["never finishes loading", () => new Promise<void>(() => {})],
    ["can't be loaded", () => Promise.reject(new Error("No supported source was found"))],
  ])("doesn't hold up a scan when it %s", (_description, play) => {
    vi.stubGlobal("navigator", { userActivation: { hasBeenActive: true } });
    vi.stubGlobal(
      "Audio",
      class {
        play = play;
      }
    );
    const scanSuccessCallback = vi.fn();
    renderScanner(scanSuccessCallback);
    const reportCameraSighting = startCamera.mock.calls[0][0] as (upc: string) => void;

    reportCameraSighting("012345678905");

    expect(scanSuccessCallback).toHaveBeenCalledExactlyOnceWith("012345678905");
  });
});
