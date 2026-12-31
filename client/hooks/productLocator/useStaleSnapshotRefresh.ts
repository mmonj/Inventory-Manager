import { useEffect } from "react";

/**
 * Refreshes a Home Location Snapshot once it is stale. After a failure, it tries again when the
 * device is back online or the rep returns to the page. `refreshStaleSnapshot` does nothing while
 * the snapshot isn't stale, and must stay the same function between renders.
 */
export function useStaleSnapshotRefresh(
  staleAtMs: number,
  refreshStaleSnapshot: () => Promise<void>
): void {
  useEffect(() => {
    function refreshIfVisible() {
      if (document.visibilityState === "visible") void refreshStaleSnapshot();
    }

    const staleTimer = setTimeout(refreshIfVisible, Math.max(0, staleAtMs - Date.now()));
    // Phones suspend timers while locked, so the age is checked again on return
    document.addEventListener("visibilitychange", refreshIfVisible);
    window.addEventListener("online", refreshIfVisible);
    return () => {
      clearTimeout(staleTimer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
      window.removeEventListener("online", refreshIfVisible);
    };
  }, [staleAtMs, refreshStaleSnapshot]);
}
