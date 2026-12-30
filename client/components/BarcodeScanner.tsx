import React, { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";

import Button from "react-bootstrap/Button";
import Nav from "react-bootstrap/Nav";

import { Context, reverse } from "@reactivated";

import { faCamera, faKeyboard } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { TScanErrorCallback, TScanSuccessCallback } from "@client/types";

import { Html5QrcodeScanner, Html5QrcodeSupportedFormats } from "html5-qrcode";
import { Html5QrcodeScannerConfig } from "html5-qrcode/esm/html5-qrcode-scanner";

type TNavLinkType = "scanner" | "keyboard";

interface IScannerProps {
  scanSuccessCallback: TScanSuccessCallback;
  scanErrorCallback: TScanErrorCallback;
}

interface IHtml5PluginProps extends IScannerProps {
  scannerZoom: number;
  setScannerZoom: React.Dispatch<React.SetStateAction<number>>;
}

function ProductLoggerKeyboard({
  scanSuccessCallback,
}: {
  scanSuccessCallback: TScanSuccessCallback;
}) {
  const upcInputRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: React.FormEvent): Promise<void> {
    event.preventDefault();

    try {
      const result = await scanSuccessCallback(upcInputRef.current!.value);
      console.log("result:", result);
    } catch (error) {
      console.log("Error:", error);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      id="form-manual-upc"
      className="p-3"
      action={reverse("stock_tracker:log_product_scan")}
      method="POST"
    >
      <div className="mb-3">
        <label htmlFor="text-input-upc" className="form-label fw-semibold">
          UPC Number
        </label>
        <input
          ref={upcInputRef}
          id="text-input-upc"
          type="text"
          autoComplete="off"
          className="form-control form-control-lg"
          placeholder="Type a UPC number"
          minLength={12}
          maxLength={12}
          required
        />
      </div>
      <div id="error-manual-upc" className="alert alert-warning" role="alert" hidden></div>
      <Button type="submit" variant="primary" size="lg" className="w-100">
        <FontAwesomeIcon icon={faKeyboard} className="me-2" />
        Submit UPC
      </Button>
    </form>
  );
}

function Html5QrcodePlugin({
  scanSuccessCallback,
  scanErrorCallback,
  scannerZoom,
  setScannerZoom,
}: IHtml5PluginProps) {
  const djangoContext = useContext(Context);

  const scanSoundRef = useRef<HTMLAudioElement | null>(null);
  const scannerRef = useRef<Html5QrcodeScanner | null>(null);
  const lastSightingRef = useRef({ upc: "", timeSeenMs: 0 });

  const viewportElementId = "scanner-viewport-container";
  const scannerSliderSelector = "html5-qrcode-input-range-zoom";
  const sameUpcRescanDelayMs = 5000;

  function initialScanSuccessCallback(decodedText: string): void {
    const previousSighting = lastSightingRef.current;
    const timeSeenMs = Date.now();
    // Updated even when the scan is ignored, so a barcode held in view never scans twice
    lastSightingRef.current = { upc: decodedText, timeSeenMs };

    if (
      decodedText === previousSighting.upc &&
      timeSeenMs - previousSighting.timeSeenMs < sameUpcRescanDelayMs
    ) {
      return;
    }

    // The sound may need a download, so without signal it can stall or fail. The scan can't wait on it.
    scanSoundRef.current?.play().catch((error: unknown) => {
      console.error("Failed to play the scan sound. ", error);
    });
    console.log(`Sent ${decodedText} to scanSuccessCallback`);
    void scanSuccessCallback(decodedText);
  }

  // when component mounts
  useEffect(() => {
    scanSoundRef.current = new Audio(
      djangoContext.STATIC_URL + "public/stock_tracker/scan_sound.ogg"
    );

    const config: Html5QrcodeScannerConfig = {
      showZoomSliderIfSupported: true,
      defaultZoomValueIfSupported: 2.0,
      fps: 2,
      // qrbox: QrDimensionFunction,
      formatsToSupport: [Html5QrcodeSupportedFormats.UPC_A],
      useBarCodeDetectorIfSupported: true,
      videoConstraints: {
        facingMode: "environment",
      },
    };

    const scanner = new Html5QrcodeScanner(viewportElementId, config, true);
    scanner.render(initialScanSuccessCallback, scanErrorCallback);
    scannerRef.current = scanner;

    // cleanup function when component will unmount
    return () => {
      console.log("unmounted");
      scannerRef.current = null;
      setTimeout(() => {
        scanner.clear().catch((error) => {
          console.error("Failed to clear html5QrcodeScanner. ", error);
        });
      }, 1000);
    };
  }, []);

  // Some browsers/OSes reset applied camera constraints (e.g. zoom) once the video track is
  // backgrounded, so re-apply the current zoom whenever the tab/app becomes visible again. The
  // zoom slider element's displayed value is reset separately here too -- it's driven by its own
  // "input" event listener below, which only fires on user interaction, so it wouldn't otherwise
  // notice the browser silently resetting the underlying track's zoom.
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState !== "visible" || scannerRef.current === null) return;

      scannerRef.current
        .applyVideoConstraints({
          advanced: [{ zoom: scannerZoom }],
        } as unknown as MediaTrackConstraints)
        .then(() => {
          const inputElm = document.querySelector<HTMLInputElement>(scannerSliderSelector);
          if (inputElm !== null) {
            inputElm.value = String(scannerZoom);
          }
        })
        .catch((error: unknown) => {
          console.error("Failed to re-apply zoom after visibility change. ", error);
        });
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [scannerZoom, scannerSliderSelector]);

  // sync zoom state with scanner's zoom slider element
  useEffect(() => {
    function handleInput(e: Event) {
      const target = e.target as HTMLInputElement;
      setScannerZoom(Number(target.value));
    }

    const inputElm = document.querySelector<HTMLInputElement>(scannerSliderSelector);
    if (inputElm === null) return;

    inputElm.value = String(scannerZoom);

    inputElm.addEventListener("input", handleInput);
    return () => {
      inputElm.removeEventListener("input", handleInput);
    };
  }, [scannerZoom, scannerSliderSelector, setScannerZoom]);

  return <div id={viewportElementId} />;
}

