/// <reference types="vite/client" />
import React, { useContext, useEffect, useRef, useState } from "react";

import Button from "react-bootstrap/Button";

import { Context } from "@reactivated";

import { ErrorAlert } from "@client/components/ErrorAlert";
import { StartScanningButton } from "@client/components/StartScanningButton";
import { TScanErrorCallback, TScanSuccessCallback } from "@client/types";
import {
  IZoomRange,
  applyZoom,
  copyCrosshairsArea,
  getCameraErrorMessage,
  getZoomRange,
  limitZoom,
} from "@client/util/barcodeCamera";
import { TBarcodeReader, loadBarcodeReader, readUpc } from "@client/util/barcodeReader";
import { startCameraSession } from "@client/util/cameraSession";

import "@client/scss/barcode_camera_view.scss";

const MAX_READS_PER_SECOND = 15;
const SAME_UPC_RESCAN_DELAY_MS = 5000;
const FLASH_DURATION_MS = 500;

const READER_ERROR_MESSAGE =
  "The barcode reader couldn't be loaded. Check your signal, then tap Retry.";
const KEYBOARD_TAB_HINT = "You can still type UPCs on the Keyboard tab.";

interface IProblem {
  solution: "start scanning" | "retry";
  // Left out when a tap on Start scanning is probably all it takes
  message: string | null;
}

interface IZoomableCamera {
  track: MediaStreamTrack;
  zoomRange: IZoomRange;
}

interface Props {
  scanSuccessCallback: TScanSuccessCallback;
  scanErrorCallback: TScanErrorCallback;
  isPaused: boolean;
  // Kept by the parent, so it outlives this view
  preferredZoom: number;
  onZoomChange: (zoom: number) => void;
}

