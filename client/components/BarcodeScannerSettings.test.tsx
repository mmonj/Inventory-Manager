// @vitest-environment jsdom
import React from "react";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { BarcodeScanner } from "@client/components/BarcodeScanner";
import {
  getPendingReadCount,
  installFakeCamera,
  readRawValues,
  seeUpc,
  setIsPageHidden,
} from "@client/util/testing/fakeBarcodeCamera";

type TContextValue = React.ContextType<typeof Context>;

const FIRST_UPC = "012345678905";
const SECOND_UPC = "036000291452";

const playSound = vi.fn(() => Promise.resolve());

vi.mock("barcode-detector/ponyfill", () => import("@client/util/testing/fakeBarcodeCamera"));

function renderScanner() {
  const scanSuccessCallback = vi.fn();
  render(
    <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
      <BarcodeScanner scanSuccessCallback={scanSuccessCallback} scanErrorCallback={vi.fn()} />
    </Context.Provider>
  );

  return {
    getScannedUpcs: () => scanSuccessCallback.mock.calls.map(([upc]) => upc as string),
  };
}

/** What a page load does: everything starts over, except what the browser saved. */
function reloadScanner() {
  cleanup();
  return renderScanner();
}

function passTime(durationMs: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(durationMs);
  });
}

function openSettings(): void {
  fireEvent.click(screen.getByRole("button", { name: "Scanner settings" }));
}

async function closeSettings(): Promise<void> {
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  // The modal fades out
  await passTime(1000);
}

function choose(label: string, option: string): void {
  const select = screen.getByLabelText<HTMLSelectElement>(label);
  const { value } = [...select.options].find(({ text }) => text === option)!;
  fireEvent.change(select, { target: { value } });
}

function getChosen(label: string): string {
  return screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0].text;
}

