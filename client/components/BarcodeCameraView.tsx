/// <reference types="vite/client" />
import React, { useContext, useEffect, useRef, useState } from "react";

import { Context } from "@reactivated";

import { ErrorAlert } from "@client/components/ErrorAlert";
import { TScanErrorCallback, TScanSuccessCallback } from "@client/types";
import {
  IZoomRange,
  applyZoom,
  closeCamera,
  copyCrosshairsArea,
  getZoomRange,
  limitZoom,
  openRearCamera,
} from "@client/util/barcodeCamera";
import { TBarcodeReader, loadBarcodeReader, readUpc } from "@client/util/barcodeReader";

import "@client/scss/barcode_camera_view.scss";

const MAX_READS_PER_SECOND = 15;
const SAME_UPC_RESCAN_DELAY_MS = 5000;
const FLASH_DURATION_MS = 500;

const CAMERA_ERROR_MESSAGE =
  "The camera couldn't be started. Check that this site is allowed to use it, then reload the page. You can still type UPCs on the Keyboard tab.";
const READER_ERROR_MESSAGE =
  "The barcode reader couldn't be loaded. Check your signal, then reload the page. You can still type UPCs on the Keyboard tab.";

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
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
    let stream: MediaStream | null = null;
    let nextReadTimeoutId: number | undefined;

    // A function, since TypeScript doesn't expect the variable to change during an await
    function isStopped(): boolean {
      return hasStopped;
    }

    function stop(): void {
      hasStopped = true;
      window.clearTimeout(nextReadTimeoutId);
      if (stream !== null) closeCamera(stream);
      video.srcObject = null;
    }

    function fail(message: string, error: unknown): void {
      if (isStopped()) return;
      console.error(message, error);
      stop();
      setZoomableCamera(null);
      setErrorMessage(message);
    }

    async function startCamera(): Promise<void> {
      const openedStream = await openRearCamera();
      // The view may have closed while the camera was starting
      if (isStopped()) {
        closeCamera(openedStream);
        return;
      }

      stream = openedStream;
      video.srcObject = openedStream;
      await video.play();
      if (isStopped()) return;

      const [track] = openedStream.getVideoTracks();
      const zoomRange = getZoomRange(track);
      setZoomableCamera(zoomRange === null ? null : { track, zoomRange });
    }

    async function readFrame(barcodeReader: TBarcodeReader): Promise<void> {
      const startTimeMs = performance.now();
      let upc: string | null = null;

      try {
        if (!latestPropsRef.current.isPaused && copyCrosshairsArea(video, crosshairs, canvas)) {
          upc = await readUpc(barcodeReader, canvas);
          if (import.meta.env.DEV) showReadTime(performance.now() - startTimeMs, video);
        }
      } catch (error) {
        if (!isStopped() && !latestPropsRef.current.isPaused) {
          latestPropsRef.current.scanErrorCallback(
            error instanceof Error ? error.message : String(error)
          );
        }
      }
      if (isStopped()) return;

      // Scheduled only now, so reads never overlap
      const elapsedMs = performance.now() - startTimeMs;
      nextReadTimeoutId = window.setTimeout(
        () => void readFrame(barcodeReader),
        Math.max(0, 1000 / MAX_READS_PER_SECOND - elapsedMs)
      );

      // Scanning may have been paused during the read
      if (upc !== null && !latestPropsRef.current.isPaused) handleSighting(upc);
    }

    async function startScanning(): Promise<void> {
      const cameraStart = startCamera().catch((error: unknown) => {
        fail(CAMERA_ERROR_MESSAGE, error);
      });

      try {
        const barcodeReader = await loadBarcodeReader(djangoContext.STATIC_URL);
        await cameraStart;
        if (!isStopped()) await readFrame(barcodeReader);
      } catch (error) {
        fail(READER_ERROR_MESSAGE, error);
      }
    }

    void startScanning();
    return stop;
  }, [djangoContext.STATIC_URL]);

  useEffect(() => {
    if (zoomableCamera === null) return;
    const { track, zoomRange } = zoomableCamera;

    function applyPreferredZoom(): void {
      void applyZoom(track, limitZoom(preferredZoom, zoomRange));
    }

    // Some browsers reset the zoom while the page is hidden
    function handleVisibilityChange(): void {
      if (document.visibilityState === "visible") applyPreferredZoom();
    }

    applyPreferredZoom();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [zoomableCamera, preferredZoom]);

  const shownZoom =
    zoomableCamera === null ? null : limitZoom(preferredZoom, zoomableCamera.zoomRange);

  if (errorMessage !== null) {
    return <ErrorAlert errorMessages={[errorMessage]} />;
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
