import { useEffect } from "react";

/** False in older browsers. */
export function canKeepScreenOn(): boolean {
  return "wakeLock" in navigator;
}

/** Keeps the phone's screen from dimming and locking for as long as it's on. */
export function useScreenWakeLock(isOn: boolean): void {
  useEffect(() => {
    if (!isOn || !canKeepScreenOn()) return;

    let hasStopped = false;
    let wakeLock: WakeLockSentinel | null = null;

    async function requestWakeLock(): Promise<void> {
      // The browser refuses while the page is hidden
      if (document.visibilityState === "hidden") return;

      try {
        const newWakeLock = await navigator.wakeLock.request("screen");
        if (hasStopped) {
          await newWakeLock.release();
          return;
        }
        // The page may have been hidden and shown during the request, which leaves two
        const previousWakeLock = wakeLock;
        wakeLock = newWakeLock;
        await previousWakeLock?.release();
      } catch (error) {
        // For example when the battery is low
        console.error("Failed to keep the screen on. ", error);
      }
    }

    // The browser drops the wake lock whenever the page is hidden
    function handleVisibilityChange(): void {
      void requestWakeLock();
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    void requestWakeLock();

    return () => {
      hasStopped = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      void wakeLock?.release();
    };
  }, [isOn]);
}
