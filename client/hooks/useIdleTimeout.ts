import { useCallback, useEffect, useRef } from "react";

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "input", "scroll"];

interface IIdleTimeoutOptions {
  isEnabled: boolean;
  timeoutMs: number;
  onIdle: () => void;
}

/**
 * Calls `onIdle` once nobody has tapped, typed or scrolled anywhere on the page for this long. The
 * time starts over when the page is visible again after being hidden.
 *
 * Returns a function that also starts the time over, for activity the page can't notice by itself.
 */
export function useIdleTimeout({ isEnabled, timeoutMs, onIdle }: IIdleTimeoutOptions): () => void {
  const onIdleRef = useRef(onIdle);
  const restartRef = useRef(() => {});

  useEffect(() => {
    onIdleRef.current = onIdle;
  });

  useEffect(() => {
    if (!isEnabled) return;
    let timeoutId: number | undefined;

    function restart(): void {
      window.clearTimeout(timeoutId);
      // Otherwise it could run out just before the page is told that it's visible again
      if (document.visibilityState === "hidden") return;
      timeoutId = window.setTimeout(() => onIdleRef.current(), timeoutMs);
    }

    restartRef.current = restart;
    restart();

    // Capturing, since scrolls don't bubble and a modal may stop other events from doing so
    const listenerOptions = { capture: true, passive: true };
    ACTIVITY_EVENTS.forEach((eventName) =>
      document.addEventListener(eventName, restart, listenerOptions)
    );
    document.addEventListener("visibilitychange", restart);

    return () => {
      window.clearTimeout(timeoutId);
      restartRef.current = () => {};
      ACTIVITY_EVENTS.forEach((eventName) =>
        document.removeEventListener(eventName, restart, listenerOptions)
      );
      document.removeEventListener("visibilitychange", restart);
    };
  }, [isEnabled, timeoutMs]);

  return useCallback(() => restartRef.current(), []);
}
