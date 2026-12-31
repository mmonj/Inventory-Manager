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
    let staleTimer: ReturnType<typeof setTimeout> | undefined;

    function checkAge() {
      clearTimeout(staleTimer);
      const remainingMs = staleAtMs - Date.now();
      if (remainingMs > 0) {
        // Also reached from the timer itself, if the device's clock was set back meanwhile
        staleTimer = setTimeout(checkAge, remainingMs);
      } else if (document.visibilityState === "visible") {
        void refreshStaleSnapshot();
      }
    }

    checkAge();
    // Phones suspend timers while locked, so the age is checked again on return
    document.addEventListener("visibilitychange", checkAge);
    window.addEventListener("online", checkAge);
    return () => {
      clearTimeout(staleTimer);
      document.removeEventListener("visibilitychange", checkAge);
      window.removeEventListener("online", checkAge);
    };
  }, [staleAtMs, refreshStaleSnapshot]);
}