function askBeforeLeaving(event: BeforeUnloadEvent): void {
  event.preventDefault();
}

function subscribeToNothing() {
  return () => {};
}

function hasPageBeenTapped(): boolean {
  // Missing in older browsers
  const userActivation = navigator.userActivation as UserActivation | undefined;
  return userActivation?.hasBeenActive ?? false;
}

export function BarcodeScanner(props: IScannerProps) {
  const [activeNavLink, setActiveNavLink] = useState<TNavLinkType>("scanner");
  const [scannerZoom, setScannerZoom] = useState(2);
  const [isStartPressed, setIsStartPressed] = useState(false);
  const isPageTapped = useSyncExternalStore(subscribeToNothing, hasPageBeenTapped, () => false);

  // Browsers only show the leave prompt once the page has been tapped, and scanning isn't a tap. So
  // on an untapped page, the camera waits for one.
  const isCameraAllowed = isStartPressed || isPageTapped;

  // Covers every way of leaving the page (Back, any link, reload), so links need no guards of their own
  useEffect(() => {
    window.addEventListener("beforeunload", askBeforeLeaving);
    return () => {
      window.removeEventListener("beforeunload", askBeforeLeaving);
    };
  }, []);

  return (
    <div>
      <Nav className="justify-content-center mb-3" variant="pills">
        <Nav.Item>
          <Nav.Link
            eventKey="scanner"
            active={activeNavLink === "scanner"}
            onClick={() => setActiveNavLink(() => "scanner")}
            className="d-flex align-items-center"
          >
            <FontAwesomeIcon icon={faCamera} className="me-2" />
            Scanner
          </Nav.Link>
        </Nav.Item>
        <Nav.Item>
          <Nav.Link
            eventKey="keyboard"
            active={activeNavLink === "keyboard"}
            onClick={() => setActiveNavLink(() => "keyboard")}
            className="d-flex align-items-center"
          >
            <FontAwesomeIcon icon={faKeyboard} className="me-2" />
            Keyboard
          </Nav.Link>
        </Nav.Item>
      </Nav>

      <div className="mt-3">
        {activeNavLink === "scanner" && !isCameraAllowed && (
          <div className="p-3">
            <Button
              type="button"
              variant="primary"
              size="lg"
              className="w-100"
              onClick={() => setIsStartPressed(true)}
            >
              <FontAwesomeIcon icon={faCamera} className="me-2" />
              Start scanning
            </Button>
          </div>
        )}
        {activeNavLink === "scanner" && isCameraAllowed && (
          <Html5QrcodePlugin {...props} scannerZoom={scannerZoom} setScannerZoom={setScannerZoom} />
        )}
        {activeNavLink === "keyboard" && (
          <ProductLoggerKeyboard scanSuccessCallback={props.scanSuccessCallback} />
        )}
      </div>
    </div>
  );
}
