import { useEffect, useState } from "react";

const STALE_AGE_MS = 3 * 60 * 60 * 1000;

/** Whether a Home Location Snapshot is stale. One timer waits for that moment, so nothing polls. */
export function useIsSnapshotStale(takenAtMs: number): boolean {
  const [isStale, setIsStale] = useState(false);

  useEffect(() => {
    let staleTimer: ReturnType<typeof setTimeout> | undefined;

    function checkAge() {
      clearTimeout(staleTimer);
      const remainingMs = takenAtMs + STALE_AGE_MS - Date.now();
      setIsStale(remainingMs <= 0);
      if (remainingMs > 0) {
        staleTimer = setTimeout(checkAge, remainingMs);
      }
    }

    checkAge();
    // Phones suspend timers while locked, so the age is checked again on return
    document.addEventListener("visibilitychange", checkAge);
    return () => {
      clearTimeout(staleTimer);
      document.removeEventListener("visibilitychange", checkAge);
    };
  }, [takenAtMs]);

  return isStale;
}
