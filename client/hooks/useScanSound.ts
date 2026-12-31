import { useCallback, useEffect, useRef } from "react";

/**
 * Returns a function that plays the scan sound. It never throws or waits: the sound may need a
 * download, so without signal it can stall or fail, and a scan mustn't be held up by that.
 *
 * iPhones only let a sound play outside a tap if that same element was loaded or played in one, and
 * scanning isn't a tap. So this belongs in a component that is mounted before the first tap.
 */
export function useScanSound(staticUrl: string): () => void {
  const scanSoundRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const scanSound = new Audio(staticUrl + "public/stock_tracker/scan_sound.mp3");
    scanSoundRef.current = scanSound;

    function loadSound(): void {
      scanSound.load();
    }

    // Only once, since loading it again could cut off a beep
    document.addEventListener("click", loadSound, { once: true });
    return () => document.removeEventListener("click", loadSound);
  }, [staticUrl]);

  return useCallback(() => {
    scanSoundRef.current?.play().catch((error: unknown) => {
      console.error("Failed to play the scan sound. ", error);
    });
  }, []);
}
