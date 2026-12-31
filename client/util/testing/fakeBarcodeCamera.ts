import { act } from "@testing-library/react";
import { vi } from "vitest";

import type { IZoomRange } from "@client/util/barcodeCamera";

// Stands in for the two things a scanner test can't have: a camera, and the `barcode-detector`
// package. A test file replaces the package with this module:
//   vi.mock("barcode-detector/ponyfill", () => import("@client/util/testing/fakeBarcodeCamera"));

interface IFakeCameraOptions {
  isPageTapped?: boolean;
  zoomRange?: IZoomRange;
}

interface IDetectedBarcode {
  rawValue: string;
}

interface IPendingRead {
  resolve: (barcodes: IDetectedBarcode[]) => void;
  reject: (error: Error) => void;
}

const pendingReads: IPendingRead[] = [];

export const ZXING_WASM_VERSION = "9.8.7";

export const requestedFormats: (string[] | undefined)[] = [];
export const readerFileUrls: string[] = [];

let isReaderDownloadable = true;
let readerModule: Promise<object> | null = null;

export function setIsReaderDownloadable(isDownloadable: boolean): void {
  isReaderDownloadable = isDownloadable;
}

/** Like the package, keeps the outcome of the first download, even when it failed. */
export function prepareZXingModule({
  overrides,
}: {
  overrides: { locateFile: (fileName: string, prefix: string) => string };
}): Promise<object> {
  if (readerModule === null) {
    readerFileUrls.push(overrides.locateFile("zxing_reader.wasm", ""));
    readerModule = isReaderDownloadable
      ? Promise.resolve({})
      : Promise.reject(new Error("Failed to fetch"));
  }
  return readerModule;
}

export function purgeZXingModule(): void {
  readerModule = null;
}

export class BarcodeDetector {
  constructor(options?: { formats?: string[] }) {
    requestedFormats.push(options?.formats);
  }

  detect(): Promise<IDetectedBarcode[]> {
    return new Promise((resolve, reject) => pendingReads.push({ resolve, reject }));
  }
}

export function getPendingReadCount(): number {
  return pendingReads.length;
}

async function finishNextRead(finish: (pendingRead: IPendingRead) => void): Promise<void> {
  // Moves the clock along by as little as it takes for the next read to start
  for (let waitedMs = 0; pendingReads.length === 0; waitedMs++) {
    if (waitedMs > 1000) throw new Error("The scanner isn't reading");

    if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(1);
    else await new Promise((resolve) => setTimeout(resolve, 1));
  }

  // Lets the scanner handle the outcome
  await act(async () => {
    finish(pendingReads.shift()!);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

/** Finishes the current read with these values, exactly as the package reports them. */
export function readRawValues(...rawValues: string[]): Promise<void> {
  return finishNextRead(({ resolve }) => resolve(rawValues.map((rawValue) => ({ rawValue }))));
}

/** The package reports a UPC with an extra leading zero. */
export function seeUpc(upc: string): Promise<void> {
  return readRawValues(`0${upc}`);
}

export function failRead(errorMessage: string): Promise<void> {
  return finishNextRead(({ reject }) => reject(new Error(errorMessage)));
}

/** Undone by `vi.unstubAllGlobals()` and `vi.restoreAllMocks()`. */
export function installFakeCamera({ isPageTapped = true, zoomRange }: IFakeCameraOptions = {}) {
  pendingReads.length = 0;
  requestedFormats.length = 0;
  readerFileUrls.length = 0;
  isReaderDownloadable = true;
  readerModule = null;

  const stopTrack = vi.fn();
  const applyConstraints = vi.fn((_constraints: { advanced: { zoom: number }[] }) =>
    Promise.resolve()
  );
  const tracks: FakeTrack[] = [];

  class FakeTrack extends EventTarget {
    readyState = "live";
    muted = false;
    applyConstraints = applyConstraints;
    getCapabilities = () => (zoomRange === undefined ? {} : { zoom: zoomRange });
    stop = () => {
      this.readyState = "ended";
      stopTrack();
    };
  }

  const getUserMedia = vi.fn((_constraints: MediaStreamConstraints) => {
    const track = new FakeTrack();
    tracks.push(track);
    const stream = { getTracks: () => [track], getVideoTracks: () => [track] };
    return Promise.resolve(stream as unknown as MediaStream);
  });
  vi.stubGlobal("navigator", {
    userActivation: { hasBeenActive: isPageTapped },
    mediaDevices: { getUserMedia },
  });

  // jsdom neither plays video, lays out the page nor draws on a canvas
  const isVideoPaused = vi.spyOn(HTMLMediaElement.prototype, "paused", "get");
  const playVideo = vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => {
    isVideoPaused.mockReturnValue(false);
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {
    isVideoPaused.mockReturnValue(true);
  });
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockImplementation(function (
    this: HTMLMediaElement
  ) {
    return this.srcObject ? 4 : 0;
  });
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(1920);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(1080);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => {},
  } as unknown as null);

  return {
    getUserMedia,
    stopTrack,
    playVideo,
    isVideoPlaying: () => !document.querySelector("video")!.paused,
    pauseVideo: () => void isVideoPaused.mockReturnValue(true),
    getOpenCameraCount: () => tracks.filter(({ readyState }) => readyState === "live").length,
    /** What the browser does when it takes the camera away. Calling `stop()` fires no event. */
    endCamera: () =>
      act(async () => {
        const track = tracks.at(-1)!;
        track.readyState = "ended";
        track.dispatchEvent(new Event("ended"));
        await Promise.resolve();
      }),
    setIsCameraMuted: (isMuted: boolean) =>
      act(async () => {
        const track = tracks.at(-1)!;
        track.muted = isMuted;
        track.dispatchEvent(new Event(isMuted ? "mute" : "unmute"));
        await Promise.resolve();
      }),
    getAppliedZooms: () => applyConstraints.mock.calls.map(([{ advanced }]) => advanced[0].zoom),
  };
}

/** Undone by `vi.restoreAllMocks()`. */
export function setIsPageHidden(isHidden: boolean): Promise<void> {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(isHidden ? "hidden" : "visible");
  return act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
  });
}
