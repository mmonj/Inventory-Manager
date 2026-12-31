import React from "react";

import Alert from "react-bootstrap/Alert";
import Button from "react-bootstrap/Button";

import { faExclamationTriangle, faRedo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { ErrorAlert } from "@client/components/ErrorAlert";

interface Props {
  takenAtLabel: string | null;
  hasStaleRefreshFailed: boolean;
  isRefreshing: boolean;
  refreshErrorMessages: string[];
  onRefresh: () => void;
}

/** Takes up no space unless the rep should know about a problem with the saved locations. */
export function SnapshotStatus({
  takenAtLabel,
  hasStaleRefreshFailed,
  isRefreshing,
  refreshErrorMessages,
  onRefresh,
}: Props) {
  return (
    <>
      {hasStaleRefreshFailed && (
        <Alert
          variant="warning"
          className="d-flex align-items-center justify-content-between gap-2 mb-3"
        >
          <div>
            <div className="fw-bold">
              <FontAwesomeIcon icon={faExclamationTriangle} className="me-2" />
              Saved locations are 3+ hours old
            </div>
            <small>Locations saved at {takenAtLabel}</small>
          </div>
          <Button
            variant="primary"
            size="sm"
            className="flex-shrink-0"
            disabled={isRefreshing}
            onClick={onRefresh}
          >
            <FontAwesomeIcon icon={faRedo} spin={isRefreshing} className="me-2" />
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </Button>
        </Alert>
      )}
      {refreshErrorMessages.length > 0 && (
        <ErrorAlert
          errorMessages={["Couldn't refresh the saved locations.", ...refreshErrorMessages]}
          className="mb-3"
        />
      )}
    </>
  );
}
