import React, { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";

import Button from "react-bootstrap/Button";
import Nav from "react-bootstrap/Nav";

import { Context, reverse } from "@reactivated";

import { faCamera, faKeyboard } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { BarcodeCameraView, ISighting } from "@client/components/BarcodeCameraView";
import { StartScanningButton } from "@client/components/StartScanningButton";
import { useLeavePrompt } from "@client/hooks/useLeavePrompt";
import { useScanSound } from "@client/hooks/useScanSound";
import { TScanErrorCallback, TScanSuccessCallback } from "@client/types";
import { loadBarcodeReader } from "@client/util/barcodeReader";
import {
  IScannerSettings,
  loadScannerSettings,
  saveScannerSettings,
} from "@client/util/scannerSettings";

type TNavLinkType = "scanner" | "keyboard";

interface IScannerProps {
  scanSuccessCallback: TScanSuccessCallback;
  scanErrorCallback: TScanErrorCallback;
  /** Stops reading barcodes but leaves the camera on, so scanning can continue right away. */
  isPaused?: boolean;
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

function subscribeToNothing() {
  return () => {};
}

function hasPageBeenTapped(): boolean {
  // Missing in older browsers
  const userActivation = navigator.userActivation as UserActivation | undefined;
  return userActivation?.hasBeenActive ?? false;
}

export function BarcodeScanner({
  scanSuccessCallback,
  scanErrorCallback,
  isPaused = false,
}: IScannerProps) {
  const djangoContext = useContext(Context);
  const [activeNavLink, setActiveNavLink] = useState<TNavLinkType>("scanner");
  // Nothing in the server's render depends on the settings, so loading them can't cause a mismatch
  const [settings, setSettings] = useState(loadScannerSettings);
  const [scannerZoom, setScannerZoom] = useState(settings.defaultZoom);
  const lastSightingRef = useRef<ISighting>({ upc: "", timeSeenMs: 0 });
  const [isStartPressed, setIsStartPressed] = useState(false);
  const isPageTapped = useSyncExternalStore(subscribeToNothing, hasPageBeenTapped, () => false);

  // Browsers only show the leave prompt once the page has been tapped, and scanning isn't a tap. So
  // on an untapped page, the camera waits for one.
  const isCameraAllowed = isStartPressed || isPageTapped;

  useLeavePrompt();
  const playScanSound = useScanSound(djangoContext.STATIC_URL);

  // Started before the camera is, since signal in stores is unreliable. The camera view waits for
  // the same download and shows the error if it fails.
  useEffect(() => {
    loadBarcodeReader(djangoContext.STATIC_URL).catch(() => {});
  }, [djangoContext.STATIC_URL]);

  function changeSettings(changedSettings: Partial<IScannerSettings>): void {
    setSettings({ ...settings, ...changedSettings });
    if (changedSettings.defaultZoom !== undefined) setScannerZoom(changedSettings.defaultZoom);
    saveScannerSettings(changedSettings);
  }

  return (
    <div>
      <Nav className="justify-content-center mb-1" variant="pills">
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

      <div>
        {activeNavLink === "scanner" && !isCameraAllowed && (
          <StartScanningButton onClick={() => setIsStartPressed(true)} />
        )}
        {activeNavLink === "scanner" && isCameraAllowed && (
          <BarcodeCameraView
            scanSuccessCallback={scanSuccessCallback}
            scanErrorCallback={scanErrorCallback}
            playScanSound={playScanSound}
            isPaused={isPaused}
            preferredZoom={scannerZoom}
            onZoomChange={setScannerZoom}
            lastSightingRef={lastSightingRef}
            settings={settings}
            onSettingsChange={changeSettings}
          />
        )}
        {activeNavLink === "keyboard" && (
          <ProductLoggerKeyboard scanSuccessCallback={scanSuccessCallback} />
        )}
      </div>
    </div>
  );
}
