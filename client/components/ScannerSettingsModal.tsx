import React from "react";

import Button from "react-bootstrap/Button";
import Form from "react-bootstrap/Form";
import Modal from "react-bootstrap/Modal";

import { canKeepScreenOn } from "@client/hooks/useScreenWakeLock";
import { IZoomRange, limitZoom } from "@client/util/barcodeCamera";
import {
  CROSSHAIRS_WIDTHS,
  IScannerSettings,
  READS_PER_SECOND_OPTIONS,
  TCrosshairsWidth,
} from "@client/util/scannerSettings";
import { canVibrate } from "@client/util/vibration";

const CROSSHAIRS_WIDTH_LABELS: Record<TCrosshairsWidth, string> = {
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

        <Form.Group controlId="crosshairs-width">
          <Form.Label className="fw-semibold">Crosshairs width</Form.Label>
          <Form.Select
            value={settings.crosshairsWidth}
            onChange={(event) =>
              onChange({ crosshairsWidth: event.target.value as TCrosshairsWidth })
            }
          >
            {CROSSHAIRS_WIDTHS.map((crosshairsWidth) => (
              <option key={crosshairsWidth} value={crosshairsWidth}>
                {CROSSHAIRS_WIDTH_LABELS[crosshairsWidth]}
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
          {canVibrate() && (
            <Form.Check
              type="switch"
              id="vibrate-on-scan"
              label="Vibrate on scan"
              checked={settings.isVibrationOn}
              onChange={(event) => onChange({ isVibrationOn: event.target.checked })}
            />
          )}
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
              Reads each barcode twice to avoid wrong UPCs. Slightly slower.
            </Form.Text>
          </div>
          {canKeepScreenOn() && (
            <div>
              <Form.Check
                type="switch"
                id="keep-screen-on"
                label="Keep screen on"
                aria-describedby="keep-screen-on-hint"
                checked={settings.isScreenKeptOn}
                onChange={(event) => onChange({ isScreenKeptOn: event.target.checked })}
              />
              <Form.Text id="keep-screen-on-hint">
                While the camera is on. Uses more battery.
              </Form.Text>
            </div>
          )}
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
