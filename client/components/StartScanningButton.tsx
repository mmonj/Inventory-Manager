import React from "react";

import Button from "react-bootstrap/Button";

import { faCamera } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

export function StartScanningButton({ onClick }: { onClick: () => void }) {
  return (
    <div className="p-3">
      <Button type="button" variant="primary" size="lg" className="w-100" onClick={onClick}>
        <FontAwesomeIcon icon={faCamera} className="me-2" />
        Start scanning
      </Button>
    </div>
  );
}
