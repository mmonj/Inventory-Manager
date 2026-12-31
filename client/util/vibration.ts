const VIBRATION_DURATION_MS = 100;

/** False on iPhones, whose browsers can't vibrate the phone. */
export function canVibrate(): boolean {
  return "vibrate" in navigator;
}

export function vibrate(): void {
  if (canVibrate()) navigator.vibrate(VIBRATION_DURATION_MS);
}
