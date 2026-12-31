const SCANNER_SETTINGS_STORAGE_KEY = "scanner-settings";

export const READS_PER_SECOND_OPTIONS = [5, 10, 15, 20, 30];
export const CROSSHAIRS_WIDTHS = ["small", "medium", "large"] as const;

export type TCrosshairsWidth = (typeof CROSSHAIRS_WIDTHS)[number];

/** A field rep's choices for the scanner. Kept in the browser, so they belong to the phone. */
export interface IScannerSettings {
  /** The most reads there can be. A slow phone may not get there. */
  readsPerSecond: number;
  /** The zoom after a page load. May be outside the range of the phone's camera. */
  defaultZoom: number;
  crosshairsWidth: TCrosshairsWidth;
  isSoundOn: boolean;
  /** Whether a UPC has to be read twice before it counts as a scan. */
  isDoubleCheckOn: boolean;
  /** Whether the picture freezes on every scan, until the field rep continues. */
  isPauseAfterScanOn: boolean;
}

export const DEFAULT_SCANNER_SETTINGS: IScannerSettings = {
  readsPerSecond: 10,
  // Lets the phone be held far enough away for the camera to focus
  defaultZoom: 1.5,
  crosshairsWidth: "medium",
  isSoundOn: true,
  isDoubleCheckOn: true,
  isPauseAfterScanOn: false,
};

function isBoolean(value: unknown): boolean {
  return typeof value === "boolean";
}

const settingValidators: Record<keyof IScannerSettings, (value: unknown) => boolean> = {
  readsPerSecond: (value) => READS_PER_SECOND_OPTIONS.includes(value as number),
  defaultZoom: (value) => typeof value === "number" && value > 0,
  crosshairsWidth: (value) => CROSSHAIRS_WIDTHS.includes(value as TCrosshairsWidth),
  isSoundOn: isBoolean,
  isDoubleCheckOn: isBoolean,
  isPauseAfterScanOn: isBoolean,
};

/** Uses the default for any setting that is missing or invalid. */
export function loadScannerSettings(): IScannerSettings {
  // Server-side rendering has nothing saved
  if (typeof window === "undefined") return DEFAULT_SCANNER_SETTINGS;

  try {
    const savedSettings: unknown = JSON.parse(
      localStorage.getItem(SCANNER_SETTINGS_STORAGE_KEY) ?? "{}"
    );
    const validEntries = Object.entries(savedSettings ?? {}).filter(
      ([name, value]) =>
        Object.hasOwn(settingValidators, name) &&
        settingValidators[name as keyof IScannerSettings](value)
    );
    return { ...DEFAULT_SCANNER_SETTINGS, ...Object.fromEntries(validEntries) };
  } catch (error) {
    // The browser may block storage
    console.error("Failed to load the scanner settings. ", error);
    return DEFAULT_SCANNER_SETTINGS;
  }
}

/** Leaves the other saved settings alone, since another tab may have changed them. */
export function saveScannerSettings(changedSettings: Partial<IScannerSettings>): void {
  const newSettings = { ...loadScannerSettings(), ...changedSettings };
  try {
    localStorage.setItem(SCANNER_SETTINGS_STORAGE_KEY, JSON.stringify(newSettings));
  } catch (error) {
    // The settings still work until the page is closed
    console.error("Failed to save the scanner settings. ", error);
  }
}
