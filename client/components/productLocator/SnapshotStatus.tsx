import React, { useSyncExternalStore } from "react";

import Alert from "react-bootstrap/Alert";
import Button from "react-bootstrap/Button";

import { faExclamationTriangle, faRedo } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

import { ErrorAlert } from "@client/components/ErrorAlert";
import { useIsSnapshotStale } from "@client/hooks/productLocator/useIsSnapshotStale";

interface Props {
  takenAtMs: number;
  isRefreshing: boolean;
  refreshErrorMessages: string[];
  onRefresh: () => void;
}

function formatTakenAt(takenAtMs: number): string {
  const takenAt = new Date(takenAtMs);
  const isFromToday = takenAt.toDateString() === new Date().toDateString();

  return takenAt.toLocaleString([], {
    ...(isFromToday ? {} : { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  });
}

function subscribeToNothing() {
  return () => {};
}

export function SnapshotStatus({
  takenAtMs,
  isRefreshing,
  refreshErrorMessages,
  onRefresh,
}: Props) {
  const isStale = useIsSnapshotStale(takenAtMs);
  // Left out of the server's render, which doesn't know the rep's time zone
  const takenAtLabel = useSyncExternalStore(
    subscribeToNothing,
    () => formatTakenAt(takenAtMs),
    () => null
  );

  const status = (
    <div className="d-flex align-items-center justify-content-between gap-2">
      <div>
        {isStale && (
          <div className="fw-bold">
            <FontAwesomeIcon icon={faExclamationTriangle} className="me-2" />
            Saved locations are 3+ hours old
          </div>
        )}
        <small>Locations saved at {takenAtLabel}</small>
      </div>
      <Button
        variant={isStale ? "primary" : "outline-secondary"}
        size="sm"
        className="flex-shrink-0"
        disabled={isRefreshing}
        onClick={onRefresh}
      >
        <FontAwesomeIcon icon={faRedo} spin={isRefreshing} className="me-2" />
        {isRefreshing ? "Refreshing..." : "Refresh"}
      </Button>
    </div>
  );

  return (
    <div className="mb-3">
      {isStale ? (
        <Alert variant="warning" className="mb-0">
          {status}
        </Alert>
      ) : (
        status
      )}
      {refreshErrorMessages.length > 0 && (
        <ErrorAlert
          errorMessages={["Couldn't refresh the saved locations.", ...refreshErrorMessages]}
          className="mt-2 mb-0"
        />
      )}
    </div>
  );
}
