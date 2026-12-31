import React, { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";

import Button from "react-bootstrap/Button";
import Nav from "react-bootstrap/Nav";

import { Context, reverse } from "@reactivated";

import { faCamera, faKeyboard } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { BarcodeCameraView } from "@client/components/BarcodeCameraView";
import { useLeavePrompt } from "@client/hooks/useLeavePrompt";
import { TScanErrorCallback, TScanSuccessCallback } from "@client/types";
import { loadBarcodeReader } from "@client/util/barcodeReader";

type TNavLinkType = "scanner" | "keyboard";

// Lets the phone be held far enough away for the camera to focus
const INITIAL_ZOOM = 1.5;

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
  const [scannerZoom, setScannerZoom] = useState(INITIAL_ZOOM);
  const [isStartPressed, setIsStartPressed] = useState(false);
  const isPageTapped = useSyncExternalStore(subscribeToNothing, hasPageBeenTapped, () => false);

  // Browsers only show the leave prompt once the page has been tapped, and scanning isn't a tap. So
  // on an untapped page, the camera waits for one.
  const isCameraAllowed = isStartPressed || isPageTapped;

  useLeavePrompt();

  // Started before the camera is, since signal in stores is unreliable. The camera view waits for
  // the same download and shows the error if it fails.
  useEffect(() => {
    loadBarcodeReader(djangoContext.STATIC_URL).catch(() => {});
  }, [djangoContext.STATIC_URL]);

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
          <BarcodeCameraView
            scanSuccessCallback={scanSuccessCallback}
            scanErrorCallback={scanErrorCallback}
            isPaused={isPaused}
            preferredZoom={scannerZoom}
            onZoomChange={setScannerZoom}
          />
        )}
        {activeNavLink === "keyboard" && (
          <ProductLoggerKeyboard scanSuccessCallback={scanSuccessCallback} />
        )}
      </div>
    </div>
  );
}
