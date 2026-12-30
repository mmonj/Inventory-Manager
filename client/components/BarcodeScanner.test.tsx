// @vitest-environment jsdom
import React from "react";

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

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

function renderScanner() {
  return render(
    <Context.Provider value={{ STATIC_URL: "/static/" } as unknown as TContextValue}>
      <BarcodeScanner scanSuccessCallback={vi.fn()} scanErrorCallback={vi.fn()} />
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
