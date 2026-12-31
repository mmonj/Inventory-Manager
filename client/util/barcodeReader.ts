import {
  BarcodeDetector,
  ZXING_WASM_VERSION,
  prepareZXingModule,
  purgeZXingModule,
} from "barcode-detector/ponyfill";

// The browser's own BarcodeDetector is never used, so scanning works the same on every phone
export type TBarcodeReader = BarcodeDetector;

/**
 * Downloads the barcode reader's `.wasm` file from our static files. Repeated calls share one
 * download, unless it failed: the next call then starts a new one. Browser only.
 */
export async function loadBarcodeReader(staticUrl: string): Promise<TBarcodeReader> {
  // The version in the file name keeps a browser from using an outdated cached copy
  const readerFileUrl = `${staticUrl}public/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm`;

  try {
    await prepareZXingModule({
      overrides: { locateFile: () => readerFileUrl },
      // Each call makes a new locateFile, which the default comparison would take as a reason to
      // download the file again
      equalityFn: () => true,
      fireImmediately: true,
    });
  } catch (error) {
    // The package keeps a failed download, and would hand it out again on every later call
    purgeZXingModule();
    throw error;
  }

  // Creating one also starts a download when there hasn't been one, and that would use the CDN. So
  // it has to come after the line above.
  return new BarcodeDetector({ formats: ["upc_a"] });
}

/** Returns the first UPC found in the image as 12 digits, or null when there is none. */
export async function readUpc(
  barcodeReader: TBarcodeReader,
  image: HTMLCanvasElement
): Promise<string | null> {
  const barcodes = await barcodeReader.detect(image);

  for (const { rawValue } of barcodes) {
    // The reader returns a UPC as 13 digits, with an extra leading zero
    const upc = /^0?(\d{12})$/.exec(rawValue)?.[1];
    if (upc !== undefined) return upc;
  }

  return null;
}