export function BarcodeCameraView({
  scanSuccessCallback,
  scanErrorCallback,
  isPaused,
  preferredZoom,
  onZoomChange,
}: Props) {
  const djangoContext = useContext(Context);
  const [problem, setProblem] = useState<IProblem | null>(null);
  // Changing it starts the camera and the reader over
  const [startCount, setStartCount] = useState(0);
  const [zoomableCamera, setZoomableCamera] = useState<IZoomableCamera | null>(null);
  const [isFlashing, setIsFlashing] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const crosshairsRef = useRef<HTMLDivElement>(null);
  const readTimeRef = useRef<HTMLDivElement>(null);
  const scanSoundRef = useRef<HTMLAudioElement | null>(null);
  const flashTimeoutIdRef = useRef<number | undefined>(undefined);
  const lastSightingRef = useRef({ upc: "", timeSeenMs: 0 });

  // Lets the camera, which is only started once, use the props of the latest render
  const latestPropsRef = useRef({ scanSuccessCallback, scanErrorCallback, isPaused });
  useEffect(() => {
    latestPropsRef.current = { scanSuccessCallback, scanErrorCallback, isPaused };
  });

  function flashCrosshairs(): void {
    window.clearTimeout(flashTimeoutIdRef.current);
    setIsFlashing(true);
    flashTimeoutIdRef.current = window.setTimeout(() => setIsFlashing(false), FLASH_DURATION_MS);
  }

  useEffect(() => () => window.clearTimeout(flashTimeoutIdRef.current), []);

  function handleSighting(upc: string): void {
    const previousSighting = lastSightingRef.current;
    const timeSeenMs = Date.now();
    // Updated even when the scan is ignored, so a barcode held in view never scans twice
    lastSightingRef.current = { upc, timeSeenMs };

    if (
      upc === previousSighting.upc &&
      timeSeenMs - previousSighting.timeSeenMs < SAME_UPC_RESCAN_DELAY_MS
    ) {
      return;
    }

    flashCrosshairs();
    // The sound may need a download, so without signal it can stall or fail. The scan can't wait on it.
    scanSoundRef.current?.play().catch((error: unknown) => {
      console.error("Failed to play the scan sound. ", error);
    });
    void latestPropsRef.current.scanSuccessCallback(upc);
  }

  function showReadTime(readTimeMs: number, video: HTMLVideoElement): void {
    // Written directly, since rendering 15 times a second would slow down what's being measured
    if (readTimeRef.current === null) return;
    readTimeRef.current.textContent = `Read time: ${readTimeMs.toFixed(0)} ms (camera ${video.videoWidth}x${video.videoHeight})`;
  }

  useEffect(() => {
    scanSoundRef.current = new Audio(
      djangoContext.STATIC_URL + "public/stock_tracker/scan_sound.mp3"
    );
  }, [djangoContext.STATIC_URL]);

  useEffect(() => {
    const video = videoRef.current!;
    const crosshairs = crosshairsRef.current!;
    const canvas = document.createElement("canvas");
    let hasStopped = false;
    let barcodeReader: TBarcodeReader | null = null;
    let isReading = false;
    let nextReadTimeoutId: number | undefined;

    // Checked again after a read, since any of these may have changed during it
    function isReadingAllowed(): boolean {
      return (
        !hasStopped && !latestPropsRef.current.isPaused && document.visibilityState !== "hidden"
      );
    }

    function stop(): void {
      hasStopped = true;
      window.clearTimeout(nextReadTimeoutId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      endCameraSession();
    }

    function fail(newProblem: IProblem, error: unknown): void {
      if (hasStopped) return;
      console.error(newProblem.message ?? "The camera couldn't be restarted.", error);
      stop();
      setZoomableCamera(null);
      setProblem(newProblem);
    }

    /** Safe to call at any time: there's never more than one read under way or scheduled. */
    function scheduleNextRead(delayMs: number): void {
      window.clearTimeout(nextReadTimeoutId);
      if (hasStopped || isReading || barcodeReader === null) return;
      if (document.visibilityState === "hidden") return;

      const loadedReader = barcodeReader;
      nextReadTimeoutId = window.setTimeout(() => void readFrame(loadedReader), delayMs);
    }

    async function readFrame(loadedReader: TBarcodeReader): Promise<void> {
      const startTimeMs = performance.now();
      let upc: string | null = null;
      isReading = true;

      try {
        if (isReadingAllowed() && copyCrosshairsArea(video, crosshairs, canvas)) {
          upc = await readUpc(loadedReader, canvas);
          if (import.meta.env.DEV) showReadTime(performance.now() - startTimeMs, video);
        }
      } catch (error) {
        if (isReadingAllowed()) {
          latestPropsRef.current.scanErrorCallback(
            error instanceof Error ? error.message : String(error)
          );
        }
      }

      isReading = false;
      const elapsedMs = performance.now() - startTimeMs;
      scheduleNextRead(Math.max(0, 1000 / MAX_READS_PER_SECOND - elapsedMs));

      if (upc !== null && isReadingAllowed()) handleSighting(upc);
    }

    function handleVisibilityChange(): void {
      if (document.visibilityState === "hidden") window.clearTimeout(nextReadTimeoutId);
      else scheduleNextRead(0);
    }

    const endCameraSession = startCameraSession({
      video,
      onPlaying: (track) => {
        const zoomRange = getZoomRange(track);
        // A new object every time, so the zoom is set again
        setZoomableCamera(zoomRange === null ? null : { track, zoomRange });
      },
      onFailure: (error, wasPlaying) => {
        // A restart may fail only because browsers want a tap first, so just ask for one
        const message = wasPlaying ? null : getCameraErrorMessage(error);
        fail({ solution: "start scanning", message }, error);
      },
    });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    loadBarcodeReader(djangoContext.STATIC_URL).then(
      (loadedReader) => {
        barcodeReader = loadedReader;
        scheduleNextRead(0);
      },
      (error: unknown) => fail({ solution: "retry", message: READER_ERROR_MESSAGE }, error)
    );

    return stop;
  }, [djangoContext.STATIC_URL, startCount]);

  useEffect(() => {
    if (zoomableCamera === null) return;
    const { track, zoomRange } = zoomableCamera;
    void applyZoom(track, limitZoom(preferredZoom, zoomRange));
  }, [zoomableCamera, preferredZoom]);

  const shownZoom =
    zoomableCamera === null ? null : limitZoom(preferredZoom, zoomableCamera.zoomRange);

  function startOver(): void {
    setProblem(null);
    setStartCount((count) => count + 1);
  }

  if (problem !== null) {
    return (
      <div>
        {problem.message !== null && (
          <ErrorAlert errorMessages={[problem.message, KEYBOARD_TAB_HINT]} />
        )}
        {problem.solution === "retry" ? (
          <Button type="button" variant="primary" size="lg" className="w-100" onClick={startOver}>
            Retry
          </Button>
        ) : (
          <StartScanningButton onClick={startOver} />
        )}
      </div>
    );
  }

  return (
    <div>
      <div className="barcode-camera-view">
        <video
          ref={videoRef}
          className="barcode-camera-view__video"
          aria-label="Camera preview"
          muted
          playsInline
        />
        <div
          ref={crosshairsRef}
          className={
            "barcode-camera-view__crosshairs" +
            (isFlashing ? " barcode-camera-view__crosshairs--read" : "")
          }
        />
      </div>

      {zoomableCamera !== null && shownZoom !== null && (
        <label className="d-flex align-items-center gap-3 mt-3 px-2">
          Zoom
          <input
            type="range"
            className="form-range"
            min={zoomableCamera.zoomRange.min}
            max={zoomableCamera.zoomRange.max}
            step={zoomableCamera.zoomRange.step}
            value={shownZoom}
            aria-valuetext={`${shownZoom.toFixed(1)}x`}
            onChange={(event) => onZoomChange(Number(event.target.value))}
          />
          <span className="barcode-camera-view__zoom-reading" aria-hidden="true">
            {shownZoom.toFixed(1)}x
          </span>
        </label>
      )}

      {import.meta.env.DEV && (
        <div ref={readTimeRef} className="small text-center text-secondary mt-2" />
      )}
    </div>
  );
}
