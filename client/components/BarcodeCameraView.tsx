/// <reference types="vite/client" />
import React, { useContext, useEffect, useRef, useState } from "react";

import Button from "react-bootstrap/Button";

import { Context } from "@reactivated";

import { faCog } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { ErrorAlert } from "@client/components/ErrorAlert";
import { ScannerSettingsModal } from "@client/components/ScannerSettingsModal";
import { StartScanningButton } from "@client/components/StartScanningButton";
import { useScreenWakeLock } from "@client/hooks/useScreenWakeLock";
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
import { DEFAULT_SCANNER_SETTINGS, IScannerSettings } from "@client/util/scannerSettings";
import { vibrate } from "@client/util/vibration";

import "@client/scss/barcode_camera_view.scss";

const SAME_UPC_RESCAN_DELAY_MS = 5000;
const DOUBLE_CHECK_WINDOW_MS = 1000;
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
  playScanSound: () => void;
  isPaused: boolean;
  // Kept by the parent, so it outlives this view
  preferredZoom: number;
  onZoomChange: (zoom: number) => void;
  settings: IScannerSettings;
  onSettingsChange: (changedSettings: Partial<IScannerSettings>) => void;
}

export function BarcodeCameraView({
  scanSuccessCallback,
  scanErrorCallback,
  playScanSound,
  isPaused,
  preferredZoom,
  onZoomChange,
  settings,
  onSettingsChange,
}: Props) {
  const djangoContext = useContext(Context);
  const [problem, setProblem] = useState<IProblem | null>(null);
  // Changing it starts the camera and the reader over
  const [startCount, setStartCount] = useState(0);
  const [zoomableCamera, setZoomableCamera] = useState<IZoomableCamera | null>(null);
  const [isFlashing, setIsFlashing] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const crosshairsRef = useRef<HTMLDivElement>(null);
  const readTimeRef = useRef<HTMLDivElement>(null);
  const flashTimeoutIdRef = useRef<number | undefined>(undefined);
  const lastSightingRef = useRef({ upc: "", timeSeenMs: 0 });
  // Unlike a sighting, it may still be waiting for the double-check
  const lastReadRef = useRef({ upc: "", timeSeenMs: 0 });

  useScreenWakeLock(settings.isScreenKeptOn && problem === null);

  // Lets the camera, which is only started once, use the props of the latest render
  const latestProps = {
    scanSuccessCallback,
    scanErrorCallback,
    playScanSound,
    isPaused: isPaused || isSettingsOpen,
    settings,
  };
  const latestPropsRef = useRef(latestProps);
  useEffect(() => {
    latestPropsRef.current = latestProps;
  });

  function flashCrosshairs(): void {
    window.clearTimeout(flashTimeoutIdRef.current);
    setIsFlashing(true);
    flashTimeoutIdRef.current = window.setTimeout(() => setIsFlashing(false), FLASH_DURATION_MS);
  }

  useEffect(() => () => window.clearTimeout(flashTimeoutIdRef.current), []);

  function handleSighting(upc: string): void {
    const previousSighting = lastSightingRef.current;
    const previousRead = lastReadRef.current;
    const timeSeenMs = Date.now();
    lastReadRef.current = { upc, timeSeenMs };

    const isStillInView =
      upc === previousSighting.upc &&
      timeSeenMs - previousSighting.timeSeenMs < SAME_UPC_RESCAN_DELAY_MS;
    const isDoubleChecked =
      upc === previousRead.upc && timeSeenMs - previousRead.timeSeenMs <= DOUBLE_CHECK_WINDOW_MS;

    if (!isStillInView && latestPropsRef.current.settings.isDoubleCheckOn && !isDoubleChecked) {
      return;
    }

    // Updated even when the scan is ignored, so a barcode held in view never scans twice
    lastSightingRef.current = { upc, timeSeenMs };
    if (isStillInView) return;

    flashCrosshairs();
    if (latestPropsRef.current.settings.isSoundOn) latestPropsRef.current.playScanSound();
    if (latestPropsRef.current.settings.isVibrationOn) vibrate();
    void latestPropsRef.current.scanSuccessCallback(upc);
  }

  function showReadTime(readTimeMs: number, video: HTMLVideoElement): void {
    // Written directly, since rendering on every read would slow down what's being measured
    if (readTimeRef.current === null) return;
    readTimeRef.current.textContent = `Read time: ${readTimeMs.toFixed(0)} ms (camera ${video.videoWidth}x${video.videoHeight})`;
  }

  useEffect(() => {
    const video = videoRef.current!;
    const crosshairs = crosshairsRef.current!;
    const canvas = document.createElement("canvas");
    let hasStopped = false;
    let barcodeReader: TBarcodeReader | null = null;
    // Whether the video shows what the camera sees now, and not a frame from before the page was hidden
    let isVideoCurrent = false;
    let timesHidden = 0;
    let isReading = false;
    let nextReadTimeoutId: number | undefined;

    function isReadingAllowed(): boolean {
      return !hasStopped && !latestPropsRef.current.isPaused;
    }

    function stop(): void {
      hasStopped = true;
      window.clearTimeout(nextReadTimeoutId);
      endCameraSession();
    }

    function fail(newProblem: IProblem, error: unknown): void {
      if (hasStopped) return;
      console.error(newProblem.message ?? "The camera couldn't be restarted.", error);
      stop();
      setZoomableCamera(null);
      setIsSettingsOpen(false);
      setProblem(newProblem);
    }

    /** Safe to call at any time: there's never more than one read under way or scheduled. */
    function scheduleNextRead(delayMs: number): void {
      window.clearTimeout(nextReadTimeoutId);
      if (hasStopped || isReading || !isVideoCurrent || barcodeReader === null) return;

      const loadedReader = barcodeReader;
      nextReadTimeoutId = window.setTimeout(() => void readFrame(loadedReader), delayMs);
    }

    async function readFrame(loadedReader: TBarcodeReader): Promise<void> {
      const startTimeMs = performance.now();
      const timesHiddenAtStart = timesHidden;
      let upc: string | null = null;
      isReading = true;

      // The scanner may have been closed or paused during the read, or the page hidden
      function isOutcomeWanted(): boolean {
        return isReadingAllowed() && timesHidden === timesHiddenAtStart;
      }

      try {
        if (isReadingAllowed() && copyCrosshairsArea(video, crosshairs, canvas)) {
          upc = await readUpc(loadedReader, canvas);
          if (import.meta.env.DEV) showReadTime(performance.now() - startTimeMs, video);
        }
      } catch (error) {
        if (isOutcomeWanted()) {
          latestPropsRef.current.scanErrorCallback(
            error instanceof Error ? error.message : String(error)
          );
        }
      }

      isReading = false;
      const elapsedMs = performance.now() - startTimeMs;
      const { readsPerSecond } = latestPropsRef.current.settings;
      scheduleNextRead(Math.max(0, 1000 / readsPerSecond - elapsedMs));

      if (upc !== null && isOutcomeWanted()) handleSighting(upc);
    }

    const endCameraSession = startCameraSession({
      video,
      onPlaying: (track) => {
        const zoomRange = getZoomRange(track);
        // A new object every time, so the zoom is set again
        setZoomableCamera(zoomRange === null ? null : { track, zoomRange });

        isVideoCurrent = true;
        scheduleNextRead(0);
      },
      onPageHidden: () => {
        isVideoCurrent = false;
        timesHidden++;
        window.clearTimeout(nextReadTimeoutId);
      },
      onFailure: (error, wasPlaying) => {
        // A restart may fail only because browsers want a tap first, so just ask for one
        const message = wasPlaying ? null : getCameraErrorMessage(error);
        fail({ solution: "start scanning", message }, error);
      },
    });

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

  function handleSettingsChange(changedSettings: Partial<IScannerSettings>): void {
    onSettingsChange(changedSettings);
    if (changedSettings.defaultZoom !== undefined) onZoomChange(changedSettings.defaultZoom);

    // Shows that it works, for example that the phone isn't muted
    if (changedSettings.isSoundOn === true) playScanSound();
    if (changedSettings.isVibrationOn === true) vibrate();
  }

  function resetSettings(): void {
    onSettingsChange(DEFAULT_SCANNER_SETTINGS);
    onZoomChange(DEFAULT_SCANNER_SETTINGS.defaultZoom);
  }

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
            `barcode-camera-view__crosshairs barcode-camera-view__crosshairs--${settings.crosshairsWidth}` +
            (isFlashing ? " barcode-camera-view__crosshairs--read" : "")
          }
        />
        <button
          type="button"
          className="barcode-camera-view__settings-button"
          aria-label="Scanner settings"
          onClick={() => setIsSettingsOpen(true)}
        >
          <FontAwesomeIcon icon={faCog} />
        </button>
      </div>

      <ScannerSettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        zoomRange={zoomableCamera?.zoomRange ?? null}
        onChange={handleSettingsChange}
        onReset={resetSettings}
        onHide={() => setIsSettingsOpen(false)}
      />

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