/** From the start of one read, which finishes right away, to the start of the next. */
async function measureReadIntervalMs(): Promise<number> {
  await readRawValues();
  while (getPendingReadCount() === 0) await vi.advanceTimersByTimeAsync(1);
  const startTimeMs = performance.now();
  await readRawValues();
  while (getPendingReadCount() === 0) await vi.advanceTimersByTimeAsync(1);
  return performance.now() - startTimeMs;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  installFakeCamera();
  vi.stubGlobal(
    "Audio",
    class {
      play = playSound;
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

describe("The scanner settings", () => {
  it("open from the camera view, but not from the Keyboard tab", () => {
    renderScanner();
    openSettings();
    expect(screen.getByRole("dialog", { name: "Scanner settings" })).toBeTruthy();

    reloadScanner();
    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    expect(screen.queryByRole("button", { name: "Scanner settings" })).toBeNull();
  });

  it("pause scanning while open, with the camera left on", async () => {
    const { getOpenCameraCount } = installFakeCamera();
    const { getScannedUpcs } = renderScanner();
    await readRawValues();
    await passTime(100);
    openSettings();

    // This read was already under way
    await seeUpc(FIRST_UPC);
    await passTime(1000);
    expect(getScannedUpcs()).toEqual([]);
    expect(getPendingReadCount()).toBe(0);
    expect(getOpenCameraCount()).toBe(1);

    await closeSettings();
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });
});

describe("The scan speed setting", () => {
  it("changes how often the camera is read, and is kept after a page reload", async () => {
    renderScanner();
    openSettings();
    expect(getChosen("Scan speed")).toBe("15 per second");

    choose("Scan speed", "5 per second");
    await closeSettings();
    expect(await measureReadIntervalMs()).toBeCloseTo(200, -1);

    reloadScanner();
    expect(await measureReadIntervalMs()).toBeCloseTo(200, -1);
    openSettings();
    expect(getChosen("Scan speed")).toBe("5 per second");
  });
});

describe("The default zoom setting", () => {
  const zoomRange = { min: 1, max: 8, step: 0.1 };

  it("moves the current zoom too, and is where the zoom starts after a page reload", async () => {
    const { getAppliedZooms } = installFakeCamera({ zoomRange });
    renderScanner();
    await readRawValues();
    openSettings();
    expect(screen.getByLabelText<HTMLInputElement>("Default zoom").value).toBe("1.5");

    fireEvent.change(screen.getByLabelText("Default zoom"), { target: { value: "3" } });
    expect(getAppliedZooms().at(-1)).toBe(3);

    reloadScanner();
    await readRawValues();
    expect(getAppliedZooms().at(-1)).toBe(3);
  });

  it("isn't changed by the zoom slider under the camera view", async () => {
    installFakeCamera({ zoomRange });
    renderScanner();
    await readRawValues();
    fireEvent.change(screen.getByRole("slider", { name: "Zoom" }), { target: { value: "4" } });

    openSettings();

    expect(screen.getByLabelText<HTMLInputElement>("Default zoom").value).toBe("1.5");
  });

  it("is hidden when the camera can't zoom", async () => {
    renderScanner();
    await readRawValues();
    openSettings();
    expect(screen.queryByLabelText("Default zoom")).toBeNull();
  });
});

describe("The crosshairs width setting", () => {
  it("resizes the crosshairs, and is kept after a page reload", () => {
    function getCrosshairsClasses(): string {
      return document.querySelector(".barcode-camera-view__crosshairs")!.className;
    }
    renderScanner();
    openSettings();
    expect(getChosen("Crosshairs width")).toBe("Medium");

    choose("Crosshairs width", "Large");
    expect(getCrosshairsClasses()).toContain("barcode-camera-view__crosshairs--large");

    reloadScanner();
    expect(getCrosshairsClasses()).toContain("barcode-camera-view__crosshairs--large");
  });
});

describe("The scan sound setting", () => {
  it("is on until it's turned off, and beeps when it's turned on again", async () => {
    const { getScannedUpcs } = renderScanner();
    openSettings();
    fireEvent.click(screen.getByLabelText("Scan sound"));
    await closeSettings();
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
    expect(playSound).not.toHaveBeenCalled();

    openSettings();
    fireEvent.click(screen.getByLabelText("Scan sound"));
    expect(playSound).toHaveBeenCalledOnce();
  });
});

describe("The vibration setting", () => {
  it("is off until it's turned on, which vibrates once, and then vibrates on every scan", async () => {
    const vibrate = vi.fn(() => true);
    Object.assign(navigator, { vibrate });
    renderScanner();
    await seeUpc(FIRST_UPC);
    expect(vibrate).not.toHaveBeenCalled();

    openSettings();
    fireEvent.click(screen.getByLabelText("Vibrate on scan"));
    expect(vibrate).toHaveBeenCalledTimes(1);

    await closeSettings();
    await seeUpc(SECOND_UPC);
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("is hidden when the browser can't vibrate the phone", () => {
    renderScanner();
    openSettings();
    expect(screen.queryByLabelText("Vibrate on scan")).toBeNull();
  });
});

describe("The double-check setting", () => {
  async function setUpDoubleCheck() {
    const { getScannedUpcs } = renderScanner();
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);

    cleanup();
    const scanner = renderScanner();
    openSettings();
    fireEvent.click(screen.getByLabelText("Double-check scans"));
    await closeSettings();
    return scanner;
  }

  it("needs a second read of the same UPC, whatever the frames in between without a barcode", async () => {
    const { getScannedUpcs } = await setUpDoubleCheck();

    await seeUpc(FIRST_UPC);
    await readRawValues();
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("drops a UPC that was read only once among others", async () => {
    const { getScannedUpcs } = await setUpDoubleCheck();

    await seeUpc(FIRST_UPC);
    await seeUpc(SECOND_UPC);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("starts over when the second read comes more than a second later", async () => {
    const { getScannedUpcs } = await setUpDoubleCheck();

    await seeUpc(FIRST_UPC);
    await passTime(1100);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("still scans a barcode once when it stays in view but is rarely read", async () => {
    const { getScannedUpcs } = await setUpDoubleCheck();
    await seeUpc(FIRST_UPC);
    await seeUpc(FIRST_UPC);

    for (let i = 0; i < 4; i++) {
      await passTime(3000);
      await seeUpc(FIRST_UPC);
    }
    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });
});

describe("The keep screen on setting", () => {
  /** The browser drops every wake lock when the page is hidden. */
  function installFakeWakeLock() {
    let activeLockCount = 0;
    const request = vi.fn(() => {
      let isActive = true;
      activeLockCount++;
      const release = () => {
        if (isActive) activeLockCount--;
        isActive = false;
        return Promise.resolve();
      };
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") void release();
      });
      return Promise.resolve({ release });
    });
    Object.assign(navigator, { wakeLock: { request } });
    return { request, getActiveLockCount: () => activeLockCount };
  }

  async function turnOn(): Promise<void> {
    openSettings();
    fireEvent.click(screen.getByLabelText("Keep screen on"));
    await passTime(0);
  }

  it("is off until it's turned on, and lasts while the camera view is on", async () => {
    const { getActiveLockCount } = installFakeWakeLock();
    renderScanner();
    await passTime(100);
    expect(getActiveLockCount()).toBe(0);

    await turnOn();
    expect(getActiveLockCount()).toBe(1);
    await closeSettings();
    expect(getActiveLockCount()).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
    await passTime(0);
    expect(getActiveLockCount()).toBe(0);
  });

  it("works again after the page was hidden", async () => {
    const { getActiveLockCount } = installFakeWakeLock();
    renderScanner();
    await turnOn();

    await setIsPageHidden(true);
    expect(getActiveLockCount()).toBe(0);
    await setIsPageHidden(false);
    await passTime(0);

    expect(getActiveLockCount()).toBe(1);
  });

  it("lets the screen turn off when the camera fails", async () => {
    const { getActiveLockCount } = installFakeWakeLock();
    const { getUserMedia, endCamera } = installFakeCameraKeepingWakeLock();
    renderScanner();
    await turnOn();
    await closeSettings();

    getUserMedia.mockRejectedValue(new DOMException("In use", "NotReadableError"));
    await endCamera();
    await passTime(100);

    expect(screen.getByRole("button", { name: "Start scanning" })).toBeTruthy();
    expect(getActiveLockCount()).toBe(0);
  });

  it("doesn't get in the way of scanning when the phone refuses", async () => {
    const { request } = installFakeWakeLock();
    request.mockRejectedValue(new DOMException("Low battery", "NotAllowedError"));
    const { getScannedUpcs } = renderScanner();
    await turnOn();
    await closeSettings();

    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("is hidden when the browser can't keep the screen on", () => {
    renderScanner();
    openSettings();
    expect(screen.queryByLabelText("Keep screen on")).toBeNull();
  });

  function installFakeCameraKeepingWakeLock() {
    const { wakeLock } = navigator;
    const fakeCamera = installFakeCamera();
    Object.assign(navigator, { wakeLock });
    return fakeCamera;
  }
});

describe("Resetting the scanner settings", () => {
  async function changeSettings() {
    const fakeCamera = installFakeCamera({ zoomRange: { min: 1, max: 8, step: 0.1 } });
    renderScanner();
    await readRawValues();
    openSettings();
    choose("Scan speed", "30 per second");
    choose("Crosshairs width", "Small");
    fireEvent.change(screen.getByLabelText("Default zoom"), { target: { value: "3" } });
    return fakeCamera;
  }

  it("restores all of them and the current zoom once confirmed", async () => {
    vi.stubGlobal("confirm", () => true);
    const { getAppliedZooms } = await changeSettings();

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));

    expect(getAppliedZooms().at(-1)).toBe(1.5);
    // Only turning the sound on beeps
    expect(playSound).not.toHaveBeenCalled();

    reloadScanner();
    openSettings();
    expect(getChosen("Scan speed")).toBe("15 per second");
    expect(getChosen("Crosshairs width")).toBe("Medium");
  });

  it("changes nothing when it isn't confirmed", async () => {
    vi.stubGlobal("confirm", () => false);
    const { getAppliedZooms } = await changeSettings();

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));

    expect(getAppliedZooms().at(-1)).toBe(3);
    expect(getChosen("Scan speed")).toBe("30 per second");
  });
});

describe("The saved scanner settings", () => {
  it("fall back to the default one by one when invalid", () => {
    localStorage.setItem(
      "scanner-settings",
      JSON.stringify({ readsPerSecond: 0, crosshairsWidth: "large", isSoundOn: "yes" })
    );
    renderScanner();
    openSettings();

    expect(getChosen("Scan speed")).toBe("15 per second");
    expect(getChosen("Crosshairs width")).toBe("Large");
    expect(screen.getByLabelText<HTMLInputElement>("Scan sound").checked).toBe(true);
  });

  it.each(["not JSON", "null", "[]", "7"])(
    "fall back to the defaults when they're %s",
    (savedSettingsJson) => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      localStorage.setItem("scanner-settings", savedSettingsJson);
      renderScanner();
      openSettings();
      expect(getChosen("Scan speed")).toBe("15 per second");
    }
  );

  it("keep what another tab changed when a different setting is changed here", () => {
    renderScanner();
    localStorage.setItem("scanner-settings", JSON.stringify({ crosshairsWidth: "large" }));
    openSettings();
    choose("Scan speed", "5 per second");

    reloadScanner();
    openSettings();
    expect(getChosen("Crosshairs width")).toBe("Large");
    expect(getChosen("Scan speed")).toBe("5 per second");
  });

  it("aren't needed: settings work until the page is closed when storage is blocked", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
      setItem: () => {
        throw new DOMException("Blocked", "SecurityError");
      },
    });
    renderScanner();
    openSettings();
    choose("Scan speed", "10 per second");
    expect(getChosen("Scan speed")).toBe("10 per second");
  });
});
