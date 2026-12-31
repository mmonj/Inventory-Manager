import React from "react";

import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Modal from "react-bootstrap/Modal";

import { IZoomRange, limitZoom } from "@client/util/barcodeCamera";
import {
  IScannerSettings,
  READS_PER_SECOND_OPTIONS,
  SCAN_AREA_WIDTHS,
  TScanAreaWidth,
} from "@client/util/scannerSettings";

const SCAN_AREA_WIDTH_LABELS: Record<TScanAreaWidth, string> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
};

interface Props {
  isOpen: boolean;
  settings: IScannerSettings;
  /** Null when the camera can't zoom. */
  zoomRange: IZoomRange | null;
  /** Changes apply and are saved right away. */
  onChange: (changedSettings: Partial<IScannerSettings>) => void;
  onReset: () => void;
  onHide: () => void;
}

export function ScannerSettingsModal({
  isOpen,
  settings,
  zoomRange,
  onChange,
  onReset,
  onHide,
}: Props) {
  const shownDefaultZoom = zoomRange === null ? null : limitZoom(settings.defaultZoom, zoomRange);

  function handleReset(): void {
    if (confirm("Reset all scanner settings to defaults?")) onReset();
  }

  return (
    <Modal show={isOpen} onHide={onHide} centered aria-labelledby="scanner-settings-title">
      <Modal.Header>
        <Modal.Title id="scanner-settings-title">Scanner settings</Modal.Title>
      </Modal.Header>
      <Modal.Body className="d-flex flex-column gap-4">
        <Form.Group controlId="scan-speed">
          <Form.Label className="fw-semibold">Scan speed</Form.Label>
          <Form.Select
            value={settings.readsPerSecond}
            onChange={(event) => onChange({ readsPerSecond: Number(event.target.value) })}
          >
            {READS_PER_SECOND_OPTIONS.map((readsPerSecond) => (
              <option key={readsPerSecond} value={readsPerSecond}>
                {readsPerSecond} per second
              </option>
            ))}
          </Form.Select>
          <Form.Text>Lower saves battery. Slower phones may not reach the higher speeds.</Form.Text>
        </Form.Group>

        {zoomRange !== null && shownDefaultZoom !== null && (
          <Form.Group controlId="default-zoom">
            <div className="d-flex justify-content-between">
              <Form.Label className="fw-semibold">Default zoom</Form.Label>
              <span aria-hidden="true">{shownDefaultZoom.toFixed(1)}x</span>
            </div>
            <Form.Range
              min={zoomRange.min}
              max={zoomRange.max}
              step={zoomRange.step}
              value={shownDefaultZoom}
              aria-valuetext={`${shownDefaultZoom.toFixed(1)}x`}
              onChange={(event) => onChange({ defaultZoom: Number(event.target.value) })}
            />
          </Form.Group>
        )}

        <Form.Group controlId="scan-area-width">
          <Form.Label className="fw-semibold">Scan area width</Form.Label>
          <Form.Select
            value={settings.scanAreaWidth}
            onChange={(event) => onChange({ scanAreaWidth: event.target.value as TScanAreaWidth })}
          >
            {SCAN_AREA_WIDTHS.map((scanAreaWidth) => (
              <option key={scanAreaWidth} value={scanAreaWidth}>
                {SCAN_AREA_WIDTH_LABELS[scanAreaWidth]}
              </option>
            ))}
          </Form.Select>
        </Form.Group>

        <div className="d-flex flex-column gap-3">
          <Form.Check
            type="switch"
            id="scan-sound"
            label="Scan sound"
            checked={settings.isSoundOn}
            onChange={(event) => onChange({ isSoundOn: event.target.checked })}
          />
          <div>
            <Form.Check
              type="switch"
              id="double-check-scans"
              label="Double-check scans"
              aria-describedby="double-check-scans-hint"
              checked={settings.isDoubleCheckOn}
              onChange={(event) => onChange({ isDoubleCheckOn: event.target.checked })}
            />
            <Form.Text id="double-check-scans-hint">
              Reads each barcode twice to avoid reading it incorrectly. Slightly slower.
            </Form.Text>
          </div>
          <div>
            <Form.Check
              type="switch"
              id="pause-after-scan"
              label="Pause after each scan"
              aria-describedby="pause-after-scan-hint"
              checked={settings.isPauseAfterScanOn}
              onChange={(event) => onChange({ isPauseAfterScanOn: event.target.checked })}
            />
            <Form.Text id="pause-after-scan-hint">
              Freezes the picture until you tap Scan Next. Helps when barcodes are close together.
            </Form.Text>
          </div>
        </div>
      </Modal.Body>
      <Modal.Footer className="justify-content-between">
        <Button type="button" variant="outline-secondary" onClick={handleReset}>
          Reset to defaults
        </Button>
        <Button type="button" variant="primary" onClick={onHide}>
          Close
        </Button>
      </Modal.Footer>
    </Modal>
  );
}
