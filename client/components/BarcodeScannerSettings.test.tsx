// @vitest-environment jsdom
import React from "react";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Context } from "@reactivated";

import { BarcodeScanner } from "@client/components/BarcodeScanner";
import { saveScannerSettings } from "@client/util/scannerSettings";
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
  // So that a single read is a scan
  saveScannerSettings({ isDoubleCheckOn: false });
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
    expect(getChosen("Scan speed")).toBe("10 per second");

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

describe("The double-check setting", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("is on by default and needs a second read of the same UPC, whatever the frames in between without a barcode", async () => {
    const { getScannedUpcs } = renderScanner();

    await seeUpc(FIRST_UPC);
    await readRawValues();
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("drops a UPC that was read only once among others", async () => {
    const { getScannedUpcs } = renderScanner();

    await seeUpc(FIRST_UPC);
    await seeUpc(SECOND_UPC);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("starts over when the second read comes more than a second later", async () => {
    const { getScannedUpcs } = renderScanner();

    await seeUpc(FIRST_UPC);
    await passTime(1100);
    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([]);

    await seeUpc(FIRST_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("still scans a barcode once when it stays in view but is rarely read", async () => {
    const { getScannedUpcs } = renderScanner();
    await seeUpc(FIRST_UPC);
    await seeUpc(FIRST_UPC);

    for (let i = 0; i < 4; i++) {
      await passTime(3000);
      await seeUpc(FIRST_UPC);
    }
    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });

  it("scans on the first read once it's turned off", async () => {
    const { getScannedUpcs } = renderScanner();
    openSettings();
    fireEvent.click(screen.getByLabelText("Double-check scans"));
    await closeSettings();

    await seeUpc(FIRST_UPC);

    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
  });
});

describe("The pause after each scan setting", () => {
  const zoomRange = { min: 1, max: 8, step: 0.1 };

  function getScanNextButton(): HTMLElement | null {
    return screen.queryByRole("button", { name: "Scan next" });
  }

  it("is off by default", async () => {
    const { getScannedUpcs } = renderScanner();
    await seeUpc(FIRST_UPC);
    expect(getScanNextButton()).toBeNull();
    await seeUpc(SECOND_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
  });

  it("freezes the picture on every scan until Scan next is tapped", async () => {
    const { isVideoPlaying, getOpenCameraCount } = installFakeCamera();
    const { getScannedUpcs } = renderScanner();
    openSettings();
    fireEvent.click(screen.getByLabelText("Pause after each scan"));
    await closeSettings();

    await seeUpc(FIRST_UPC);
    await passTime(2000);
    expect(getScannedUpcs()).toEqual([FIRST_UPC]);
    expect(getPendingReadCount()).toBe(0);
    expect(isVideoPlaying()).toBe(false);
    expect(getOpenCameraCount()).toBe(1);

    fireEvent.click(getScanNextButton()!);
    expect(getScanNextButton()).toBeNull();
    await seeUpc(SECOND_UPC);
    expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
    expect(isVideoPlaying()).toBe(false);
    expect(getScanNextButton()).not.toBeNull();
  });

  describe("once turned on", () => {
    beforeEach(() => {
      saveScannerSettings({ isPauseAfterScanOn: true });
    });

    it("swaps the zoom slider for Scan next and keeps the crosshairs green", async () => {
      installFakeCamera({ zoomRange });
      renderScanner();
      await seeUpc(FIRST_UPC);
      await passTime(2000);

      expect(screen.queryByRole("slider", { name: "Zoom" })).toBeNull();
      expect(document.querySelector(".barcode-camera-view__crosshairs--read")).not.toBeNull();

      fireEvent.click(getScanNextButton()!);
      await readRawValues();
      expect(screen.getByRole("slider", { name: "Zoom" })).toBeTruthy();
      expect(document.querySelector(".barcode-camera-view__crosshairs--read")).toBeNull();
    });

    it("also continues on a tap on the picture", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      fireEvent.click(document.querySelector(".barcode-camera-view__frozen-picture")!);
      await seeUpc(SECOND_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
    });

    it("ignores the same UPC for 5 seconds after Scan next, however long the freeze was", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      await passTime(20_000);
      fireEvent.click(getScanNextButton()!);

      await passTime(4000);
      await seeUpc(FIRST_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC]);

      await passTime(5100);
      await seeUpc(FIRST_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC]);
    });

    it("stays frozen after the page was hidden, then continues with a working camera", async () => {
      const { isVideoPlaying, endCamera, getOpenCameraCount } = installFakeCamera();
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);

      await setIsPageHidden(true);
      await endCamera();
      await setIsPageHidden(false);
      await passTime(3000);
      expect(isVideoPlaying()).toBe(false);
      expect(getPendingReadCount()).toBe(0);

      fireEvent.click(getScanNextButton()!);
      await seeUpc(SECOND_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
      expect(getOpenCameraCount()).toBe(1);
    });

    it("stays frozen when the browser takes the camera away or mutes it", async () => {
      const { isVideoPlaying, endCamera, setIsCameraMuted, getUserMedia } = installFakeCamera();
      renderScanner();
      await seeUpc(FIRST_UPC);

      await setIsCameraMuted(true);
      await setIsCameraMuted(false);
      expect(isVideoPlaying()).toBe(false);
      await endCamera();
      expect(getUserMedia).toHaveBeenCalledOnce();
    });

    it("freezes on a scan made while the camera was being restarted", async () => {
      const { endCamera, isVideoPlaying, getOpenCameraCount } = installFakeCamera();
      const { getScannedUpcs } = renderScanner();
      await readRawValues();
      await passTime(100);

      // The read is under way while the camera restarts
      let openCamera = () => {};
      const { mediaDevices } = navigator;
      const getUserMedia = mediaDevices.getUserMedia.bind(mediaDevices);
      mediaDevices.getUserMedia = async (constraints) => {
        await new Promise<void>((resolve) => (openCamera = resolve));
        return getUserMedia(constraints);
      };
      await endCamera();
      await seeUpc(FIRST_UPC);
      openCamera();
      await passTime(1000);
      expect(isVideoPlaying()).toBe(false);
      expect(getOpenCameraCount()).toBe(0);

      mediaDevices.getUserMedia = getUserMedia;
      fireEvent.click(getScanNextButton()!);
      await seeUpc(SECOND_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
    });

    it("continues once it's turned off and the settings are closed", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      openSettings();
      fireEvent.click(screen.getByLabelText("Pause after each scan"));
      await passTime(1000);
      expect(getPendingReadCount()).toBe(0);

      await closeSettings();
      expect(getScanNextButton()).toBeNull();
      await seeUpc(SECOND_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
    });

    it("ignores the same UPC for 5 seconds after the settings close, however long they were open", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      openSettings();
      fireEvent.click(screen.getByLabelText("Pause after each scan"));
      await passTime(6000);
      await closeSettings();

      await seeUpc(FIRST_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC]);
    });

    it("ignores the same UPC for 5 seconds after a visit to the Keyboard tab", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
      await passTime(6000);
      fireEvent.click(screen.getByRole("button", { name: "Scanner" }));

      await seeUpc(FIRST_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC]);

      await passTime(5100);
      await seeUpc(FIRST_UPC);
      expect(getScannedUpcs()).toEqual([FIRST_UPC, FIRST_UPC]);
    });

    it("continues after a reset to defaults", async () => {
      vi.stubGlobal("confirm", () => true);
      renderScanner();
      await seeUpc(FIRST_UPC);
      expect(getScanNextButton()).not.toBeNull();
      openSettings();
      fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
      await closeSettings();
      expect(getScanNextButton()).toBeNull();
      await readRawValues();
    });

    it("continues after a visit to the Keyboard tab, where a typed UPC freezes nothing", async () => {
      const { getScannedUpcs } = renderScanner();
      await seeUpc(FIRST_UPC);
      expect(getScanNextButton()).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Keyboard" }));
      fireEvent.change(screen.getByLabelText("UPC Number"), { target: { value: SECOND_UPC } });
      fireEvent.click(screen.getByRole("button", { name: "Submit UPC" }));
      fireEvent.click(screen.getByRole("button", { name: "Scanner" }));

      expect(getScanNextButton()).toBeNull();
      await readRawValues();
      expect(getScannedUpcs()).toEqual([FIRST_UPC, SECOND_UPC]);
    });
  });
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
    expect(getChosen("Scan speed")).toBe("10 per second");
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

    expect(getChosen("Scan speed")).toBe("10 per second");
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
      expect(getChosen("Scan speed")).toBe("10 per second");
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
    choose("Scan speed", "5 per second");
    expect(getChosen("Scan speed")).toBe("5 per second");
  });
});
